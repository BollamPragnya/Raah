// The only file other modules may import from partner.
export { PartnerModule } from './partner.module';
export { PartnerDirectory, type PartnerRef } from './application/partner-directory.service';
export { MAX_COMMISSION_BPS, splitPayable } from './domain/rules';
