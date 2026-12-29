import { Injectable } from '@nestjs/common';
import { Booking, BookingItem, BookingTraveller } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { AppError } from '../../../common/errors/app-error';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { InventoryService } from '../../inventory';
import { CANCELLABLE_PAID, UNPAID_STATES } from '../domain/booking-state-machine';
import { allocateTotals, computeRefund, daysBefore, travellerShare } from '../domain/cancellation-policy';
import { BookingRepository } from '../infrastructure/booking.repository';
import { BookingView, toBookingView } from './booking.view';
import { holdIdsOf } from './confirm-booking.use-case';

export type CancelScope = 'whole' | 'item' | 'traveller';

export interface CancelInput {
  scope: CancelScope;
  itemId?: string;
  travellerId?: string;
  reason: string;
  /** Staff only: refund everything paid, ignoring the cancellation policy. */
  waivePolicy?: boolean;
  /** The refund the customer was shown. If the real refund differs now (a tier boundary passed), nothing is cancelled and the new figure is returned (409). */
  expectedRefundPaise?: number;
}

export interface CancellationLine {
  itemId: string;
  title: string;
  paidPaise: number;
  refundPaise: number;
  feePaise: number;
  note: string;
}

export interface TravellerCancelResult {
  dryRun: boolean;
  travellerId: string;
  /** PREVIEW for a dry run, CANCELLED once done. */
  status: 'PREVIEW' | 'CANCELLED';
  refundPaise: number;
  feePaise: number;
  lines: CancellationLine[];
  bookingStatus: string;
}

export interface CancellationQuote {
  scope: CancelScope;
  lines: CancellationLine[];
  refundPaise: number;
  feePaise: number;
}

const SUPPLIER_TYPES = new Set(['FLIGHT', 'HOTEL']);
const PER_PERSON = new Set(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'CUSTOM_PACKAGE']);

/**
 * Cancellation of a whole booking, one item, or one traveller. Refunds follow
 * the cancellation tiers for
 * catalogue products. Seats return to stock in the same transaction.
 */
@Injectable()
export class CancelBookingUseCase {

  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly inventory: InventoryService,
    private readonly policy: PolicyService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  /** What would cancelling cost? Safe to call repeatedly: no side effects. */
  async quote(actor: AuthUser, ref: string, input: Omit<CancelInput, 'reason'>): Promise<CancellationQuote> {
    const booking = await this.mustFind(ref);
    this.policy.assert(actor, 'booking:cancel', { ownerId: booking.userId });
    if (!CANCELLABLE_PAID.includes(booking.status as never) || booking.category === 'club') return { scope: input.scope, lines: [], refundPaise: 0, feePaise: 0 };
    return this.plan(booking, input, input.waivePolicy === true && this.policy.can(actor, 'refund'));
  }

  /** K5: cancel one traveller, or with dryRun just show what it would refund. The preview and the real refund come from the same plan. */
  async cancelTraveller(actor: AuthUser, ref: string, travellerId: string, input: { reason?: string; dryRun?: boolean; expectedRefundPaise?: number; waivePolicy?: boolean }): Promise<TravellerCancelResult> {
    if (input.dryRun) {
      const q = await this.quote(actor, ref, { scope: 'traveller', travellerId, waivePolicy: input.waivePolicy });
      const booking = await this.mustFind(ref);
      return { dryRun: true, travellerId, status: 'PREVIEW', refundPaise: q.refundPaise, feePaise: q.feePaise, lines: q.lines, bookingStatus: booking.status };
    }
    if (!input.reason || input.reason.trim().length < 3) throw new AppError('VALIDATION_FAILED', 'Give a reason for the cancellation');
    const view = await this.execute(actor, ref, { scope: 'traveller', travellerId, reason: input.reason, waivePolicy: input.waivePolicy, expectedRefundPaise: input.expectedRefundPaise });
    const ev = await this.prisma.bookingEvent.findMany({ where: { bookingId: view.id, type: { in: ['partial_cancel', 'customer_cancelled'] } }, orderBy: { id: 'desc' }, take: 5 });
    const mine = ev.find((e) => (e.data as { travellerId?: string } | null)?.travellerId === travellerId);
    const data = (mine?.data ?? {}) as { refundPaise?: number; feePaise?: number };
    return { dryRun: false, travellerId, status: 'CANCELLED', refundPaise: data.refundPaise ?? 0, feePaise: data.feePaise ?? 0, lines: [], bookingStatus: view.status };
  }

