import { Injectable } from '@nestjs/common';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { BookingRepository } from '../infrastructure/booking.repository';
import { BookingLifecycleService } from './booking-lifecycle.service';
import { ConfirmBookingUseCase } from './confirm-booking.use-case';
import { ModifyBookingUseCase } from './modify-booking.use-case';

const MAX_FAILED_PAYMENTS = 3;

/** Reacts to payments, suppliers and fraud decisions; every handler is safe to run twice. */
@Injectable()
export class BookingEventsHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly confirm: ConfirmBookingUseCase,
    private readonly modify: ModifyBookingUseCase,
    private readonly lifecycle: BookingLifecycleService,
    private readonly outbox: OutboxService,
  ) {}

  @OnDomainEvent('payment.captured')
  async onPaymentCaptured(event: DomainEvent<'payment.captured'>): Promise<void> {
    const p = event.payload;
    if (p.purpose === 'MODIFICATION') return this.modify.onPaymentCaptured(p.bookingId, p.amountPaise, p.paymentOrderId);
    await this.confirm.onPaymentCaptured({ paymentOrderId: p.paymentOrderId, bookingId: p.bookingId, amountPaise: p.amountPaise, purpose: p.purpose, cardBin: p.cardBin });
  }

  /**
   * A booking that lapses or is abandoned after partial payment (split-pay shares) must give the money back.
   * Idempotent on the request reference, so a redelivered event refunds once.
   */
  @OnDomainEvent('booking.expired')
  async onExpiredRefund(event: DomainEvent<'booking.expired'>): Promise<void> {
    const booking = await this.prisma.booking.findUnique({ where: { id: event.payload.bookingId }, select: { id: true, paidPaise: true, refundedPaise: true } });
    const owed = booking ? booking.paidPaise - booking.refundedPaise : 0;
    if (!booking || owed <= 0) return;
    await this.prisma.inTransaction((tx) =>
      this.outbox.publish(tx, {
        name: 'refund.requested',
        payload: { requestRef: `${booking.id}:expired`, bookingId: booking.id, amountPaise: owed, reason: 'Booking expired before it was fully paid' },
        aggregateType: 'booking',
        aggregateId: booking.id,
      }),
    );
  }

  /** One failed attempt can be retried; repeated failures end the checkout early. */
  @OnDomainEvent('payment.failed')
  async onPaymentFailed(event: DomainEvent<'payment.failed'>): Promise<void> {
    const { bookingId, paymentOrderId, reason } = event.payload;
    const shouldExpire = await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, bookingId);
      if (!['HELD', 'PAYMENT_PENDING'].includes(booking.status)) return false;
      if (await this.repo.hasEvent(tx, bookingId, 'payment_failed', 'paymentOrderId', paymentOrderId)) return false;
      await this.repo.appendEvent(tx, bookingId, 'payment_failed', { data: { paymentOrderId, reason } });
      return (await tx.bookingEvent.count({ where: { bookingId, type: 'payment_failed' } })) >= MAX_FAILED_PAYMENTS;
    });
    if (shouldExpire) await this.lifecycle.expireOne(bookingId, 'PAYMENT_FAILED');
  }

  @OnDomainEvent('supplier.fulfilment_succeeded')
  async onFulfilled(event: DomainEvent<'supplier.fulfilment_succeeded'>): Promise<void> {
    await this.confirm.markFulfilled(event.payload.bookingId);
  }

  @OnDomainEvent('supplier.fulfilment_failed')
  async onFulfilmentFailed(event: DomainEvent<'supplier.fulfilment_failed'>): Promise<void> {
    await this.confirm.compensate(event.payload.bookingId, `Supplier could not confirm: ${event.payload.reason}`);
  }

  /** A fraud reviewer's verdict on a flagged, already-paid booking. */
  @OnDomainEvent('fraud.review_resolved')
  async onFraudResolved(event: DomainEvent<'fraud.review_resolved'>): Promise<void> {
    const { bookingId, decision } = event.payload;
    const booking = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) return;
    await this.prisma.booking.update({ where: { id: bookingId }, data: { fraudDecision: decision === 'approve' ? 'ALLOW' : 'BLOCK' } });
    if (booking.status === 'CONFIRMED') {
      if (decision === 'approve') await this.confirm.startFulfilment(bookingId);
      else await this.confirm.compensate(bookingId, 'Declined after fraud review');
    } else if (decision === 'reject' && ['HELD', 'PAYMENT_PENDING'].includes(booking.status)) {
      await this.lifecycle.expireOne(bookingId, 'HOLD_LAPSED');
    }
  }

  /** Refund done: track the money, and close the booking once everything owed has gone back. */
  @OnDomainEvent('refund.processed')
  async onRefundProcessed(event: DomainEvent<'refund.processed'>): Promise<void> {
    const { bookingId, amountPaise, refundId } = event.payload;
    await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, bookingId);
      if (await this.repo.hasEvent(tx, bookingId, 'refund_processed', 'refundId', refundId)) return;
      const refunded = booking.refundedPaise + amountPaise;
      await tx.booking.update({ where: { id: bookingId }, data: { refundedPaise: refunded } });
      await this.repo.appendEvent(tx, bookingId, 'refund_processed', { data: { refundId, amountPaise } });

      if (booking.status === 'CANCELLED') {
        const owed = await this.owedRefund(tx, bookingId);
        if (refunded >= owed) await this.repo.transition(tx, { ...booking, status: 'CANCELLED' }, 'REFUNDED', 'REFUND_PROCESSED', { data: { refundedPaise: refunded } });
      }
    });
  }

  /** Sum of refunds promised by the cancellation events of this booking. */
  private async owedRefund(tx: Parameters<Parameters<PrismaService['inTransaction']>[0]>[0], bookingId: string): Promise<number> {
    const events = await tx.bookingEvent.findMany({ where: { bookingId, type: { in: ['customer_cancelled', 'partial_cancel', 'supplier_failed'] } }, select: { data: true } });
    return events.reduce((s, e) => s + Number((e.data as { refundPaise?: number } | null)?.refundPaise ?? 0), 0);
  }
}
