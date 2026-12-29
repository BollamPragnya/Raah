import { CatalogueModule } from '../catalogue';
import { PaymentsModule } from '../payments';
import { CrmBookingService } from './application/crm-booking.service';
import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { TenantsModule } from '../tenants';
import { IdentityModule } from '../identity';
import { PricingModule } from '../pricing';
import { CrmEventsHandler } from './application/crm-events.handler';
import { CrmFacade } from './application/crm.facade';
import { CrmQuoteService } from './application/crm-quote.service';
import { LeadService } from './application/lead.service';
import { CrmController } from './presentation/crm.controller';

@Module({
  imports: [TenantsModule, IdentityModule, PricingModule, BookingModule, PaymentsModule, CatalogueModule],
  controllers: [CrmController],
  providers: [LeadService, CrmQuoteService, CrmEventsHandler, CrmFacade, CrmBookingService],
  exports: [CrmFacade],
})
export class CrmModule {}