  async execute(actor: AuthUser, ref: string, input: CancelInput): Promise<BookingView> {
    const booking = await this.mustFind(ref);
    this.policy.assert(actor, 'booking:cancel', { ownerId: booking.userId });
    if (booking.category === 'club' && !UNPAID_STATES.includes(booking.status as never)) throw new AppError('BKG_NOT_CANCELLABLE', 'A paid membership is cancelled from My membership (within 7 days) or by our team, not like a trip');

    if (UNPAID_STATES.includes(booking.status as never)) return this.abandon(actor, booking, input);
    if (!CANCELLABLE_PAID.includes(booking.status as never)) throw new AppError('BKG_NOT_CANCELLABLE', `A ${booking.status.toLowerCase()} booking cannot be cancelled`);

    const waive = input.waivePolicy === true;
    if (waive) this.policy.assert(actor, 'refund');
    const plan = await this.plan(booking, input, waive);
    if (input.expectedRefundPaise !== undefined && input.expectedRefundPaise !== plan.refundPaise) {
      throw new AppError('PRC_QUOTE_STALE', 'The refund has changed since you looked. Review the new amount and confirm again.', { quote: plan });
    }
    const affected = this.affectedItems(booking, input);
    const cancelledSeats: Array<{ holdId: string; qty?: number }> = [];

    await this.prisma.inTransaction(async (tx) => {
      const locked = await this.repo.lock(tx, booking.id);
      if (!CANCELLABLE_PAID.includes(locked.status as never)) throw new AppError('BKG_NOT_CANCELLABLE');

      if (input.scope === 'traveller') {
        const t = booking.travellers.find((x) => x.id === input.travellerId)!;
        await tx.bookingTraveller.update({ where: { id: t.id }, data: { status: 'CANCELLED' } });
        for (const item of affected) {
          // One seat goes back, from the first hold that still has seats (an item can hold several after a traveller was added).
          for (const holdId of holdIdsOf(item.meta)) {
            const hold = await this.inventory.getHold(holdId);
            if (hold && hold.status === 'COMMITTED' && hold.qty > 0) {
              await this.inventory.returnSeats(holdId, 1, tx);
              cancelledSeats.push({ holdId, qty: 1 });
              break;
            }
          }
        }
      } else {
        for (const item of affected) {
          for (const holdId of holdIdsOf(item.meta)) {
            await this.inventory.returnSeats(holdId, undefined, tx);
            cancelledSeats.push({ holdId });
          }
        }
        await tx.bookingItem.updateMany({ where: { id: { in: affected.map((i) => i.id) } }, data: { status: 'CANCELLED' } });
      }

      const remaining = await tx.bookingItem.count({ where: { bookingId: booking.id, status: { not: 'CANCELLED' } } });
      const activeTravellers = await tx.bookingTraveller.count({ where: { bookingId: booking.id, status: 'ACTIVE' } });
      const wholeBooking = remaining === 0 || activeTravellers === 0;

      const seq = (await tx.bookingEvent.count({ where: { bookingId: booking.id, type: { in: ['customer_cancelled', 'partial_cancel'] } } })) + 1;
      if (wholeBooking) {
        await this.repo.transition(tx, locked, 'CANCELLED', 'CUSTOMER_CANCELLED', {
          actorId: actor.sub,
          data: { scope: input.scope, reason: input.reason, refundPaise: plan.refundPaise, feePaise: plan.feePaise, seq },
          patch: { cancelledAt: new Date(), cancelReason: input.reason },
        });
      } else {
        const who = input.travellerId ? booking.travellers.find((t) => t.id === input.travellerId) : undefined;
        await this.repo.appendEvent(tx, booking.id, 'partial_cancel', {
          actorId: actor.sub,
          data: {
            scope: input.scope,
            itemId: input.itemId,
            travellerId: input.travellerId,
            travellerName: who ? `${who.firstName} ${who.lastName}` : undefined,
            reason: input.reason,
            refundPaise: plan.refundPaise,
            feePaise: plan.feePaise,
            seq,
          },
        });
        await tx.booking.update({ where: { id: booking.id }, data: { version: { increment: 1 } } });
      }

      await this.outbox.publish(tx, {
        name: 'booking.cancelled',
        payload: {
          bookingId: booking.id,
          ref: booking.ref,
          userId: booking.userId,
          scope: input.scope,
          departureIds: affected.map((i) => i.departureId).filter((d): d is string => !!d),
          refundPaise: plan.refundPaise,
          reason: input.reason,
          travellerId: input.scope === 'traveller' ? input.travellerId : undefined,
          itemId: input.scope === 'item' ? input.itemId : undefined,
          seq,
          bookingValuePaise: booking.totalPaise,
          cancelledValuePaise: this.cancelledValue(booking, input, affected),
          paidSlicePaise: plan.lines.reduce((s, l) => s + l.paidPaise, 0),
          feePaise: plan.feePaise,
        },
        aggregateType: 'booking',
        aggregateId: booking.id,
      });
      if (plan.refundPaise > 0) {
        await this.outbox.publish(tx, {
          name: 'refund.requested',
          payload: { requestRef: `${booking.id}:cancel:${seq}`, bookingId: booking.id, amountPaise: plan.refundPaise, reason: input.reason, requestedBy: actor.sub },
          aggregateType: 'booking',
          aggregateId: booking.id,
        });
      }

      await this.audit.record(
        {
          actorId: actor.sub,
          action: 'booking.cancel',
          entityType: 'booking',
          entityId: booking.id,
          before: { status: locked.status, paidPaise: locked.paidPaise },
          after: {
            ref: booking.ref,
            scope: input.scope,
            reason: input.reason,
            refundPaise: plan.refundPaise,
            feePaise: plan.feePaise,
            waivedPolicy: Boolean(input.waivePolicy),
            status: 'CANCELLED',
          },
        },
        tx,
      );
    });

    // Supplier-side cleanup happens after the booking is safely cancelled; failures go to ops.

    return toBookingView(await this.repo.mustFindById(booking.id));
  }

