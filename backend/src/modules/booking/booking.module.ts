import { Module } from '@nestjs/common';
import { FraudModule } from '../fraud';
import { IdentityModule } from '../identity';
import { InventoryModule } from '../inventory';
import { OffersModule } from '../offers';
import { PricingModule } from '../pricing';
import { BookingEventsHandler } from './application/booking-events.handler';
import { BookingLifecycleService } from './application/booking-lifecycle.service';
import { BookingQueryService } from './application/booking-query.service';
import { BookingFacade } from './application/booking.facade';
import { CancelBookingUseCase } from './application/cancel-booking.use-case';
import { ConsultantBookingUseCase } from './application/consultant-booking.use-case';
import { CartService } from './application/cart.service';
import { ConfirmBookingUseCase } from './application/confirm-booking.use-case';
import { CreateBookingUseCase } from './application/create-booking.use-case';
import { ModifyBookingUseCase } from './application/modify-booking.use-case';
import { TenantBookingQueryService } from './application/tenant-booking-query.service';
import { SeatAcquirer } from './application/seat-acquirer.service';
import { BookingRepository } from './infrastructure/booking.repository';
import { BookingController } from './presentation/booking.controller';
import { TenantBookingController } from './presentation/tenant-booking.controller';

@Module({
  imports: [IdentityModule, InventoryModule, PricingModule, OffersModule, FraudModule],
  controllers: [BookingController, TenantBookingController],
  providers: [
    BookingRepository,
    CartService,
    ConsultantBookingUseCase,
    SeatAcquirer,
    CreateBookingUseCase,
    ConfirmBookingUseCase,
    CancelBookingUseCase,
    ModifyBookingUseCase,
    BookingQueryService,
    TenantBookingQueryService,
    BookingLifecycleService,
    BookingEventsHandler,
    BookingFacade,
  ],
  exports: [BookingFacade],
})
export class BookingModule {}
