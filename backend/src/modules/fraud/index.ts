// The only file other modules may import from fraud.
export { FraudModule } from './fraud.module';
export { FraudService, type CheckoutContext, type FraudAssessment } from './application/fraud.service';
export type { RiskDecision } from './domain/risk-rules';