  // -- planning -------------------------------------------------------------

  private async plan(booking: BookingWithItems, input: Omit<CancelInput, 'reason'>, waive: boolean): Promise<CancellationQuote> {
    const affected = this.affectedItems(booking, input);
    if (affected.some((item) => SUPPLIER_TYPES.has(item.productType))) {
      throw new AppError('VALIDATION_FAILED', 'Contact support to cancel this supplier booking');
    }
    const paidShares = this.paidByItem(booking);
    const now = new Date();
    // Slices are cut from ALL travellers (cancelled ones included) so a traveller's share never moves when somebody else cancels first.
    const everyone = booking.travellers;

    const lines: CancellationLine[] = affected.map((item) => {
      let paid = paidShares.get(item.id) ?? 0;
      if (input.scope === 'traveller') {
        const position = everyone.findIndex((t) => t.id === input.travellerId);
        paid = travellerShare(paid, everyone.length, position);
      } else if (PER_PERSON.has(item.productType)) {
        // Travellers who already left were refunded their slice of this item; it is not paid out twice.
        const gone = everyone.map((t, pos) => (t.status === 'CANCELLED' ? travellerShare(paid, everyone.length, pos) : 0)).reduce((a, b) => a + b, 0);
        paid -= gone;
      }
      if (waive) return { itemId: item.id, title: item.title, paidPaise: paid, refundPaise: paid, feePaise: 0, note: 'Full refund (policy waived by staff)' };

      const start = tripStart(item, booking);
      const days = start ? daysBefore(start, now) : 0;
      const r = computeRefund(paid, days);
      return { itemId: item.id, title: item.title, paidPaise: paid, refundPaise: r.refundPaise, feePaise: r.feePaise, note: `${days} days before travel: ${r.refundBps / 100}% refundable` };
    });

    return {
      scope: input.scope,
      lines,
      refundPaise: lines.reduce((s, l) => s + l.refundPaise, 0),
      feePaise: lines.reduce((s, l) => s + l.feePaise, 0),
    };
  }

