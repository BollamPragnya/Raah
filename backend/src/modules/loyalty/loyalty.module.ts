import { Body, Controller, Get, Global, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators';
import { AuthUser } from '../../common/auth/auth.types';
import { DomainEvent } from '../../common/events/event-catalog';
import { Idempotent } from '../../common/idempotency/idempotency.interceptor';
import { USER_TIER } from '../../common/loyalty/user-tier';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { BookingModule } from '../booking';
import { WalletModule } from '../wallet';
import { LoyaltyService } from './application/loyalty.service';
import { EARNING_SERVICES, TIER_NAMES, TierName } from './domain/rules';

class RedeemDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) points!: number;
}
class AdjustDto {
  @IsUUID() userId!: string;
  @Type(() => Number) @IsInt() @Min(-1_000_000) @Max(1_000_000) points!: number;
  @IsString() @MinLength(3) @MaxLength(200) note!: string;
}
class AccountsQuery {
  @IsOptional() @IsIn(['MEMBER', 'SILVER', 'GOLD', 'PLATINUM']) tier?: string;
  @IsOptional() @IsString() @MaxLength(60) search?: string;
}

@Injectable()
class LoyaltyEventsHandler {
  constructor(private readonly loyalty: LoyaltyService) {}

  /** The trip ended: award the points (once per booking). */
  @OnDomainEvent('booking.completed')
  async onCompleted(e: DomainEvent<'booking.completed'>): Promise<void> {
    await this.loyalty.earnForBooking(e.payload.bookingId);
  }

  /** A refund after the trip: take back the points the booking no longer earns. */
  @OnDomainEvent('refund.processed')
  async onRefund(e: DomainEvent<'refund.processed'>): Promise<void> {
    await this.loyalty.reverseAfterRefund(e.payload.bookingId, e.payload.refundId);
  }
}

class TierDto {
  @IsIn(TIER_NAMES) tier!: TierName;
  @Type(() => Number) @IsInt() @Min(0) @Max(10_000_000) minQualifyingPoints!: number;
  @Type(() => Number) @IsInt() @Min(10_000) @Max(50_000) earnBps!: number;
}
/** Limits here stop nonsense; the business limits (and their messages) are in settingsIssue. */
class SettingsDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(100_000) paisePer100Points!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(5_000) maxShareBps!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(100_000) minRedeemPoints!: number;
  @Type(() => Number) @IsInt() @Min(6) @Max(120) expiryMonths!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(90) expiryNoticeDays!: number;
  @IsArray() @ArrayMinSize(4) @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => TierDto) tiers!: TierDto[];
}

class RateDto {
  @IsIn(EARNING_SERVICES as unknown as string[]) category!: string;
  @Type(() => Number) @IsInt() @Min(1_000) @Max(1_000_000) paisePerPoint!: number;
}

@ApiTags('loyalty')
@ApiBearerAuth()
@Controller()
class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get('me/loyalty')
  me(@CurrentUser() u: AuthUser) {
    return this.loyalty.summary(u.sub);
  }

  @Post('me/loyalty/redeem')
  @HttpCode(200)
  @Idempotent()
  redeem(@CurrentUser() u: AuthUser, @Body() dto: RedeemDto) {
    return this.loyalty.redeem(u.sub, dto.points);
  }

  @Roles('ADMIN', 'FINANCE', 'SUPPORT_AGENT')
  @Get('admin/loyalty/accounts')
  accounts(@Query() q: AccountsQuery) {
    return this.loyalty.listAccounts(q);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('admin/loyalty/liability')
  liability() {
    return this.loyalty.liability();
  }

  /** Read-only for consultants too, so they can mention the customer's points on the call. */
  @Roles('ADMIN', 'FINANCE', 'SUPPORT_AGENT', 'OPS_MANAGER', 'CONSULTANT')
  @Get('admin/loyalty/accounts/:userId')
  account(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.loyalty.summary(userId);
  }

  @Roles('ADMIN', 'FINANCE', 'SUPPORT_AGENT')
  @Get('admin/loyalty/rates')
  rates() {
    return this.loyalty.rates();
  }

  @Roles('ADMIN')
  @Post('admin/loyalty/rates')
  @HttpCode(200)
  setRate(@CurrentUser() a: AuthUser, @Body() dto: RateDto) {
    return this.loyalty.setRate(a, dto.category, dto.paisePerPoint);
  }

  /** What a point is worth, the share of a booking points can pay, the minimum, expiry and tiers. */
  @Roles('ADMIN', 'FINANCE', 'SUPPORT_AGENT')
  @Get('admin/loyalty/settings')
  settings() {
    return this.loyalty.settingsView();
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('admin/loyalty/settings/history')
  settingsHistory() {
    return this.loyalty.settingsHistory();
  }

  /** Admins only. A new point value applies to points earned from now on; points held keep their value. */
  @Roles('ADMIN')
  @Put('admin/loyalty/settings')
  updateSettings(@CurrentUser() a: AuthUser, @Body() dto: SettingsDto) {
    return this.loyalty.updateSettings(a, dto);
  }

  @Roles('ADMIN')
  @Post('admin/loyalty/adjust')
  @HttpCode(200)
  adjust(@CurrentUser() a: AuthUser, @Body() dto: AdjustDto) {
    return this.loyalty.adjust(a, dto.userId, dto.points, dto.note);
  }
}

/** Global only so the offers engine can read a customer's tier through the USER_TIER token without importing this module. */
@Global()
@Module({
  imports: [BookingModule, WalletModule],
  controllers: [LoyaltyController],
  providers: [LoyaltyService, LoyaltyEventsHandler, { provide: USER_TIER, useExisting: LoyaltyService }],
  exports: [LoyaltyService, USER_TIER],
})
export class LoyaltyModule {}
