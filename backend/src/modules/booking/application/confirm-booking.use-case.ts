import { Injectable } from '@nestjs/common';
import { Booking } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { countBusinessEvent } from '../../../common/observability/metrics';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { InventoryService } from '../../inventory';
import { allocateTotals } from '../domain/cancellation-policy';
import { BookingRepository } from '../infrastructure/booking.repository';

export interface CapturedPayment {
  paymentOrderId: string;
  bookingId: string;
  amountPaise: number;
  purpose: 'BOOKING_FULL' | 'TOKEN' | 'BALANCE' | 'MODIFICATION' | 'GROUP_SHARE';
  cardBin?: string;
}

const SUPPLIER_TYPES = new Set(['FLIGHT', 'HOTEL']);

/**
 * Payment captured -> booking confirmed. Idempotent per payment order (the
 * capture can arrive via the client "verify" call, the gateway webhook, or a
 * queue retry, and must apply exactly once).
 */
@Injectable()
export class ConfirmBookingUseCase {

  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService,
  ) {}

  async onPaymentCaptured(p: CapturedPayment): Promise<void> {
    if (p.purpose === 'BALANCE') return this.recordBalance(p);
    if (p.purpose === 'MODIFICATION') return; // handled by ModifyBookingUseCase (same event, separate consumer)
    await this.confirm(p);
  }

  private async confirm(p: CapturedPayment): Promise<void> {
    let startFulfilment = false;

    try {
      await this.prisma.inTransaction(async (tx) => {
        const booking = await this.repo.lock(tx, p.bookingId);
        if (await this.repo.hasEvent(tx, booking.id, 'payment_captured', 'paymentOrderId', p.paymentOrderId)) return; // already applied

        // Money arrived for a booking that can no longer take it: give it back.
        if (!['HELD', 'PAYMENT_PENDING'].includes(booking.status)) {
          if (booking.status === 'CONFIRMED' || booking.status === 'FULFILLED') {
            await this.refundUnusable(tx, booking, p, 'Duplicate payment for an already confirmed booking');
          } else {
            await this.refundUnusable(tx, booking, p, `Payment received after the booking ${booking.status.toLowerCase()}`);
          }
          return;
        }

        // Split-pay: each member's share lands here; the booking only confirms once the shares add up to the total.
        if (p.purpose === 'GROUP_SHARE' && booking.paidPaise + p.amountPaise < booking.totalPaise) {
          await tx.booking.update({ where: { id: booking.id }, data: { paidPaise: { increment: p.amountPaise }, version: { increment: 1 } } });
          await this.repo.appendEvent(tx, booking.id, 'payment_captured', { data: { paymentOrderId: p.paymentOrderId, amountPaise: p.amountPaise, purpose: p.purpose } });
          return;
        }

        let current: Booking = booking;
        if (current.status === 'HELD') current = await this.repo.transition(tx, current, 'PAYMENT_PENDING', 'PAY_CLICKED', { data: { via: 'capture' } });

        // Seats become sold in the SAME transaction as the booking confirmation.
        const items = await tx.bookingItem.findMany({ where: { bookingId: booking.id } });
        for (const item of items) {
          for (const holdId of holdIdsOf(item.meta)) await this.inventory.commit(holdId, booking.id, tx);
        }

        const paidTotal = booking.paidPaise + p.amountPaise;
        const confirmed = await this.repo.transition(tx, current, 'CONFIRMED', 'PAYMENT_CAPTURED', {
          data: { paymentOrderId: p.paymentOrderId, amountPaise: p.amountPaise, purpose: p.purpose },
          patch: { paidPaise: paidTotal, confirmedAt: new Date(), holdExpiresAt: null },
        });
        await tx.bookingItem.updateMany({ where: { bookingId: booking.id, status: 'PENDING' }, data: { status: 'CONFIRMED' } });

        await this.outbox.publish(tx, {
          name: 'booking.confirmed',
          payload: { bookingId: booking.id, ref: booking.ref, userId: booking.userId, totalPaise: booking.totalPaise },
          aggregateType: 'booking',
          aggregateId: booking.id,
        });

        startFulfilment = confirmed.fraudDecision !== 'REVIEW'; // flagged bookings wait for the fraud team
      });
    } catch (err) {
      if (err instanceof AppError && (err.code === 'INV_SOLD_OUT' || err.code === 'INV_HOLD_EXPIRED' || err.code === 'INV_HOLD_NOT_FOUND')) {
        // Seats were resold while the customer was paying: expire the booking and refund in full.
        await this.expireAndRefund(p, `Seats no longer available (${err.code})`);
        return;
      }
      throw err;
    }

    countBusinessEvent('booking_confirmed');
    if (startFulfilment) await this.startFulfilment(p.bookingId);
  }

  /** Part-payment of an already confirmed booking (token -> balance). */
  private async recordBalance(p: CapturedPayment): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, p.bookingId);
      if (await this.repo.hasEvent(tx, booking.id, 'payment_captured', 'paymentOrderId', p.paymentOrderId)) return;
      if (!['CONFIRMED', 'FULFILLED'].includes(booking.status)) {
        await this.refundUnusable(tx, booking, p, `Balance paid while booking was ${booking.status.toLowerCase()}`);
        return;
      }
      await tx.booking.update({ where: { id: booking.id }, data: { paidPaise: { increment: p.amountPaise }, version: { increment: 1 } } });
      await this.repo.appendEvent(tx, booking.id, 'payment_captured', { data: { paymentOrderId: p.paymentOrderId, amountPaise: p.amountPaise, purpose: 'BALANCE' } });
    });
  }

  /** Moves a confirmed booking into fulfilment: catalogue bookings are fulfilled immediately. */
  async startFulfilment(bookingId: string): Promise<void> {
    const items = await this.prisma.bookingItem.findMany({ where: { bookingId, status: { not: 'CANCELLED' } } });
    // A club membership or yearly fee has nothing to deliver: it stays confirmed (the club module starts the membership).
    if (items.length && items.every((i) => ['CLUB_PLAN', 'CLUB_YEARLY_FEE', 'CLUB_PLACES'].includes(i.productType))) return;
    if (items.some((i) => SUPPLIER_TYPES.has(i.productType))) {
      return;
    }
    // Feed cruises have no supplier API: the booking stays CONFIRMED until our team has reserved the cabin with the cruise line.
    if (items.some((i) => i.productType === 'CRUISE_SAILING')) {
      return;
    }
    await this.markFulfilled(bookingId);
  }

  /** "Vouchers issued": CONFIRMED -> FULFILLED. */
  async markFulfilled(bookingId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, bookingId);
      if (booking.status !== 'CONFIRMED') return; // already fulfilled / cancelled meanwhile
      await this.repo.transition(tx, booking, 'FULFILLED', 'VOUCHERS_ISSUED');
      await tx.bookingItem.updateMany({ where: { bookingId, status: 'CONFIRMED' }, data: { status: 'FULFILLED' } });
      await this.outbox.publish(tx, {
        name: 'booking.fulfilled',
        payload: { bookingId, ref: booking.ref, userId: booking.userId },
        aggregateType: 'booking',
        aggregateId: bookingId,
      });
    });
  }

  /**
   * Compensating saga: supplier could not deliver after payment. The customer
   * must never be charged for something they did not get: cancel, release the
   * seats and refund everything that was paid.
   */
  async compensate(bookingId: string, reason: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, bookingId);
      if (booking.status !== 'CONFIRMED') return; // not (or no longer) in a state this saga owns
      const items = await tx.bookingItem.findMany({ where: { bookingId } });
      for (const item of items) {
        for (const holdId of holdIdsOf(item.meta)) await this.inventory.returnSeats(holdId, undefined, tx);
      }
      await tx.bookingItem.updateMany({ where: { bookingId }, data: { status: 'CANCELLED' } });
      await this.repo.transition(tx, booking, 'CANCELLED', 'SUPPLIER_FAILED', {
        data: { reason, refundPaise: booking.paidPaise },
        patch: { cancelledAt: new Date(), cancelReason: reason },
      });
      await this.outbox.publish(tx, {
        name: 'booking.cancelled',
        payload: {
          bookingId,
          ref: booking.ref,
          userId: booking.userId,
          scope: 'whole',
          departureIds: items.map((i) => i.departureId).filter((d): d is string => !!d),
          refundPaise: booking.paidPaise,
          reason,
        },
        aggregateType: 'booking',
        aggregateId: bookingId,
      });
      if (booking.paidPaise > 0) {
        await this.outbox.publish(tx, {
          name: 'refund.requested',
          payload: { requestRef: `${bookingId}:compensation`, bookingId, amountPaise: booking.paidPaise, reason },
          aggregateType: 'booking',
          aggregateId: bookingId,
        });
      }
    });
  }

  // -- helpers --------------------------------------------------------------

  private async refundUnusable(tx: Tx, booking: Booking, p: CapturedPayment, reason: string): Promise<void> {
    await this.repo.appendEvent(tx, booking.id, 'payment_captured', {
      data: { paymentOrderId: p.paymentOrderId, amountPaise: p.amountPaise, refundedAsUnusable: true, reason },
    });
    await this.outbox.publish(tx, {
      name: 'refund.requested',
      payload: { requestRef: `${booking.id}:unusable:${p.paymentOrderId}`, bookingId: booking.id, amountPaise: p.amountPaise, reason },
      aggregateType: 'booking',
      aggregateId: booking.id,
    });
  }

  private async expireAndRefund(p: CapturedPayment, reason: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, p.bookingId);
      if (await this.repo.hasEvent(tx, booking.id, 'payment_captured', 'paymentOrderId', p.paymentOrderId)) return;
      if (['HELD', 'PAYMENT_PENDING'].includes(booking.status)) {
        const current = booking.status === 'HELD' ? await this.repo.transition(tx, booking, 'PAYMENT_PENDING', 'PAY_CLICKED') : booking;
        await this.repo.transition(tx, current, 'EXPIRED', 'HOLD_LAPSED', { data: { reason } });
        await this.outbox.publish(tx, { name: 'booking.expired', payload: { bookingId: booking.id, ref: booking.ref }, aggregateType: 'booking', aggregateId: booking.id });
      }
      await this.refundUnusable(tx, booking, p, reason);
    });
  }
}

export const holdIdsOf = (meta: unknown): string[] => {
  const ids = (meta as { holdIds?: unknown } | null)?.holdIds;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
};

/** What each item has paid so far (pro rata when only a token was paid). */
export function splitPaid(items: Array<{ id: string; totalPaise: number }>, paidTotal: number, bookingTotal: number): Array<{ bookingItemId: string; paidPaise: number }> {
  const share = allocateTotals(
    bookingTotal === 0 ? 0 : Math.min(paidTotal, bookingTotal),
    items.map((i) => i.totalPaise),
  );
  return items.map((i, idx) => ({ bookingItemId: i.id, paidPaise: share[idx]! }));
}