  /**
   * The value (not the payment) of what is being cancelled, from the booking's own line prices: a traveller's slice of
   * each per-person item, or an item's value less the slices of travellers who already left.
   */
  private cancelledValue(booking: BookingWithItems, input: Omit<CancelInput, 'reason'>, affected: BookingItem[]): number {
    const everyone = booking.travellers;
    if (input.scope === 'whole') return affected.reduce((s, i) => s + i.totalPaise, 0);
    if (input.scope === 'traveller') {
      const position = everyone.findIndex((t) => t.id === input.travellerId);
      return affected.reduce((s, i) => s + travellerShare(i.totalPaise, everyone.length, position), 0);
    }
    return affected.reduce((s, i) => {
      if (!PER_PERSON.has(i.productType)) return s + i.totalPaise;
      const gone = everyone.map((t, pos) => (t.status === 'CANCELLED' ? travellerShare(i.totalPaise, everyone.length, pos) : 0)).reduce((a, b) => a + b, 0);
      return s + i.totalPaise - gone;
    }, 0);
  }

  private affectedItems(booking: BookingWithItems, input: Omit<CancelInput, 'reason'>): BookingItem[] {
    const live = booking.items.filter((i) => i.status !== 'CANCELLED');
    switch (input.scope) {
      case 'whole':
        return live;
      case 'item': {
        const item = live.find((i) => i.id === input.itemId);
        if (!item) throw new AppError('NOT_FOUND', 'Item not found or already cancelled');
        return [item];
      }
      case 'traveller': {
        const t = booking.travellers.find((x) => x.id === input.travellerId && x.status === 'ACTIVE');
        if (!t) throw new AppError('NOT_FOUND', 'Traveller not found or already cancelled');
        const perPerson = live.filter((i) => PER_PERSON.has(i.productType));
        if (perPerson.length !== live.length) {
          throw new AppError('BKG_NOT_CANCELLABLE', 'Flights and stays cannot be cancelled per traveller; cancel the item instead');
        }
        return perPerson;
      }
    }
  }

  /** What each item has actually been paid (pro rata when only a token has been paid). */
  private paidByItem(booking: Booking & { items: BookingItem[] }): Map<string, number> {
    const live = booking.items;
    const alloc = allocateTotals(Math.min(booking.paidPaise, booking.totalPaise), live.map((i) => i.totalPaise));
    return new Map(live.map((i, idx) => [i.id, alloc[idx]!]));
  }

  /** Customer walks away before paying: release everything and expire. */
  private async abandon(actor: AuthUser, booking: BookingWithItems, input: CancelInput): Promise<BookingView> {
    if (input.scope !== 'whole') throw new AppError('BKG_NOT_CANCELLABLE', 'Only the whole booking can be abandoned before payment');
    await this.prisma.inTransaction(async (tx) => {
      const locked = await this.repo.lock(tx, booking.id);
      if (!UNPAID_STATES.includes(locked.status as never)) throw new AppError('BKG_NOT_CANCELLABLE');
      for (const item of booking.items) for (const holdId of holdIdsOf(item.meta)) await this.inventory.release(holdId, tx);
      await tx.bookingItem.updateMany({ where: { bookingId: booking.id }, data: { status: 'CANCELLED' } });
      await this.repo.transition(tx, locked, 'EXPIRED', 'ABANDONED', { actorId: actor.sub, data: { reason: input.reason } });
      await this.outbox.publish(tx, { name: 'booking.expired', payload: { bookingId: booking.id, ref: booking.ref }, aggregateType: 'booking', aggregateId: booking.id });
      await this.audit.record(
        {
          actorId: actor.sub,
          action: 'booking.abandon',
          entityType: 'booking',
          entityId: booking.id,
          before: { status: locked.status },
          after: { ref: booking.ref, status: 'EXPIRED', reason: input.reason },
        },
        tx,
      );
    });
    return toBookingView(await this.repo.mustFindById(booking.id));
  }

  private async mustFind(ref: string): Promise<BookingWithItems> {
    const b = await this.repo.findByRef(ref);
    if (!b) throw new AppError('BKG_NOT_FOUND');
    return b;
  }
}

type BookingWithItems = Booking & { items: BookingItem[]; travellers: BookingTraveller[] };

function tripStart(item: BookingItem, booking: Booking): Date | undefined {
  const meta = (item.meta ?? {}) as { departureDate?: string; checkIn?: string };
  const raw = meta.departureDate ?? meta.checkIn;
  return raw ? new Date(raw) : (booking.tripStartDate ?? undefined);
}
