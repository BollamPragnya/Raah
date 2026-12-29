import { Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { ScheduledJobs } from '../../common/queue/scheduled-jobs';
import { BookingModule } from '../booking';
import { CatalogueModule } from '../catalogue';
import { PaymentsModule } from '../payments';
import { PricingModule } from '../pricing';
import { BrandingService } from './application/branding.service';
import { IdentityModule } from '../identity';
import { CommercialPaymentsService } from './application/commercial-payments.service';
import { CommercialPaymentsAdminController, CommercialPaymentsTenantController } from './presentation/commercial-payments.controller';
import { CommissionRulesService } from './application/commission-rules.service';
import { CommissionAdminController, CommissionTenantController } from './presentation/commission.controller';
import { FranchiseService } from './application/franchise.service';
import { TerritoriesService } from './application/territories.service';
import { FranchiseAdminController, FranchiseTenantController } from './presentation/franchise.controller';
import { FeaturesService } from './application/features.service';
import { FinancialReportsService } from './application/financial-reports.service';
import { PartnerPricingService } from './application/partner-pricing.service';
import { QuotationsService } from './application/quotations.service';
import { EarningsService } from './application/earnings.service';
import { LedgerService } from './application/ledger.service';
import { PayoutsService } from './application/payouts.service';
import { SalesService } from './application/sales.service';
import { SubscriptionsService } from './application/subscriptions.service';
import { TermsService } from './application/terms.service';
import { FinanceAdminController, FinanceTenantController } from './presentation/finance.controller';
import { PartnerPricingAdminController, PartnerQuotationController } from './presentation/partner.controller';

/** Daily: bill ended subscription periods, then prove every wallet against its ledger. */
@Injectable()
class FinanceJobs implements OnModuleInit {
  private readonly logger = new Logger('TenantFinanceJobs');

  constructor(
    private readonly scheduled: ScheduledJobs,
    private readonly subs: SubscriptionsService,
    private readonly ledger: LedgerService,
    private readonly commercial: CommercialPaymentsService,
    private readonly earnings: EarningsService,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('tenant.subscriptions.renew', '15 2 * * *', async () => {
      const r = await this.subs.renewDue();
      this.logger.log(`renewal: ${JSON.stringify(r)}`);
    });
    this.scheduled.register('tenant.commercial-payments.housekeeping', '*/20 * * * *', async () => {
      const closed = await this.commercial.expireStale();
      const r = await this.commercial.reconcile();
      if (!r.clean) this.logger.error(`COMMERCIAL PAYMENTS NEED REVIEW: stuck=${r.stuck.length} mismatches=${r.mismatches.length} duplicates=${r.duplicates.length} refunds=${r.pendingRefunds.length} (closed ${closed})`);
    });
    this.scheduled.register('tenant.commissions.release', '*/15 * * * *', async () => {
      const n = await this.earnings.release();
      if (n) this.logger.log(`commissions released: ${n}`);
    });
    this.scheduled.register('tenant.wallets.reconcile', '50 2 * * *', async () => {
      const r = await this.ledger.reconcile();
      if (r.mismatches.length) this.logger.error(`TENANT WALLET MISMATCH: ${JSON.stringify(r.mismatches)}`);
    });
  }
}

@Module({
  imports: [BookingModule, CatalogueModule, IdentityModule, PaymentsModule, PricingModule],
  controllers: [CommissionAdminController, CommissionTenantController, CommercialPaymentsTenantController, CommercialPaymentsAdminController, FranchiseAdminController, FranchiseTenantController, FinanceAdminController, FinanceTenantController, PartnerQuotationController, PartnerPricingAdminController],
  providers: [CommissionRulesService, CommercialPaymentsService, FranchiseService, TerritoriesService, LedgerService, SubscriptionsService, TermsService, EarningsService, PayoutsService, SalesService, FeaturesService, BrandingService, PartnerPricingService, QuotationsService, FinancialReportsService, FinanceJobs],
  exports: [SubscriptionsService, LedgerService, FeaturesService, BrandingService, FranchiseService, CommissionRulesService, EarningsService, TermsService],
})
export class TenantFinanceModule {}
