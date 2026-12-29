import { Module } from '@nestjs/common';
import { FxService } from './application/fx.service';
import { CurrencyController } from './presentation/currency.controller';

@Module({
  controllers: [CurrencyController],
  providers: [FxService],
  exports: [FxService],
})
export class CurrencyModule {}
