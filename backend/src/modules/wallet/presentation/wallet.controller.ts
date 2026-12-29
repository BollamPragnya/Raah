import { Body, Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { Idempotent } from '../../../common/idempotency/idempotency.interceptor';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { LedgerService } from '../application/ledger.service';
import { WalletService } from '../application/wallet.service';

class RedeemDto {
  @IsString() @MaxLength(40) @Matches(/^[A-Z0-9-]{6,40}$/i) code!: string;
}

class ApplyReferralDto {
  @IsString() @MaxLength(20) @Matches(/^[A-Z0-9-]{4,20}$/i) code!: string;
}

class IssueGiftCardsDto {
  @IsInt() @Min(1) @Max(500) count!: number;
  @IsInt() @Min(10_000) @Max(5_000_000) amountPaise!: number;
  @IsOptional() @IsInt() @Min(1) @Max(1825) expiresInDays?: number;
  @IsOptional() @IsUUID() purchasedBy?: string;
}

class AdjustDto {
  @IsUUID() userId!: string;
  @IsInt() @Min(1) amountPaise!: number;
  @IsIn(['CREDIT', 'DEBIT']) direction!: 'CREDIT' | 'DEBIT';
  @IsString() @MaxLength(300) reason!: string;
}

@ApiTags('wallet')
@ApiBearerAuth()
@Controller()
export class WalletController {
  constructor(
    private readonly wallet: WalletService,
    private readonly ledger: LedgerService,
  ) {}

  @Get('me/wallet')
  summary(@CurrentUser() user: AuthUser) {
    return this.wallet.summary(user.sub);
  }

  /** Brute-force guard: a handful of wrong codes per hour. */
  @Post('me/wallet/gift-cards/redeem')
  @HttpCode(200)
  @Idempotent({ required: false })
  @RateLimit({ name: 'giftcard-redeem', limit: 10, windowSeconds: 3600, by: ['user'], failClosed: true }, { name: 'giftcard-redeem-ip', limit: 30, windowSeconds: 3600, by: ['ip'], failClosed: true })
  redeem(@CurrentUser() user: AuthUser, @Body() dto: RedeemDto) {
    return this.wallet.redeemGiftCard(user.sub, dto.code);
  }

  @Get('me/referral')
  referral(@CurrentUser() user: AuthUser) {
    return this.wallet.myReferral(user.sub);
  }

  @Post('me/referral/apply')
  @HttpCode(200)
  @RateLimit({ name: 'referral-apply', limit: 10, windowSeconds: 3600, by: ['user'] })
  apply(@CurrentUser() user: AuthUser, @Body() dto: ApplyReferralDto) {
    return this.wallet.applyReferral(user.sub, dto.code);
  }

  // -- finance -----------------------------------------------------------------

  @Roles('ADMIN', 'FINANCE')
  @Post('admin/wallet/gift-cards')
  issue(@CurrentUser() user: AuthUser, @Body() dto: IssueGiftCardsDto) {
    return this.wallet.issueGiftCards(user, dto);
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('admin/wallet/adjust')
  @Idempotent()
  adjust(@CurrentUser() user: AuthUser, @Body() dto: AdjustDto, @Headers('idempotency-key') key: string) {
    return this.wallet.adjust(user, { ...dto, idempotencyKey: key });
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('admin/wallet/integrity')
  integrity() {
    return this.ledger.verifyIntegrity();
  }
}
