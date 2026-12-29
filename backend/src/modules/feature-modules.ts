import { B2bAgentsModule } from './b2b-agents';
import { AnalyticsModule } from './analytics';
import { BookingModule } from './booking';
import { CatalogueModule } from './catalogue';
import { CommsModule } from './comms';
import { CrmModule } from './crm';
import { CurrencyModule } from './currency';
import { CustomiserModule } from './customiser';
import { FraudModule } from './fraud';
import { GroupBookingModule } from './group-booking';
import { IdentityModule } from './identity';
import { InventoryModule } from './inventory';
import { InvoicingModule } from './invoicing';
import { LoyaltyModule } from './loyalty';
import { MediaModule } from './media';
import { NotificationsModule } from './notifications';
import { OffersModule } from './offers';
import { PartnerModule } from './partner';
import { PartnerLiteModule } from './partner-lite';
import { PayoutsModule } from './payouts';
import { PaymentsModule } from './payments';
import { PricingModule } from './pricing';
import { ReportingModule } from './reporting';
import { PromosModule } from './promos';
import { ReviewsModule } from './reviews';
import { SearchModule } from './search';
import { SiteAccessModule } from './site-access';
import { SupportModule } from './support';
import { TenantCrmModule } from './tenant-crm';
import { TenantFinanceModule } from './tenant-finance';
import { TenantsModule } from './tenants';
import { WalletModule } from './wallet';

/**
 * Every feature module in the monolith. Adding a service = one line here.
 * Order is irrelevant (Nest resolves the graph); modules talk only through the
 * services/events exported from their index.ts.
 */
export const FEATURE_MODULES = [IdentityModule, MediaModule, CatalogueModule, InventoryModule, OffersModule, PricingModule, FraudModule, BookingModule, PaymentsModule, NotificationsModule, InvoicingModule, CrmModule, CurrencyModule, PartnerLiteModule, PartnerModule, B2bAgentsModule, PayoutsModule, LoyaltyModule, GroupBookingModule, WalletModule, ReviewsModule, SupportModule, ReportingModule, CustomiserModule, SearchModule, AnalyticsModule, CommsModule, PromosModule, SiteAccessModule];
