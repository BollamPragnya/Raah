import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { FeaturesService } from '../application/features.service';
import { FinancialReportsService } from '../application/financial-reports.service';
import { PartnerPricingService } from '../application/partner-pricing.service';
import { QuotationsService } from '../application/quotations.service';

const PRODUCT_TYPES = ['PACKAGE', 'EXPERIENCE'];

class QuotationDto {
  @IsIn(PRODUCT_TYPES) productType!: 'PACKAGE' | 'EXPERIENCE';
  @IsUUID() productId!: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsDateString() travelFrom!: string;
  @IsOptional() @IsDateString() travelTo?: string;
  @IsInt() @Min(1) @Max(50) adults!: number;
  @IsOptional() @IsInt() @Min(0) @Max(50) children?: number;
  @IsOptional() @IsInt() @Min(0) partnerMarkupPaise?: number;
  @IsOptional() @IsInt() @Min(0) discountPaise?: number;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}
class QuotationPatchDto {
  @IsOptional() @IsDateString() travelFrom?: string;
  @IsOptional() @IsDateString() travelTo?: string;
  @IsOptional() @IsInt() @Min(1) @Max(50) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(50) children?: number;
  @IsOptional() @IsInt() @Min(0) partnerMarkupPaise?: number;
  @IsOptional() @IsInt() @Min(0) discountPaise?: number;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}
class SendDto {
  @IsOptional() @IsInt() @Min(1) @Max(60) validDays?: number;
}
class ConvertDto {
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) advancePercent?: number;
  @IsOptional() @IsString() @MaxLength(10) pan?: string;
  @IsOptional() @IsBoolean() sendAdvanceLink?: boolean;
}

class MarkupRuleDto {
  @IsOptional() @IsUUID() tenantId?: string;
  @IsIn(['DEFAULT', 'CATEGORY', 'PRODUCT']) scope!: 'DEFAULT' | 'CATEGORY' | 'PRODUCT';
  @IsOptional() @IsIn(PRODUCT_TYPES) category?: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsIn(['PERCENT', 'FIXED']) kind!: 'PERCENT' | 'FIXED';
  @IsOptional() @IsInt() @Min(0) @Max(10_000) valueBps?: number;
  @IsOptional() @IsInt() @Min(0) fixedPaise?: number;
  @IsOptional() @IsInt() @Min(0) minPaise?: number;
  @IsOptional() @IsInt() @Min(0) maxPaise?: number;
  @IsOptional() @IsDateString() effectiveFrom?: string;
}
class LimitDto {
  @IsOptional() @IsUUID() tenantId?: string;
  @IsIn(['DEFAULT', 'CATEGORY', 'PRODUCT']) scope!: 'DEFAULT' | 'CATEGORY' | 'PRODUCT';
  @IsOptional() @IsIn(PRODUCT_TYPES) category?: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @IsInt() @Min(0) minPaise?: number;
  @IsOptional() @IsInt() @Min(0) maxPaise?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) minBps?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) maxBps?: number;
}
class FeatureDto {
  @IsString() @MaxLength(30) feature!: string;
  /** null = back to the model's default */
  @IsOptional() @IsBoolean() enabled?: boolean | null;
}

const num = (v?: string) => (v ? Number(v) : undefined);

// -- the lead-based partner --------------------------------------------------------------------------------------

@ApiTags('partner-quotations')
@ApiBearerAuth()
@Controller('tenant/quotations')
export class PartnerQuotationController {
  constructor(private readonly quotes: QuotationsService) {}

  /** Live calculator: the price build-up and the markup range allowed for this trip. Saves nothing. */
  @TenantScoped('quotation:write')
  @Post('preview')
  @HttpCode(200)
  @RateLimit({ name: 'partner-quote-preview', limit: 300, windowSeconds: 600, by: ['user'] })
  preview(@CurrentTenant() t: TenantContext, @Body() dto: QuotationDto) {
    return this.quotes.preview(t, dto);
  }

