import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { Job } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { BookingDeliveryService } from './booking-delivery.service';
import { DocumentJob, InvoiceService } from './invoice.service';

@Injectable()
export class InvoicingEventsHandler implements OnApplicationBootstrap {
  constructor(
    private readonly invoices: InvoiceService,
    private readonly delivery: BookingDeliveryService,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** PDFs render in a worker, never in the request. */
  onApplicationBootstrap(): void {
    if (!this.cfg.ENABLE_WORKERS) return;
    this.queues.worker<DocumentJob>(QUEUES.PDF, (job: Job<DocumentJob>) => this.invoices.generate(job.data), { concurrency: 2 });
  }

  @OnDomainEvent('booking.confirmed')
  async onConfirmed(e: DomainEvent<'booking.confirmed'>): Promise<void> {
    await this.invoices.issueForBooking(e.payload.bookingId);
  }

  @OnDomainEvent('booking.fulfilled')
  async onFulfilled(e: DomainEvent<'booking.fulfilled'>): Promise<void> {
    await this.invoices.queueVoucher(e.payload.bookingId);
  }

  /** The cancelled value is reversed by a credit note (a refund alone is not a tax document); the customer gets a cancellation note. */
  @OnDomainEvent('booking.cancelled')
  async onCancelled(e: DomainEvent<'booking.cancelled'>): Promise<void> {
    const { bookingId, refundPaise, reason } = e.payload;
    if (refundPaise > 0) await this.invoices.issueCreditNote(bookingId, refundPaise, reason, e.id);
    if (e.payload.scope === 'whole') await this.delivery.queueCancelled(bookingId, refundPaise, reason, e.id);
  }

  /** Every captured payment: confirmation (first one), receipt, and the advance-paid or fully-paid message. */
  @OnDomainEvent('payment.captured')
  async onPaymentCaptured(e: DomainEvent<'payment.captured'>): Promise<void> {
    if (e.payload.purpose === 'MODIFICATION' || e.payload.purpose === 'GROUP_SHARE') return;
    await this.delivery.queuePaid(e.payload.paymentOrderId);
  }

  @OnDomainEvent('booking.modified')
  async onModified(e: DomainEvent<'booking.modified'>): Promise<void> {
    const { bookingId, deltaPaise } = e.payload;
    if (deltaPaise > 0) await this.invoices.issueSupplementary(bookingId, deltaPaise);
    else if (deltaPaise < 0) await this.invoices.issueCreditNote(bookingId, -deltaPaise, 'Booking changed to a lower-priced itinerary', e.id);
    await this.invoices.queueVoucher(bookingId);
  }
}
