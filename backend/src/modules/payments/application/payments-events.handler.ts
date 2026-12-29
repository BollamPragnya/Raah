import { Injectable } from '@nestjs/common';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { PaymentService } from './payment.service';
import { RefundService } from './refund.service';

@Injectable()
export class PaymentsEventsHandler {
  constructor(
    private readonly refunds: RefundService,
    private readonly payments: PaymentService,
  ) {}

  /** A booking that expired or was abandoned will never be paid: any wallet balance its open orders held goes back now, not in an hour. */
  @OnDomainEvent('booking.expired')
  async onBookingExpired(event: DomainEvent<'booking.expired'>): Promise<void> {
    await this.payments.expireOpenOrdersOf(event.payload.bookingId);
  }

  /** Booking cancellations, failed fulfilment and unusable payments all arrive here as refund requests. */
  @OnDomainEvent('refund.requested')
  async onRefundRequested(event: DomainEvent<'refund.requested'>): Promise<void> {
    const { requestRef, bookingId, amountPaise, reason, requestedBy } = event.payload;
    await this.refunds.request({ requestRef, bookingId, amountPaise, reason, requestedBy });
  }
}
