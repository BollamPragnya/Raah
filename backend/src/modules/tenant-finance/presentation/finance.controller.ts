import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested, IsBoolean, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { AllowPendingTenant, CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { PLAN_TEMPLATES, SUPPORT_LEVELS, TIER_TEMPLATES, TIERS } from '../domain/finance';
import { SERVICES } from '../../site-access';
import { EarningsService } from '../application/earnings.service';
import { LedgerService } from '../application/ledger.service';
import { PayoutsService } from '../application/payouts.service';
import { SalesService } from '../application/sales.service';
import { SubscriptionsService } from '../application/subscriptions.service';
import { TermsService } from '../application/terms.service';

const PRODUCT_TYPES = ['PACKAGE', 'EXPERIENCE'];
const INTERVALS = ['MONTHLY', 'QUARTERLY', 'ANNUAL'];

class PlanFeaturesDto {
  @IsOptional() @IsBoolean() branding?: boolean;
  @IsOptional() @IsBoolean() customerManagement?: boolean;
  @IsOptional() @IsBoolean() crm?: boolean;
  @IsOptional() @IsBoolean() reports?: boolean;
  @IsOptional() @IsBoolean() apiAccess?: boolean;
  @IsOptional() @IsIn(SUPPORT_LEVELS as unknown as string[]) support?: 'STANDARD' | 'PRIORITY' | 'DEDICATED';
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) additional?: string[];
}
class PlanDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{2,30}$/) code!: string;
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsInt() @Min(0) monthlyPaise!: number;
  @IsInt() @Min(0) quarterlyPaise!: number;
  @IsInt() @Min(0) annualPaise!: number;
  @IsOptional() @IsInt() @Min(0) maxBranches?: number;
  @IsOptional() @IsInt() @Min(0) maxEmployees?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) @ArrayMaxSize(30) services?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(0) setupFeePaise?: number;
  @IsOptional() @IsIn(TIERS as unknown as string[]) tier?: string;
  @IsOptional() @IsInt() @Min(0) @Max(90) gracePeriodDays?: number;
  @IsOptional() @IsInt() @Min(0) maxDomains?: number;
  @IsOptional() @ValidateNested() @Type(() => PlanFeaturesDto) features?: PlanFeaturesDto;
}
class PlanPatchDto {
  @IsOptional() @IsInt() @Min(0) setupFeePaise?: number;
  @IsOptional() @IsIn(TIERS as unknown as string[]) tier?: string;
  @IsOptional() @IsInt() @Min(0) @Max(90) gracePeriodDays?: number;
  @IsOptional() @IsInt() @Min(0) maxDomains?: number;
  @IsOptional() @ValidateNested() @Type(() => PlanFeaturesDto) features?: PlanFeaturesDto;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() @Min(0) monthlyPaise?: number;
  @IsOptional() @IsInt() @Min(0) quarterlyPaise?: number;
  @IsOptional() @IsInt() @Min(0) annualPaise?: number;
  @IsOptional() @IsInt() @Min(0) maxBranches?: number;
  @IsOptional() @IsInt() @Min(0) maxEmployees?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) @ArrayMaxSize(30) services?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}
class AssignDto {
  @IsString() planCode!: string;
  @IsIn(INTERVALS) interval!: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
  @IsOptional() @IsInt() @Min(0) @Max(90) trialDays?: number;
  @IsOptional() @IsBoolean() waived?: boolean;
  @IsOptional() @IsBoolean() waiveSetupFee?: boolean;
}
class ChangePlanDto {
  @IsString() planCode!: string;
  @IsOptional() @IsIn(INTERVALS) interval?: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
}
class CancelDto {
  @IsOptional() @IsBoolean() atPeriodEnd?: boolean;
}
class TermsDto {
  @IsOptional() @IsInt() @Min(0) commissionBps?: number;
  @IsOptional() @IsObject() serviceCommissionBps?: Record<string, number>;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) markupShareBps?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) maxMarkupBps?: number;
  @IsOptional() @IsInt() @Min(0) @Max(90) payoutDelayDays?: number;
}
class PayInvoiceDto {
  @IsIn(['BANK_TRANSFER', 'OTHER', 'WALLET']) method!: 'BANK_TRANSFER' | 'OTHER' | 'WALLET';
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
}
class BankRefDto {
  @IsString() @MinLength(3) @MaxLength(100) bankRef!: string;
}
class NoteDto {
  @IsString() @MinLength(3) @MaxLength(300) note!: string;
}
class PolicyDto {
  @IsOptional() @IsInt() @Min(0) minPaise?: number;
  @IsOptional() @IsInt() @Min(0) maxPaise?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(20) maxOpenRequests?: number;
  @IsOptional() @IsBoolean() requireVerifiedBank?: boolean;
  @IsOptional() @IsBoolean() dualControl?: boolean;
}
class BankDto {
  @IsString() @MaxLength(100) holderName!: string;
  @IsString() @MaxLength(100) bankName!: string;
  @IsString() @MaxLength(11) ifsc!: string;
  @IsString() @MaxLength(30) accountNumber!: string;
}
class PayoutDto {
  @IsInt() @Min(1) amountPaise!: number;
}
class RuleDto {
  @IsIn(['ALL', ...PRODUCT_TYPES]) service!: string;
  @IsIn(['PERCENT', 'FLAT']) kind!: 'PERCENT' | 'FLAT';
  @IsOptional() @IsInt() @Min(0) valueBps?: number;
  @IsOptional() @IsInt() @Min(0) flatPaise?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}
