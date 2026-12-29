import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { generateBookingRef } from '../../../common/ids/booking-ref';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { BookingRepository } from '../infrastructure/booking.repository';

export interface ConsultantBookingInput {
  userId: string;
  contact: { phone: string; email?: string | null };
  category: string;
  item: { productType: string; productId: string; title: string; adults: number; children: number; meta?: Record<string, unknown> };
  /** The consultant's final trip price (GST included), before TCS. */
  pricePaise: number;
  /** GST rate inside that price (bps), for the tax invoice. */
  gstRateBps: number;
  tcsPaise: number;
  advancePaise: number;
  listPricePaise?: number;
  priceApproval: 'APPROVED' | 'PENDING';
  tripStartDate: Date;
  tripEndDate?: Date;
  panEnc?: string;
  leadId?: string;
  actorId: string;
  /** Set for a franchise / white-label sale; omitted = AnytymFly Direct. */
  tenantId?: string;
  branchId?: string;
  /** Runs inside the same transaction, so related records (a tenant's commission) commit with the booking or not at all. */
  afterCreate?: (tx: Tx, bookingId: string) => Promise<void>;
}

/**
 * A booking a consultant confirms on the phone, paid through Razorpay Payment Links instead of website checkout. It
 * follows the same lifecycle (created -> held -> payment pending -> confirmed on the advance), but with no hold expiry:
 * it waits for the customer's link, not a 15-minute checkout window. Package seats are not held on a departure: the
 * consultant confirms availability on the call (custom dates are common).
 */
@Injectable()
export class ConsultantBookingUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly outbox: OutboxService,
  ) {}

  async create(input: ConsultantBookingInput): Promise<{ bookingId: string; ref: string }> {
    const bookingId = uuid7();
    const ref = generateBookingRef();
    const qty = input.item.adults + input.item.children;
    const totalPaise = input.pricePaise + input.tcsPaise;
    const taxablePaise = Math.round((input.pricePaise * 10_000) / (10_000 + input.gstRateBps));
    await this.prisma.inTransaction(async (tx) => {
      await tx.booking.create({
        data: {
          id: bookingId,
          ref,
          userId: input.userId,
          status: 'DRAFT',
          totalPaise,
          tcsPaise: input.tcsPaise,
          currency: 'INR',
          holdExpiresAt: null,
          tripStartDate: input.tripStartDate,
          tripEndDate: input.tripEndDate,
          contactPhone: input.contact.phone,
          contactEmail: input.contact.email ?? undefined,
          category: input.category,
          leadId: input.leadId,
          createdBy: input.actorId,
          ...(input.tenantId ? { tenantId: input.tenantId, branchId: input.branchId } : {}),
          advancePaise: input.advancePaise,
          listPricePaise: input.listPricePaise,
          priceApproval: input.priceApproval,
          panEnc: input.panEnc,
        },
      });
      await tx.bookingItem.create({
        data: {
          id: uuid7(),
          bookingId,
          productType: input.item.productType,
          productId: input.item.productId,
          title: input.item.title,
          qty,
          unitPricePaise: Math.round(input.pricePaise / Math.max(1, qty)),
          totalPaise: input.pricePaise,
          // The tax split the invoice needs (website bookings get it from their checkout quote).
          meta: { ...(input.item.meta ?? {}), adults: input.item.adults, children: input.item.children, consultantPrice: true, taxablePaise, gstPaise: input.pricePaise - taxablePaise, gstRateBps: input.gstRateBps } as Prisma.InputJsonValue,
        },
      });
      await this.repo.appendEvent(tx, bookingId, 'created', {
        toStatus: 'DRAFT',
        actorId: input.actorId,
        data: { via: 'consultant', leadId: input.leadId ?? null, pricePaise: input.pricePaise, listPricePaise: input.listPricePaise ?? null, tcsPaise: input.tcsPaise, advancePaise: input.advancePaise, priceApproval: input.priceApproval },
      });
      const draft = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      const held = await this.repo.transition(tx, draft, 'HELD', 'QUOTE_LOCKED', { actorId: input.actorId, data: { via: 'consultant' } });
      await this.repo.transition(tx, held, 'PAYMENT_PENDING', 'PAY_CLICKED', { actorId: input.actorId, data: { via: 'payment link' } });
      if (input.afterCreate) await input.afterCreate(tx, bookingId);
      await this.outbox.publish(tx, { name: 'booking.created', payload: { bookingId, ref, userId: input.userId }, aggregateType: 'booking', aggregateId: bookingId });
    });
    return { bookingId, ref };
  }

  /** A manager approves a consultant price below the allowed discount; links can be sent from then on. */
  async approvePrice(bookingId: string, actorId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const b = await this.repo.lock(tx, bookingId);
      if (b.priceApproval !== 'PENDING') throw new AppError('CONFLICT', 'This price does not need approval');
      if (b.createdBy === actorId) throw new AppError('FORBIDDEN', 'Another manager must approve a price you set');
      await tx.booking.update({ where: { id: bookingId }, data: { priceApproval: 'APPROVED', priceApprovedBy: actorId, version: { increment: 1 } } });
      await this.repo.appendEvent(tx, bookingId, 'price_approved', { actorId, data: { totalPaise: b.totalPaise, listPricePaise: b.listPricePaise } });
    });
  }

  /** Stage DOCS_SENT: the final itinerary and vouchers went to the customer. */
  async markDocsSent(bookingId: string, actorId?: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      await tx.booking.update({ where: { id: bookingId }, data: { docsSentAt: new Date() } });
      await this.repo.appendEvent(tx, bookingId, 'docs_sent', { actorId });
    });
  }
}
