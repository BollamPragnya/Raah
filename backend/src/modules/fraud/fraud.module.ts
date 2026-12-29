import { Module } from '@nestjs/common';
import { FraudEventsHandler } from './application/fraud-events.handler';
import { FraudService } from './application/fraud.service';
import { RISK_MODEL, RulesRiskModel } from './domain/risk-rules';
import { FraudController } from './presentation/fraud.controller';

@Module({
  controllers: [FraudController],
  // Phase 3: bind RISK_MODEL to an ML-backed implementation; nothing else changes.
  providers: [FraudService, FraudEventsHandler, { provide: RISK_MODEL, useClass: RulesRiskModel }],
  exports: [FraudService],
})
export class FraudModule {}