class SaleDto {
  @IsString() customerId!: string;
  @IsIn(PRODUCT_TYPES) productType!: 'PACKAGE' | 'EXPERIENCE';
  @IsString() productId!: string;
  @IsDateString() travelFrom!: string;
  @IsOptional() @IsDateString() travelTo?: string;
  @IsInt() @Min(1) @Max(50) adults!: number;
  @IsOptional() @IsInt() @Min(0) @Max(50) children?: number;
  @IsOptional() @IsInt() @Min(0) sellingPricePaise?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) advancePercent?: number;
  @IsOptional() @IsString() @MaxLength(10) pan?: string;
  @IsOptional() @IsString() leadId?: string;
  @IsOptional() @IsBoolean() sendAdvanceLink?: boolean;
}
class LinkDto {
  @IsIn(['ADVANCE', 'BALANCE']) kind!: 'ADVANCE' | 'BALANCE';
}

const page = (p?: string) => (p ? Number(p) : undefined);

// -- AnytymFly finance team ------------------------------------------------------------------------------------

@ApiTags('tenant-finance-admin')
@ApiBearerAuth()
@Controller('admin')
export class FinanceAdminController {
  constructor(
    private readonly subs: SubscriptionsService,
    private readonly terms: TermsService,
    private readonly ledger: LedgerService,
    private readonly payouts: PayoutsService,
  ) {}

  @Roles('ADMIN', 'FINANCE')
  @Get('subscription-plans')
  plans() {
    return this.subs.listPlans();
  }

  /** The travel services a plan can bundle (the ones in Services & access) and ready-made starting points. */
  @Roles('ADMIN', 'FINANCE')
  @Get('subscription-plan-templates')
  templates() {
    return { services: SERVICES.map((s) => ({ key: s.key, label: s.label })), templates: PLAN_TEMPLATES, tiers: TIER_TEMPLATES, supportLevels: SUPPORT_LEVELS };
  }

  @Roles('ADMIN')
  @Post('subscription-plans')
  createPlan(@CurrentUser() u: AuthUser, @Body() dto: PlanDto) {
    return this.subs.createPlan(u.sub, dto);
  }

  @Roles('ADMIN')
  @Put('subscription-plans/:id')
  updatePlan(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PlanPatchDto) {
    return this.subs.updatePlan(u.sub, id, dto);
  }

