import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { OffersAdminService } from './offers-admin.service';
import { OffersService } from './offers.service';

@Injectable()
export class OffersEventsHandler implements OnModuleInit {
  constructor(
    private readonly offers: OffersService,
    private readonly admin: OffersAdminService,
    private readonly scheduled: ScheduledJobs,
  ) {}

  /** Package offers start and end on their dates: the worker ticks every minute. */
  onModuleInit(): void {
    this.scheduled.register('offers.sync-products', '* * * * *', () => this.admin.syncProductOffers());
  }

  /** A booking that never completed payment gives its coupon/flash-deal units back. */
  @OnDomainEvent('booking.expired')
  async onExpired(event: DomainEvent<'booking.expired'>): Promise<void> {
    await this.offers.releaseForBooking(event.payload.bookingId);
  }

  /** Cancellations also free flash-deal quantity and limited-use coupons. */
  @OnDomainEvent('booking.cancelled')
  async onCancelled(event: DomainEvent<'booking.cancelled'>): Promise<void> {
    if (event.payload.scope === 'whole') await this.offers.releaseForBooking(event.payload.bookingId);
  }
}
