import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { InventoryService } from '../../inventory';
import { holdIdsOf } from './confirm-booking.use-case';
import { BookingLifecycleService } from './booking-lifecycle.service';
import { BookingRepository } from '../infrastructure/booking.repository';
import { CartItemInput, CartService } from './cart.service';
import { ConsultantBookingInput, ConsultantBookingUseCase } from './consultant-booking.use-case';

/** What payment links need to know about a booking. */
export interface LinkBooking {
  id: string;
  ref: string;
  userId: string;
  status: string;
  category: string | null;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  tcsPaise: number;
  advancePaise: number | null;
  listPricePaise: number | null;
  priceApproval: string | null;
  createdBy: string | null;
  tenantId: string;
  leadId: string | null;
  tripStartDate: Date | null;
  docsSentAt: Date | null;
  contact: { phone: string | null; email: string | null };
  title: string;
}

export interface PayableBooking {
  id: string;
  ref: string;
  userId: string;
  status: string;
  totalPaise: number;
  paidPaise: number;
  /** What is still owed (total - paid). */
  outstandingPaise: number;
  currency: string;
  holdExpiresAt: Date | null;
  tripStartDate: Date | null;
  contact: { phone: string | null; email: string | null };
  items: Array<{ id: string; productType: string; title: string; totalPaise: number }>;
  hasOffers: boolean;
  bankOfferIds: string[];
}

export interface InvoiceSource {
  bookingId: string;
  ref: string;
  userId: string;
  status: string;
  currency: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  tcsPaise: number;
  /** What is sold: packages, experiences, ... or club (null on older website bookings). */
  category: string | null;
  tripStartDate: Date | null;
  contact: { phone: string | null; email: string | null };
  travellerNames: string[];
  travellers: Array<{ firstName: string; lastName: string; dob: string }>;
  items: Array<{ id: string; productType: string; productId: string; title: string; qty: number; totalPaise: number; status: string; meta: Record<string, unknown> }>;
  /** Pricing breakdown of the quote the booking was created from (taxes per line). */
  breakdown: unknown;
}

