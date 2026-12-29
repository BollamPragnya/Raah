import { Injectable, Module } from '@nestjs/common';
import { DomainEvent } from '../../common/events/event-catalog';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { PartnerService } from './application/partner.service';
import { PartnerController } from './presentation/partner.controller';

@Injectable()
class PartnerEventsHandler {
  constructor(private readonly partners: PartnerService) {}

  /** Every paid booking triggers a confirmation request to the partners behind its items. */
  @OnDomainEvent('booking.confirmed')
  async onConfirmed(e: DomainEvent<'booking.confirmed'>): Promise<void> {
    await this.partners.requestForBooking(e.payload.bookingId);
  }
}

@Module({
  imports: [BookingModule, IdentityModule],
  controllers: [PartnerController],
  providers: [PartnerService, PartnerEventsHandler],
  exports: [PartnerService],
})
export class PartnerLiteModule {}
