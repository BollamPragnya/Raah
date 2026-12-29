import { Body, Controller, Get, Headers, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { AuditService } from '../../../common/audit/audit.service';
import { CurrentUser, OptionalAuth, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { FxService } from '../application/fx.service';
import { currencyForCountry, MINOR_DIGITS, normaliseCountry } from '../domain/currencies';
import { detectCurrency } from '../domain/detect';

export class SetCurrencyPreferenceDto {
  @IsOptional() @IsString() @Length(2, 2) country?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{3}$/) currency?: string;
}

export class CurrencySettingsDto {
  /** Added on top of the mid-market rate, in basis points (100 = 1%). */
  @IsOptional() @IsInt() @Min(0) @Max(2000) fxMarginBps?: number;
  /** Hours after which a stored rate is too old to charge with. */
  @IsOptional() @IsInt() @Min(1) @Max(720) staleHours?: number;
  /** Currencies customers may pay in besides INR. */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @Matches(/^[A-Za-z]{3}$/, { each: true }) enabledCurrencies?: string[];
}

/** Geo headers set by the CDN / hosting proxy, strongest first. */
const GEO_HEADERS = ['cf-ipcountry', 'cloudfront-viewer-country', 'x-vercel-ip-country', 'x-appengine-country', 'x-country-code'];

@ApiTags('currency')
@Controller()
export class CurrencyController {
  constructor(
    private readonly fx: FxService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // -- finance settings (K10) ---------------------------------------------------------------

  /** Margin, staleness and enabled currencies, with the age of each stored rate. Finance only. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/currency/settings')
  async getSettings() {
    return this.settingsView();
  }

  /** Changes apply to payments opened from now on; orders already open keep the rate they locked. Audited. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Put('admin/currency/settings')
  async putSettings(@CurrentUser() user: AuthUser, @Body() dto: CurrencySettingsDto) {
    const before = await this.fx.settings();
    const known = Object.keys(MINOR_DIGITS);
    const enabled = dto.enabledCurrencies ? [...new Set(dto.enabledCurrencies.map((c) => c.toUpperCase()).filter((c) => c !== 'INR'))] : before.enabledCurrencies.filter((c) => c !== 'INR');
    const unknown = enabled.filter((c) => !known.includes(c));
    if (unknown.length) throw new AppError('VALIDATION_FAILED', `We cannot charge in ${unknown.join(', ')}. Supported: ${known.filter((c) => c !== 'INR').join(', ')}`);
    const next = { fxMarginBps: dto.fxMarginBps ?? before.fxMarginBps, staleHours: dto.staleHours ?? before.staleHours, enabledCurrencies: enabled };
    await this.prisma.inTransaction(async (tx) => {
      await tx.currencySetting.upsert({ where: { id: 'default' }, create: { id: 'default', ...next, updatedBy: user.sub }, update: { ...next, updatedBy: user.sub } });
      await this.audit.record(
        { actorId: user.sub, action: 'currency.settings.update', entityType: 'currency_settings', entityId: 'default', before: { fxMarginBps: before.fxMarginBps, staleHours: before.staleHours, enabledCurrencies: before.enabledCurrencies }, after: next },
        tx,
      );
    });
    this.fx.forgetCache();
    // A newly enabled currency has no rate yet: fetch now rather than waiting for the six-hourly job (best effort).
    await this.fx.refresh().catch(() => undefined);
    return this.settingsView();
  }

  /** Pull fresh rates right now. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/currency/refresh')
  async refreshRates(@CurrentUser() user: AuthUser) {
    const updated = await this.fx.refresh();
    await this.audit.record({ actorId: user.sub, action: 'currency.rates.refresh', entityType: 'currency_settings', entityId: 'default', after: { updated } });
    return { updated, ...(await this.settingsView()) };
  }

  private async settingsView() {
    const s = await this.fx.settings();
    return {
      fxMarginBps: s.fxMarginBps,
      staleHours: s.staleHours,
      enabledCurrencies: s.enabledCurrencies.filter((c) => c !== 'INR'),
      source: s.source,
      updatedAt: s.updatedAt ?? null,
      updatedBy: s.updatedBy ?? null,
      supportedCurrencies: Object.keys(MINOR_DIGITS).filter((c) => c !== 'INR'),
      rates: await this.fx.rateStatus(),
      chargeable: await this.fx.available(),
    };
  }

  /**
   * The currency to show this visitor, for guests and signed-in users alike. Priority: their explicit pick, their
   * account, geo-IP, browser language, INR. The result is a hint for the UI; what is charged is decided when the
   * payment order is created.
   */
  @OptionalAuth()
  @Get('currency/detect')
  async detect(
    @CurrentUser() user: AuthUser | undefined,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Query('selected') selected?: string,
  ) {
    const account = user?.sub ? await this.prisma.user.findUnique({ where: { id: user.sub }, select: { country: true, preferredCurrency: true } }) : null;
    const available = await this.fx.available();
    const header = (n: string) => (typeof headers[n] === 'string' ? (headers[n] as string) : undefined);
    const ipCountry = GEO_HEADERS.map(header).find((v) => normaliseCountry(v));
    const result = detectCurrency({
      selected,
      accountCurrency: account?.preferredCurrency,
      accountCountry: account?.country,
      ipCountry,
      acceptLanguage: header('accept-language'),
      supported: available,
      base: 'INR',
    });
    return { ...result, supported: available, rates: await this.fx.displayRates() };
  }

  /** Saves the signed-in user's country and/or currency; the country picks the currency unless one is given. */
  @ApiBearerAuth()
  @Put('currency/preference')
  async setPreference(@CurrentUser() user: AuthUser, @Body() dto: SetCurrencyPreferenceDto) {
    const country = dto.country ? normaliseCountry(dto.country) : undefined;
    if (dto.country && !country) throw new AppError('VALIDATION_FAILED', 'Unknown country code');
    const currency = dto.currency?.toUpperCase() ?? currencyForCountry(country);
    if (currency && !(await this.fx.available()).includes(currency)) throw new AppError('VALIDATION_FAILED', `Payments in ${currency} are not available`);
    await this.prisma.user.update({ where: { id: user.sub }, data: { ...(country ? { country } : {}), ...(currency ? { preferredCurrency: currency } : {}) } });
    return { country, currency };
  }
}
