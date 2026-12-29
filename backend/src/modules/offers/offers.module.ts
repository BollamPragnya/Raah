import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue';
import { OffersAdminService } from './application/offers-admin.service';
import { OffersEventsHandler } from './application/offers-events.handler';
import { OffersService } from './application/offers.service';
import { ServiceOffersService } from './application/service-offers.service';
import { OfferCounters } from './infrastructure/offer-counters';
import { OffersController } from './presentation/offers.controller';

@Module({
  imports: [CatalogueModule],
  controllers: [OffersController],
  providers: [OffersService, OffersAdminService, OffersEventsHandler, OfferCounters, ServiceOffersService],
  exports: [OffersService, ServiceOffersService],
})
export class OffersModule {}
