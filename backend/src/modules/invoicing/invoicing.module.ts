import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { CrmModule } from '../crm';
import { IdentityModule } from '../identity';
import { NotificationsModule } from '../notifications';
import { PricingModule } from '../pricing';
import { BookingDeliveryService } from './application/booking-delivery.service';
import { InvoiceService } from './application/invoice.service';
import { InvoicingEventsHandler } from './application/invoicing-events.handler';
import { ChromiumPdfRenderer, PDF_RENDERER } from './infrastructure/pdf-renderer';
import { InvoicingController } from './presentation/invoicing.controller';

@Module({
  imports: [BookingModule, PricingModule, NotificationsModule, IdentityModule, CrmModule],
  controllers: [InvoicingController],
  providers: [InvoiceService, InvoicingEventsHandler, BookingDeliveryService, ChromiumPdfRenderer, { provide: PDF_RENDERER, useExisting: ChromiumPdfRenderer }],
  exports: [InvoiceService],
})
export class InvoicingModule {}