  @TenantScoped('quotation:write')
  @Post()
  @RateLimit({ name: 'partner-quote-create', limit: 120, windowSeconds: 600, by: ['user'] })
  create(@CurrentTenant() t: TenantContext, @Body() dto: QuotationDto) {
    return this.quotes.create(t, dto);
  }

  @TenantScoped('quotation:read')
  @Get()
  list(@CurrentTenant() t: TenantContext, @Query('status') status?: string, @Query('search') search?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.quotes.list(t, { status, search, page: num(page), pageSize: num(pageSize) });
  }

  @TenantScoped('quotation:read')
  @Get(':id')
  get(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.quotes.get(t, id);
  }

  @TenantScoped('quotation:write')
  @Put(':id')
  update(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: QuotationPatchDto) {
    return this.quotes.update(t, id, dto);
  }

  @TenantScoped('quotation:write')
  @Post(':id/send')
  @HttpCode(200)
  send(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SendDto) {
    return this.quotes.send(t, id, dto.validDays);
  }

  @TenantScoped('quotation:write')
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.quotes.cancel(t, id);
  }

  @TenantScoped('quotation:write', 'booking:create')
  @Post(':id/convert')
  @RateLimit({ name: 'partner-quote-convert', limit: 60, windowSeconds: 600, by: ['user'] })
  convert(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConvertDto) {
    return this.quotes.convert(t, id, dto);
  }
}

// -- AnytymFly staff -------------------------------------------------------------------------------------------

@ApiTags('partner-pricing-admin')
@ApiBearerAuth()
@Controller('admin')
export class PartnerPricingAdminController {
  constructor(
    private readonly pricing: PartnerPricingService,
    private readonly features: FeaturesService,
    private readonly reports: FinancialReportsService,
  ) {}

  /** AnytymFly's markup rules for partners, and the limits on what partners may add. Neither affects retail prices. */
  @Roles('ADMIN', 'FINANCE')
  @Get('partner-pricing')
  config() {
    return this.pricing.listConfig();
  }

  @Roles('ADMIN')
  @Post('partner-pricing/markup-rules')
  createMarkup(@CurrentUser() u: AuthUser, @Body() dto: MarkupRuleDto) {
    return this.pricing.createMarkupRule(u, dto);
  }

  @Roles('ADMIN')
  @Post('partner-pricing/limits')
  createLimit(@CurrentUser() u: AuthUser, @Body() dto: LimitDto) {
    return this.pricing.createLimit(u, dto);
  }

  @Roles('ADMIN')
  @Post('partner-pricing/markup-rules/:id/deactivate')
  @HttpCode(204)
  async offMarkup(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.pricing.deactivate(u, 'markup', id);
  }

  @Roles('ADMIN')
  @Post('partner-pricing/limits/:id/deactivate')
  @HttpCode(204)
  async offLimit(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.pricing.deactivate(u, 'limit', id);
  }

  @Roles('ADMIN', 'FINANCE', 'OPS_MANAGER')
  @Get('tenants/:id/features')
  tenantFeatures(@Param('id', ParseUUIDPipe) id: string) {
    return this.features.forTenant(id);
  }

  @Roles('ADMIN')
  @Put('tenants/:id/features')
  setFeature(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FeatureDto) {
    return this.features.set(u, id, dto.feature, dto.enabled ?? null);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('financial-reports/summary')
  summary(@Query('from') from?: string, @Query('to') to?: string, @Query('tenantId') tenantId?: string, @Query('model') model?: string, @Query('bookingStatus') bookingStatus?: string, @Query('paymentStatus') paymentStatus?: string) {
    return this.reports.summary({ from, to, tenantId: tenantId && /^[0-9a-f-]{36}$/i.test(tenantId) ? tenantId : undefined, model, bookingStatus, paymentStatus });
  }
}
