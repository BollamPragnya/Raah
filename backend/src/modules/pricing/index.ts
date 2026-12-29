// The only file other modules may import from pricing.
export { PricingModule } from './pricing.module';
export {
  QuoteService,
  type CustomerQuote,
  type QuoteRequest,
  type StoredQuote,
} from './application/quote.service';
export {
  CostResolverRegistry,
  type CostResolver,
  type QuoteItemRequest,
  type ResolveContext,
  type ResolvedCost,
} from './application/cost-resolver.registry';
export { PricingRulesService } from './application/pricing-rules.service';
export { TaxRatesService, PLACEHOLDER_GSTIN } from './application/tax-rates.service';
export { hashItems, type HashableItem } from './domain/items-hash';
export type { PriceLineInput, PricingBreakdown } from './domain/pricing-engine';
export { tcsFor } from './domain/pricing-engine';
export { CreateQuoteDto } from './presentation/dto/pricing.dto';
export { selectMarkupRule, markupFor, type MarkupRule } from './domain/pricing-engine';
