import { Body, Controller, Get, HttpCode, Injectable, Module, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { CurrentUser, Public, Roles } from '../../common/auth/auth.decorators';
import { AuthUser } from '../../common/auth/auth.types';
import { DomainEvent } from '../../common/events/event-catalog';
import { Idempotent } from '../../common/idempotency/idempotency.interceptor';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { PaymentsModule } from '../payments';
import { GroupBookingService } from './application/group-booking.service';

class MemberDto {
  @IsString() @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(120) contact?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(2_000_000_000) amountPaise!: number;
}
class CreateGroupDto {
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => MemberDto) members?: MemberDto[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(20) splitBetween?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) names?: string[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(72) windowHours?: number;
}
class VerifyDto {
  @IsString() @MaxLength(60) orderId!: string;
  @IsString() @MaxLength(120) gatewayPaymentId!: string;
  @IsOptional() @IsString() @MaxLength(300) signature?: string;
}
class SimulateDto {
  @IsString() @MaxLength(60) orderId!: string;
}
class TransferDto {
  @IsString() @MaxLength(20) toPhone!: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

@Injectable()
class GroupEventsHandler {
  constructor(private readonly groups: GroupBookingService) {}

  @OnDomainEvent('payment.captured')
  async onCaptured(e: DomainEvent<'payment.captured'>): Promise<void> {
    if (e.payload.purpose === 'GROUP_SHARE') await this.groups.onShareCaptured(e.payload.paymentOrderId);
  }

  @OnDomainEvent('booking.expired')
  async onExpired(e: DomainEvent<'booking.expired'>): Promise<void> {
    await this.groups.closeGroup(e.payload.bookingId, 'EXPIRED');
  }

  @OnDomainEvent('booking.confirmed')
  async onConfirmed(e: DomainEvent<'booking.confirmed'>): Promise<void> {
    await this.groups.closeGroup(e.payload.bookingId, 'COMPLETE');
  }
}

/** The booking owner splits a held booking and follows who has paid. */
@ApiTags('group-booking')
@ApiBearerAuth()
@Controller()
class GroupBookingController {
  constructor(private readonly groups: GroupBookingService) {}

  @Post('group-bookings/:ref')
  @Idempotent({ required: false })
  create(@CurrentUser() u: AuthUser, @Param('ref') ref: string, @Body() dto: CreateGroupDto) {
    return this.groups.create(u.sub, ref, dto);
  }

  @Get('group-bookings/:ref')
  view(@CurrentUser() u: AuthUser, @Param('ref') ref: string) {
    return this.groups.view(u.sub, ref);
  }

  @Post('group-bookings/:ref/shares/:shareId/resend')
  @HttpCode(200)
  @RateLimit({ name: 'group-resend', limit: 20, windowSeconds: 3600, by: ['user'] })
  resend(@CurrentUser() u: AuthUser, @Param('ref') ref: string, @Param('shareId') shareId: string) {
    return this.groups.resend(u.sub, ref, shareId);
  }

  @Post('group-bookings/:ref/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @Param('ref') ref: string) {
    return this.groups.cancel(u.sub, ref);
  }

  @Post('bookings/:ref/transfer')
  @HttpCode(200)
  @RateLimit({ name: 'booking-transfer', limit: 10, windowSeconds: 3600, by: ['user'] })
  transfer(@CurrentUser() u: AuthUser, @Param('ref') ref: string, @Body() dto: TransferDto) {
    return this.groups.transfer(u, ref, dto);
  }

  @Get('bookings/:ref/transfers')
  transfers(@CurrentUser() u: AuthUser, @Param('ref') ref: string) {
    return this.groups.transfersOf(ref, u.sub, false);
  }

  @Roles('ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT')
  @Post('admin/bookings/:ref/transfer')
  @HttpCode(200)
  staffTransfer(@CurrentUser() a: AuthUser, @Param('ref') ref: string, @Body() dto: TransferDto) {
    return this.groups.transfer(a, ref, dto, true);
  }
}

/** A group member pays their share. The signed link is the credential, so these routes carry no login. */
@ApiTags('group-booking')
@Controller('group-pay')
class GroupPayController {
  constructor(private readonly groups: GroupBookingService) {}

  @Public()
  @Get(':token')
  @RateLimit({ name: 'group-pay-view', limit: 60, windowSeconds: 60, by: ['ip'] })
  view(@Param('token') token: string) {
    return this.groups.memberView(token);
  }

  @Public()
  @Post(':token/order')
  @HttpCode(200)
  @RateLimit({ name: 'group-pay-order', limit: 10, windowSeconds: 60, by: ['ip'] })
  order(@Param('token') token: string) {
    return this.groups.memberOrder(token);
  }

  @Public()
  @Post(':token/dev-simulate')
  @HttpCode(200)
  @RateLimit({ name: 'group-pay-sim', limit: 20, windowSeconds: 60, by: ['ip'] })
  simulate(@Param('token') token: string, @Body() dto: SimulateDto) {
    return this.groups.memberSimulate(token, dto.orderId);
  }

  @Public()
  @Post(':token/verify')
  @HttpCode(200)
  @RateLimit({ name: 'group-pay-verify', limit: 20, windowSeconds: 60, by: ['ip'] })
  verify(@Param('token') token: string, @Body() dto: VerifyDto) {
    return this.groups.memberVerify(token, dto);
  }
}

@Module({
  imports: [BookingModule, PaymentsModule, IdentityModule],
  controllers: [GroupBookingController, GroupPayController],
  providers: [GroupBookingService, GroupEventsHandler],
  exports: [GroupBookingService],
})
export class GroupBookingModule {}