  @Roles('ADMIN')
  @Delete('subscription-plans/:id')
  @HttpCode(204)
  async deletePlan(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.subs.deletePlan(u.sub, id);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('tenants/:id/subscription')
  subscription(@Param('id', ParseUUIDPipe) id: string) {
    return this.subs.get(id);
  }

  @Roles('ADMIN')
  @Post('tenants/:id/subscription')
  assign(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    return this.subs.assign(u.sub, id, dto);
  }

  @Roles('ADMIN')
  @Post('tenants/:id/subscription/change')
  @HttpCode(200)
  changePlan(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangePlanDto) {
    return this.subs.changePlan(u.sub, id, dto);
  }

  @Roles('ADMIN')
  @Post('tenants/:id/subscription/change/cancel')
  @HttpCode(200)
  cancelChange(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.subs.cancelPendingChange(u.sub, id);
  }

  @Roles('ADMIN')
  @Post('tenants/:id/subscription/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelDto) {
    return this.subs.cancel(u.sub, id, dto.atPeriodEnd ?? true);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('tenants/:id/terms')
  getTerms(@Param('id', ParseUUIDPipe) id: string) {
    return this.terms.get(id);
  }

  @Roles('ADMIN')
  @Put('tenants/:id/terms')
  setTerms(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TermsDto) {
    return this.terms.set(u.sub, id, dto);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('tenants/:id/wallet')
  async wallet(@Param('id', ParseUUIDPipe) id: string, @Query('page') p?: string) {
    return { wallet: await this.ledger.wallet(id), ledger: await this.ledger.ledger(id, { page: page(p) }) };
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('tenant-invoices')
  async invoices(@Query('tenantId') tenantId?: string, @Query('status') status?: string) {
    return { items: await this.subs.listInvoices({ tenantId, status }) };
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('tenant-invoices/:id/pay')
  @HttpCode(200)
  payInvoice(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PayInvoiceDto) {
    return this.subs.pay(u.sub, id, dto);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('tenant-payouts')
  async payoutList(@Query('status') status?: string, @Query('tenantId') tenantId?: string) {
    return { items: await this.payouts.list({ status, tenantId }) };
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('tenant-payouts/:id/approve')
  @HttpCode(200)
  payoutApprove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.approve(u.sub, id);
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('tenant-payouts/:id/process')
  @HttpCode(200)
  payoutProcess(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.startProcessing(u.sub, id);
  }

  /** The money reached the bank. (Also answers the old /pay route.) */
  @Roles('ADMIN', 'FINANCE')
  @Post(['tenant-payouts/:id/complete', 'tenant-payouts/:id/pay'])
  @HttpCode(200)
  payoutPaid(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BankRefDto) {
    return this.payouts.complete(u.sub, id, dto.bankRef);
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('tenant-payouts/:id/fail')
  @HttpCode(200)
  payoutFailed(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.payouts.fail(u.sub, id, dto.note);
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('tenant-payouts/:id/reject')
  @HttpCode(200)
  payoutRejected(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.payouts.reject(u.sub, id, dto.note);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('tenants/:id/bank-account')
  async bank(@Param('id', ParseUUIDPipe) id: string) {
    return { current: await this.payouts.bankAccount(id), history: await this.payouts.bankHistory(id) };
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('tenants/:id/bank-account/verify')
  @HttpCode(200)
  verifyBank(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.verifyBankAccount(u.sub, id);
  }

  /** The platform default and every per-business override. */
  @Roles('ADMIN', 'FINANCE')
  @Get('payout-policies')
  policies() {
    return this.payouts.policies();
  }

  @Roles('ADMIN')
  @Put('payout-policies')
  setDefaultPolicy(@CurrentUser() u: AuthUser, @Body() dto: PolicyDto) {
    return this.payouts.setPolicy(u.sub, null, dto);
  }

  @Roles('ADMIN')
  @Put('tenants/:id/payout-policy')
  setTenantPolicy(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PolicyDto) {
    return this.payouts.setPolicy(u.sub, id, dto);
  }

  /** Proves every wallet against its ledger. */
  @Roles('ADMIN', 'FINANCE')
  @Get('finance/reconciliation')
  reconcile(@Query('tenantId') tenantId?: string) {
    return this.ledger.reconcile(tenantId);
  }
}

// -- a business's own finance and sales ------------------------------------------------------------------------

@ApiTags('tenant-finance')
@ApiBearerAuth()
@Controller('tenant')
export class FinanceTenantController {
  constructor(
    private readonly subs: SubscriptionsService,
    private readonly terms: TermsService,
    private readonly ledger: LedgerService,
    private readonly earnings: EarningsService,
    private readonly payouts: PayoutsService,
    private readonly sales: SalesService,
  ) {}

  @TenantScoped('finance:read')
  @Get('wallet')
  async wallet(@CurrentTenant() t: TenantContext) {
    const sum = await this.payouts.summary(t.tenantId);
    // balancePaise/creditLimitPaise/availablePaise/payableNowPaise are the original fields; the rest is the wallet summary.
    return { ...(await this.ledger.wallet(t.tenantId)), payableNowPaise: sum.withdrawablePaise, ...sum };
  }

  @TenantScoped('finance:read')
  @Get('bank-account')
  bankAccount(@CurrentTenant() t: TenantContext) {
    return this.payouts.bankAccount(t.tenantId).then((current) => ({ current }));
  }

  /** Payout details are sensitive: only people who can change settings may set them, and every change is audited. */
  @TenantScoped('settings:write')
  @Put('bank-account')
  @RateLimit({ name: 'tenant-bank', limit: 10, windowSeconds: 3600, by: ['user'] })
  setBank(@CurrentTenant() t: TenantContext, @Body() dto: BankDto) {
    return this.payouts.setBankAccount(t, dto);
  }

  @TenantScoped('finance:read')
  @Get('payout-policy')
  policy(@CurrentTenant() t: TenantContext) {
    return this.payouts.policyFor(t.tenantId);
  }

  @TenantScoped('finance:write')
  @Post('payouts/:id/cancel')
  @HttpCode(200)
  cancelPayout(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.cancel(t, id);
  }

  @TenantScoped('finance:read')
  @Get('wallet/ledger')
  walletLedger(@CurrentTenant() t: TenantContext, @Query('page') p?: string) {
    return this.ledger.ledger(t.tenantId, { page: page(p) });
  }

  @TenantScoped('finance:read')
  @AllowPendingTenant()
  @Get('subscription')
  subscription(@CurrentTenant() t: TenantContext) {
    return this.subs.get(t.tenantId);
  }

  @TenantScoped('settings:write')
  @Post('subscription/change')
  @HttpCode(200)
  changePlan(@CurrentTenant() t: TenantContext, @Body() dto: ChangePlanDto) {
    return this.subs.changePlan(t.userId, t.tenantId, dto);
  }

  @TenantScoped('settings:write')
  @Post('subscription/change/cancel')
  @HttpCode(200)
  cancelChange(@CurrentTenant() t: TenantContext) {
    return this.subs.cancelPendingChange(t.userId, t.tenantId);
  }

  @TenantScoped('settings:write')
  @Post('subscription/cancel')
  @HttpCode(200)
  cancel(@CurrentTenant() t: TenantContext) {
    return this.subs.cancel(t.userId, t.tenantId, true);
  }

  @TenantScoped('finance:read')
  @AllowPendingTenant()
  @Get('invoices')
  async invoices(@CurrentTenant() t: TenantContext) {
    return { items: await this.subs.listInvoices({ tenantId: t.tenantId }) };
  }

  @TenantScoped('finance:write')
  @Post('invoices/:id/pay-from-wallet')
  @HttpCode(200)
  payFromWallet(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.subs.pay(t.userId, id, { method: 'WALLET' }, t.tenantId);
  }

  @TenantScoped('finance:read')
  @Get('terms')
  getTerms(@CurrentTenant() t: TenantContext) {
    return this.terms.get(t.tenantId);
  }

  @TenantScoped('finance:read')
  @Get('commissions')
  commissions(@CurrentTenant() t: TenantContext, @Query('status') status?: string, @Query('page') p?: string) {
    return this.earnings.list(t, { status, page: page(p) });
  }

  @TenantScoped('finance:read')
  @Get('commissions/export')
  @RateLimit({ name: 'tenant-commission-export', limit: 10, windowSeconds: 3600, by: ['user'] })
  async exportCommissions(@CurrentTenant() t: TenantContext, @Res() res: Response) {
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', 'attachment; filename="commissions.csv"');
    res.send(await this.earnings.exportCsv(t));
  }

  @TenantScoped('dashboard:read')
  @Get('commissions/summary')
  commissionSummary(@CurrentTenant() t: TenantContext) {
    return this.earnings.summary(t);
  }

  @TenantScoped('finance:write')
  @Post('payouts')
  @RateLimit({ name: 'tenant-payout-request', limit: 10, windowSeconds: 3600, by: ['user'] })
  requestPayout(@CurrentTenant() t: TenantContext, @Body() dto: PayoutDto) {
    return this.payouts.request(t, dto.amountPaise);
  }

  @TenantScoped('finance:read')
  @Get('payouts')
  async payoutList(@CurrentTenant() t: TenantContext) {
    return { items: await this.payouts.list({ tenantId: t.tenantId }) };
  }

  // -- default markup --------------------------------------------------------------------------------------

  @TenantScoped('booking:create')
  @Get('markup-rules')
  async rules(@CurrentTenant() t: TenantContext) {
    return { items: await this.terms.listRules(t.tenantId) };
  }

  @TenantScoped('settings:write')
  @Put('markup-rules')
  setRule(@CurrentTenant() t: TenantContext, @Body() dto: RuleDto) {
    return this.terms.setRule(t, dto);
  }

  @TenantScoped('settings:write')
  @Delete('markup-rules/:service')
  @HttpCode(204)
  async deleteRule(@CurrentTenant() t: TenantContext, @Param('service') service: string): Promise<void> {
    await this.terms.deleteRule(t, service);
  }

  // -- selling ---------------------------------------------------------------------------------------------

  @TenantScoped('booking:create')
  @Post('pricing/quote')
  @HttpCode(200)
  quote(@CurrentTenant() t: TenantContext, @Body() dto: SaleDto) {
    return this.sales.quote(t, dto);
  }

  @TenantScoped('booking:create')
  @Post('bookings')
  @RateLimit({ name: 'tenant-booking-create', limit: 60, windowSeconds: 600, by: ['user'] })
  sell(@CurrentTenant() t: TenantContext, @Body() dto: SaleDto) {
    return this.sales.create(t, dto);
  }

  @TenantScoped('booking:create')
  @Post('bookings/:ref/payment-link')
  @RateLimit({ name: 'tenant-payment-link', limit: 30, windowSeconds: 600, by: ['user'] })
  sendLink(@CurrentTenant() t: TenantContext, @Param('ref') ref: string, @Body() dto: LinkDto) {
    return this.sales.sendLink(t, ref, dto.kind);
  }
}
