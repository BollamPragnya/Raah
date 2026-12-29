// The only file other modules may import from offers.
export { OffersModule } from './offers.module';
export { OffersService, type OfferContext, type OfferEvaluation } from './application/offers.service';
export type { AppliedOffer } from './domain/evaluator';
export { ServiceOffersService } from './application/service-offers.service';
export { OFFER_SERVICES, SERVICE_PATH, type OfferService } from './domain/service-offer';
