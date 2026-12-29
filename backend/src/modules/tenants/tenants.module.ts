import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { TenantCrmModule } from '../tenant-crm';
import { TenantFinanceModule } from '../tenant-finance';
import { DnsResolver } from './application/dns-resolver';
import { DomainsService } from './application/domains.service';
import { AgreementsService } from './application/agreements.service';
import { AgreementsAdminController, AgreementsTenantController } from './presentation/agreements.controller';
import { SiteAttributionService } from './application/site-attribution.service';
import { SiteService } from './application/site.service';
import { TeamService } from './application/team.service';
import { SiteController, WhiteLabelAdminController, WhiteLabelController } from './presentation/white-label.controller';
import { TeamController } from './presentation/team.controller';
import { OnboardingService } from './application/onboarding.service';
import { TenantsService } from './application/tenants.service';
import { OnboardingController } from './presentation/onboarding.controller';
import { TenantsController } from './presentation/tenants.controller';

@Module({
  imports: [IdentityModule, TenantFinanceModule, TenantCrmModule],
  controllers: [AgreementsAdminController, AgreementsTenantController, TenantsController, OnboardingController, TeamController, WhiteLabelController, WhiteLabelAdminController, SiteController],
  providers: [TenantsService, OnboardingService, TeamService, DomainsService, DnsResolver, SiteService, SiteAttributionService, AgreementsService],
  exports: [TenantsService, SiteService, AgreementsService],
})
export class TenantsModule {}
