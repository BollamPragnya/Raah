import { Injectable, Module } from '@nestjs/common';
import { DomainEvent } from '../../common/events/event-catalog';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { BookingModule } from '../booking';
import { FraudModule } from '../fraud';
import { LedgerService } from './application/ledger.service';
import { WalletService } from './application/wallet.service';
import { WalletController } from './presentation/wallet.controller';

@Injectable()
class WalletEventsHandler {
  constructor(private readonly wallet: WalletService) {}

  /** A referred friend finished their first trip: reward the referrer (after the fraud checks). */
  @OnDomainEvent('booking.completed')
  async onCompleted(e: DomainEvent<'booking.completed'>): Promise<void> {
    await this.wallet.rewardReferrerFor(e.payload.userId, e.payload.bookingId);
  }
}

@Module({
  imports: [BookingModule, FraudModule],
  controllers: [WalletController],
  providers: [LedgerService, WalletService, WalletEventsHandler],
  exports: [LedgerService, WalletService],
})
export class WalletModule {}
