import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { CommissionRulesService } from '../application/commission-rules.service';
import { EarningsService } from '../application/earnings.service';
import { COMMISSION_BASES, COMMISSION_SERVICES, type CommissionBasis } from '../domain/commission';

class CommissionRuleDto {
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsIn(COMMISSION_SERVICES as unknown as string[]) service?: string;
  @IsIn(['PERCENT', 'FIXED']) kind!: 'PERCENT' | 'FIXED';
  @IsOptional() @IsInt() @Min(0) @Max(10_000) valueBps?: number;
  @IsOptional() @IsInt() @Min(0) fixedPaise?: number;
  @IsOptional() @IsIn(COMMISSION_BASES as unknown as string[]) basis?: CommissionBasis;
  @IsOptional() @IsInt() @Min(0) @Max(180) settlementDelayDays?: number;
  @IsOptional() @IsDateString() effectiveFrom?: string;
}

@ApiTags('commission-admin')
@ApiBearerAuth()
@Controller('admin')
export class CommissionAdminController {
  constructor(
    private readonly rules: CommissionRulesService,
    private readonly earnings: EarningsService,
  ) {}

  @Roles('ADMIN', 'FINANCE')
  @Get('commission-rules')
  async list(@Query('tenantId') tenantId?: string, @Query('all') all?: string) {
    return { items: await this.rules.list({ tenantId: tenantId && /^[0-9a-f-]{36}$/i.test(tenantId) ? tenantId : undefined, includeEnded: all === 'true' }) };
  }

  @Roles('ADMIN')
  @Post('commission-rules')
  create(@CurrentUser() u: AuthUser, @Body() dto: CommissionRuleDto) {
    return this.rules.create(u, dto);
  }

  @Roles('ADMIN')
  @Post('commission-rules/:id/deactivate')
  @HttpCode(204)
  async off(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.rules.deactivate(u, id);
  }

  /** Lifecycle steps and cancellation adjustments of one booking's commission. */
  @Roles('ADMIN', 'FINANCE')
  @Get('commissions/:bookingId/history')
  history(@Param('bookingId', ParseUUIDPipe) bookingId: string) {
    return this.earnings.history(bookingId);
  }
}

@ApiTags('commission')
@ApiBearerAuth()
@Controller('tenant/commissions')
export class CommissionTenantController {
  constructor(private readonly earnings: EarningsService) {}

  @TenantScoped('finance:read')
  @Get(':bookingId/history')
  history(@CurrentTenant() t: TenantContext, @Param('bookingId', ParseUUIDPipe) bookingId: string) {
    return this.earnings.historyFor(t, bookingId);
  }
}
