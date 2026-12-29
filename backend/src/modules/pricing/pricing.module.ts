import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue';
import { InventoryModule } from '../inventory';
import { OffersModule } from '../offers';
import { CostResolverRegistry } from './application/cost-resolver.registry';
import { PricingRulesService } from './application/pricing-rules.service';
import { QuoteService } from './application/quote.service';
import { TaxRatesService } from './application/tax-rates.service';
import { CatalogueCostResolver } from './infrastructure/catalogue-cost.resolver';
import { PricingController } from './presentation/pricing.controller';
import { TaxRatesController } from './presentation/tax-rates.controller';

@Module({
  imports: [CatalogueModule, InventoryModule, OffersModule],
  controllers: [PricingController, TaxRatesController],
  providers: [CostResolverRegistry, PricingRulesService, TaxRatesService, QuoteService, CatalogueCostResolver],
  exports: [QuoteService, CostResolverRegistry, PricingRulesService, TaxRatesService],
})
export class PricingModule {}
