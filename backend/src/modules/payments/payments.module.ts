import { SiteAccessModule } from '../site-access';
import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { CurrencyModule } from '../currency';
import { IdentityModule } from '../identity';
import { OffersModule } from '../offers';
import { WalletModule } from '../wallet';
import { PaymentLinkService } from './application/payment-link.service';
import { PaymentService } from './application/payment.service';
import { PaymentsEventsHandler } from './application/payments-events.handler';
import { PaymentsJobsService } from './application/payments-jobs.service';
import { ReconciliationService } from './application/reconciliation.service';
import { RefundService } from './application/refund.service';
import { WebhookService } from './application/webhook.service';
import { GatewayRegistry } from './infrastructure/gateway-registry';
import { PaymentsController } from './presentation/payments.controller';

@Module({
  imports: [SiteAccessModule, BookingModule, CurrencyModule, IdentityModule, OffersModule, WalletModule],
  controllers: [PaymentsController],
  providers: [GatewayRegistry, PaymentService, RefundService, WebhookService, ReconciliationService, PaymentsJobsService, PaymentsEventsHandler, PaymentLinkService],
  exports: [RefundService, GatewayRegistry, PaymentService, PaymentLinkService, WebhookService],
})
export class PaymentsModule {}
