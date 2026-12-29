import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { AllowPendingTenant, CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { CommercialPaymentsService } from '../application/commercial-payments.service';
import { COMMERCIAL_PAYMENT_TYPES, type CommercialPaymentType } from '../domain/finance';

class OrderDto {
  @IsIn(COMMERCIAL_PAYMENT_TYPES as unknown as string[]) type!: CommercialPaymentType;
  @IsOptional() @IsUUID() targetId?: string;
}
class VerifyDto {
  @IsOptional() @IsString() @MaxLength(100) gatewayPaymentId?: string;
  @IsOptional() @IsString() @MaxLength(200) signature?: string;
}
class RefundDto {
  @IsOptional() @IsInt() @Min(100) amountPaise?: number;
  @IsString() @MaxLength(300) reason!: string;
}
class AdditionalFeeDto {
  @IsString() @MaxLength(160) description!: string;
  @IsInt() @Min(100) amountPaise!: number;
}

const page = (p?: string) => (p ? Number(p) : undefined);

@ApiTags('commercial-payments')
@ApiBearerAuth()
@Controller('tenant/commercial-payments')
export class CommercialPaymentsTenantController {
  constructor(private readonly payments: CommercialPaymentsService) {}

  /** Opens an online payment for a fee the business owes. The amount is worked out on the server. */
  @TenantScoped('finance:write')
  @AllowPendingTenant()
  @Post('orders')
  @RateLimit({ name: 'commercial-order', limit: 30, windowSeconds: 600, by: ['user'] })
  order(@CurrentTenant() t: TenantContext, @Body() dto: OrderDto, @Headers('idempotency-key') key?: string) {
    return this.payments.createOrder({ userId: t.userId, tenantId: t.tenantId }, dto, key);
  }

  /** Called when the browser returns from the gateway. The server asks the gateway; this call alone settles nothing. */
  @TenantScoped('finance:write')
  @AllowPendingTenant()
  @Post(':id/verify')
  @HttpCode(200)
  @RateLimit({ name: 'commercial-verify', limit: 60, windowSeconds: 600, by: ['user'] })
  verify(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyDto) {
    return this.payments.verify(t.tenantId, id, dto);
  }

  @TenantScoped('finance:read')
  @Get()
  list(@CurrentTenant() t: TenantContext, @Query('page') p?: string) {
    return this.payments.list({ tenantId: t.tenantId, page: page(p) });
  }
}

@ApiTags('commercial-payments-admin')
@ApiBearerAuth()
@Controller('admin')
export class CommercialPaymentsAdminController {
  constructor(private readonly payments: CommercialPaymentsService) {}

  @Roles('ADMIN', 'FINANCE')
  @Get('commercial-payments')
  list(@Query('tenantId') tenantId?: string, @Query('type') type?: string, @Query('status') status?: string, @Query('page') p?: string) {
    return this.payments.list({ tenantId: tenantId && /^[0-9a-f-]{36}$/i.test(tenantId) ? tenantId : undefined, type, status, page: page(p) });
  }

  /** Stuck payments, amount mismatches, duplicates and unconfirmed refunds. */
  @Roles('ADMIN', 'FINANCE')
  @Get('commercial-payments/reconciliation')
  reconcile() {
    return this.payments.reconcile();
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('commercial-payments/:id/refund')
  @HttpCode(200)
  @RateLimit({ name: 'commercial-refund', limit: 30, windowSeconds: 600, by: ['user'] })
  refund(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RefundDto) {
    return this.payments.refund(u, id, dto.amountPaise, dto.reason);
  }

  @Roles('ADMIN')
  @Post('tenants/:id/additional-fees')
  additional(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdditionalFeeDto) {
    return this.payments.createAdditionalFee(u, id, dto);
  }
}