/** The read/coordination surface other modules (payments, invoicing, reviews, crm ...) use. */
@Injectable()
export class BookingFacade {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly carts: CartService,
    private readonly inventory: InventoryService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly consultantBookings: ConsultantBookingUseCase,
  ) {}

  /** A booking confirmed by a consultant on the phone, waiting for its payment link (no checkout hold). */
  createConsultantBooking(input: ConsultantBookingInput) {
    return this.consultantBookings.create(input);
  }

  approvePrice(bookingId: string, actorId: string) {
    return this.consultantBookings.approvePrice(bookingId, actorId);
  }

  markDocsSent(bookingId: string, actorId?: string) {
    return this.consultantBookings.markDocsSent(bookingId, actorId);
  }

  async linkBooking(by: { ref?: string; id?: string }): Promise<LinkBooking | undefined> {
    const b = await this.prisma.booking.findUnique({ where: by.ref ? { ref: by.ref } : { id: by.id! }, include: { items: { select: { title: true }, orderBy: { id: 'asc' }, take: 1 } } });
    if (!b) return undefined;
    return {
      id: b.id,
      ref: b.ref,
      userId: b.userId,
      status: b.status,
      category: b.category,
      totalPaise: b.totalPaise,
      paidPaise: b.paidPaise,
      refundedPaise: b.refundedPaise,
      tcsPaise: b.tcsPaise,
      advancePaise: b.advancePaise,
      listPricePaise: b.listPricePaise,
      priceApproval: b.priceApproval,
      createdBy: b.createdBy,
      tenantId: b.tenantId,
      leadId: b.leadId,
      tripStartDate: b.tripStartDate,
      docsSentAt: b.docsSentAt,
      contact: { phone: b.contactPhone, email: b.contactEmail },
      title: b.items[0]?.title ?? b.ref,
    };
  }

  /** Bookings that came from these trip requests (newest first). */
  async bookingsForLeads(leadIds: string[]) {
    if (leadIds.length === 0) return [];
    return this.prisma.booking.findMany({ where: { leadId: { in: leadIds } }, orderBy: { createdAt: 'desc' }, select: { id: true, ref: true, leadId: true, status: true, totalPaise: true, paidPaise: true } });
  }

  /** Replaces the customer's cart with these items (used when a consultant's quote link is accepted). */
  async seedCart(userId: string, items: CartItemInput[]) {
    await this.carts.clear(userId);
    let view = await this.carts.view(userId);
    for (const item of items) view = await this.carts.addItem(userId, item);
    return view;
  }

  /**
   * Customer pressed "pay": validates the booking can still be paid (and for
   * whom) and moves HELD -> PAYMENT_PENDING. Safe to call again for a retry.
   */
  async beginPayment(bookingId: string, userId: string): Promise<PayableBooking> {
    await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, bookingId);
      if (booking.userId !== userId) throw new AppError('BKG_NOT_FOUND');
      if (booking.status === 'PAYMENT_PENDING' || booking.status === 'HELD') {
        if (booking.holdExpiresAt && booking.holdExpiresAt.getTime() <= Date.now()) throw new AppError('INV_HOLD_EXPIRED', 'Your booking window has expired. Please start again.');
        if (booking.status === 'HELD') await this.repo.transition(tx, booking, 'PAYMENT_PENDING', 'PAY_CLICKED', { actorId: userId });
        return;
      }
      if (['CONFIRMED', 'FULFILLED'].includes(booking.status)) {
        if (booking.paidPaise < booking.totalPaise) return; // balance payment
        // A paid-up booking can still owe money for a change the customer asked for (price difference plus fee).
        if ((await tx.modification.count({ where: { bookingId, status: 'AWAITING_PAYMENT' } })) > 0) return;
      }
      throw new AppError('BKG_INVALID_TRANSITION', `A ${booking.status.toLowerCase()} booking cannot be paid`);
    });
    return this.payable(bookingId);
  }

  async payable(bookingId: string): Promise<PayableBooking> {
    const b = await this.repo.mustFindById(bookingId);
    const quote = b.quoteId ? await this.prisma.priceQuote.findUnique({ where: { id: b.quoteId }, select: { request: true } }) : null;
    const offers = ((quote?.request as { appliedOffers?: Array<{ id: string; type: string }> } | null)?.appliedOffers ?? []);
    return {
      id: b.id,
      ref: b.ref,
      userId: b.userId,
      status: b.status,
      totalPaise: b.totalPaise,
      paidPaise: b.paidPaise,
      outstandingPaise: Math.max(0, b.totalPaise - b.paidPaise),
      currency: b.currency,
      holdExpiresAt: b.holdExpiresAt,
      tripStartDate: b.tripStartDate,
      contact: { phone: b.contactPhone, email: b.contactEmail },
      items: b.items.map((i) => ({ id: i.id, productType: i.productType, title: i.title, totalPaise: i.totalPaise })),
      hasOffers: offers.length > 0,
      bankOfferIds: offers.filter((o) => o.type === 'BANK_OFFER').map((o) => o.id),
    };
  }

  async getModification(modificationId: string) {
    const m = await this.prisma.modification.findUnique({ where: { id: modificationId } });
    return m ? { id: m.id, bookingId: m.bookingId, deltaPaise: m.deltaPaise, status: m.status } : undefined;
  }

  /** Latest change awaiting payment for a booking (what a MODIFICATION payment should collect). */
  async pendingModification(bookingId: string) {
    const m = await this.prisma.modification.findFirst({ where: { bookingId, status: 'AWAITING_PAYMENT' }, orderBy: { createdAt: 'desc' } });
    return m ? { id: m.id, bookingId: m.bookingId, deltaPaise: m.deltaPaise } : undefined;
  }

  async invoiceSource(bookingId: string): Promise<InvoiceSource> {
    const b = await this.repo.mustFindById(bookingId);
    const quote = b.quoteId ? await this.prisma.priceQuote.findUnique({ where: { id: b.quoteId }, select: { breakdown: true } }) : null;
    return {
      bookingId: b.id,
      ref: b.ref,
      userId: b.userId,
      status: b.status,
      currency: b.currency,
      totalPaise: b.totalPaise,
      paidPaise: b.paidPaise,
      refundedPaise: b.refundedPaise,
      tcsPaise: b.tcsPaise,
      category: b.category,
      tripStartDate: b.tripStartDate,
      contact: { phone: b.contactPhone, email: b.contactEmail },
      travellerNames: b.travellers.filter((t) => t.status === 'ACTIVE').map((t) => `${t.firstName} ${t.lastName}`),
      travellers: b.travellers.filter((t) => t.status === 'ACTIVE').map((t) => ({ firstName: t.firstName, lastName: t.lastName, dob: t.dob.toISOString().slice(0, 10) })),
      items: b.items.map((i) => ({ id: i.id, productType: i.productType, productId: i.productId, title: i.title, qty: i.qty, totalPaise: i.totalPaise, status: i.status, meta: (i.meta as Record<string, unknown>) ?? {} })),
      breakdown: quote?.breakdown ?? consultantBreakdown(b),
    };
  }

  /** Did this customer complete a trip containing this product? (review eligibility) */
  async completedBookingFor(userId: string, productType: 'PACKAGE' | 'EXPERIENCE' | 'CRUISE' | 'STAY', productId: string): Promise<{ bookingId: string } | undefined> {
    const bookings = await this.prisma.booking.findMany({
      where: { userId, status: 'COMPLETED' },
      select: { id: true, items: { select: { productType: true, productId: true, meta: true } } },
      orderBy: { completedAt: 'desc' },
      take: 200,
    });
    const hit = bookings.find((b) =>
      b.items.some((i) =>
        productType === 'STAY'
          ? i.productType === 'ROOM_TYPE' && (i.meta as { propertyId?: string } | null)?.propertyId === productId
          : i.productType === productType && i.productId === productId,
      ),
    );
    return hit ? { bookingId: hit.id } : undefined;
  }

  /** Confirmed bookings per product over the last `days` (the search ranking's popularity signal). */
  async popularity(productType: string, days = 90): Promise<Map<string, number>> {
    const rows = await this.prisma.bookingItem.groupBy({
      by: ['productId'],
      where: { productType, status: { not: 'CANCELLED' }, booking: { confirmedAt: { gte: new Date(Date.now() - days * 86_400_000) } } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.productId, r._count._all]));
  }

  /** Travellers on a trip today, per product: confirmed bookings only (the home page's "travelling right now"). */
  async travellersOnTrip(now = new Date()): Promise<Array<{ productType: string; productId: string; travellers: number }>> {
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const bookings = await this.prisma.booking.findMany({
      where: { status: { in: ['CONFIRMED', 'FULFILLED'] }, tripStartDate: { lte: now }, tripEndDate: { gte: today } },
      select: { items: { where: { status: { not: 'CANCELLED' } }, select: { productType: true, productId: true }, take: 1 }, _count: { select: { travellers: true } } },
      take: 5000,
    });
    const out = new Map<string, { productType: string; productId: string; travellers: number }>();
    for (const b of bookings) {
      const item = b.items[0];
      if (!item) continue;
      const key = `${item.productType}:${item.productId}`;
      const row = out.get(key) ?? { productType: item.productType, productId: item.productId, travellers: 0 };
      row.travellers += Math.max(1, b._count.travellers);
      out.set(key, row);
    }
    return [...out.values()];
  }

  /** Has this customer ever paid for a booking? (first-time-customer checks) */
  async hasPaidBooking(userId: string): Promise<boolean> {
    return (await this.prisma.booking.count({ where: { userId, status: { in: ['CONFIRMED', 'FULFILLED', 'COMPLETED'] } } })) > 0;
  }

  async contactFor(bookingId: string) {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId }, select: { id: true, ref: true, userId: true, contactPhone: true, contactEmail: true } });
    return b ? { bookingId: b.id, ref: b.ref, userId: b.userId, phone: b.contactPhone, email: b.contactEmail } : undefined;
  }

  /**
   * Split-pay needs longer than the usual 15 minutes: pushes the booking and every seat hold out to `until`.
   * Only an unpaid-or-partly-paid booking can be extended, and only by its owner.
   */
  async extendHolds(bookingId: string, userId: string, until: Date): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, bookingId);
      if (booking.userId !== userId) throw new AppError('BKG_NOT_FOUND');
      if (!['HELD', 'PAYMENT_PENDING'].includes(booking.status)) throw new AppError('BKG_INVALID_TRANSITION', 'Only a booking that is still waiting for payment can be split');
      const ttl = Math.max(60, Math.floor((until.getTime() - Date.now()) / 1000));
      const items = await tx.bookingItem.findMany({ where: { bookingId } });
      for (const item of items) for (const holdId of holdIdsOf(item.meta)) await this.inventory.adoptHold(holdId, `booking:${booking.id}`, ttl, tx);
      await tx.booking.update({ where: { id: bookingId }, data: { holdExpiresAt: until, version: { increment: 1 } } });
      await this.repo.appendEvent(tx, bookingId, 'hold_extended', { data: { until: until.toISOString() }, actorId: userId });
    });
  }

  /** Gives up on a booking that is still waiting for payment: seats are released and any shares already paid are refunded. */
  async abandon(bookingId: string): Promise<boolean> {
    return this.lifecycle.expireOne(bookingId, 'ABANDONED');
  }

  /** Hands a confirmed, future trip to another customer. Everything else about the booking is unchanged. */
  async transferOwner(bookingId: string, fromUserId: string, to: { userId: string; phone: string | null; email: string | null }, actorId: string, note?: string): Promise<{ ref: string }> {
    return this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, bookingId);
      if (booking.userId !== fromUserId) throw new AppError('BKG_NOT_FOUND');
      if (!['CONFIRMED', 'FULFILLED'].includes(booking.status)) throw new AppError('BKG_INVALID_TRANSITION', 'Only a confirmed trip can be transferred');
      if (booking.tripStartDate && booking.tripStartDate.getTime() - Date.now() < 48 * 3_600_000) throw new AppError('BKG_INVALID_TRANSITION', 'Trips cannot be transferred within 48 hours of departure');
      await tx.booking.update({ where: { id: bookingId }, data: { userId: to.userId, contactPhone: to.phone, contactEmail: to.email, version: { increment: 1 } } });
      await this.repo.appendEvent(tx, bookingId, 'transferred', { data: { from: fromUserId, to: to.userId, note }, actorId });
      return { ref: booking.ref };
    });
  }

  async findByRef(ref: string) {
    const b = await this.prisma.booking.findUnique({ where: { ref }, select: { id: true, ref: true, userId: true, status: true, totalPaise: true, paidPaise: true, contactPhone: true, category: true, createdBy: true } });
    return b ?? undefined;
  }
}

/** A consultant booking has no checkout quote: its items carry the GST split of the agreed price, plus TCS on the booking. */
function consultantBreakdown(b: { totalPaise: number; tcsPaise: number; items: Array<{ id: string; title: string; meta: unknown }> }) {
  const lines = b.items.map((i) => {
    const m = (i.meta ?? {}) as { consultantPrice?: boolean; taxablePaise?: number; gstPaise?: number; gstRateBps?: number };
    return m.consultantPrice && m.taxablePaise !== undefined ? { lineId: i.id, title: i.title, taxablePaise: m.taxablePaise, gstPaise: m.gstPaise ?? 0, gstRateBps: m.gstRateBps ?? 0 } : undefined;
  });
  if (!lines.length || lines.some((l) => !l)) return null;
  return { lines, tcsPaise: b.tcsPaise, roundingPaise: 0, totalPaise: b.totalPaise };
}
