import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { convertPaise, LockedCharge, withMargin } from '../domain/fx';

export const BASE_CURRENCY = 'INR';
const CACHE_MS = 5 * 60_000;
const SETTINGS_MS = 30_000;

export interface CurrencySettings {
  fxMarginBps: number;
  /** A rate older than this many hours is not trusted for charging real money. */
  staleHours: number;
  /** Currencies customers may pay in besides INR. */
  enabledCurrencies: string[];
}

/** Foreign-currency rates against INR. INR is the base: bookings, invoices and refunds all stay in INR. */
@Injectable()
export class FxService implements OnModuleInit {
  private readonly logger = new Logger(FxService.name);
  private cache = new Map<string, { perInr: number; fetchedAt: number }>();
  private loadedAt = 0;
  private settingsCache?: { at: number; value: CurrencySettings };

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduled: ScheduledJobs,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('currency.refresh-fx', '0 */6 * * *', () => this.refresh());
    // Do not make boot wait on (or fail because of) a third-party API.
    void this.ensureRates();
  }

  /** The finance team's settings, or the environment defaults until they save any. */
  async settings(): Promise<CurrencySettings & { source: 'database' | 'environment'; updatedAt?: Date; updatedBy?: string | null }> {
    if (!this.settingsCache || Date.now() - this.settingsCache.at > SETTINGS_MS) {
      const row = await this.prisma.currencySetting.findUnique({ where: { id: 'default' } });
      this.settingsCache = {
        at: Date.now(),
        value: row
          ? { fxMarginBps: row.fxMarginBps, staleHours: row.staleHours, enabledCurrencies: row.enabledCurrencies, source: 'database', updatedAt: row.updatedAt, updatedBy: row.updatedBy }
          : { fxMarginBps: this.cfg.FX_MARGIN_BPS, staleHours: 72, enabledCurrencies: this.cfg.SUPPORTED_CURRENCIES.split(',').map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{3}$/.test(c)), source: 'environment' },
      } as never;
    }
    return this.settingsCache.value as never;
  }

  /** Drop the cached settings and rates so the next charge sees a change straight away. */
  forgetCache(): void {
    this.settingsCache = undefined;
    this.loadedAt = 0;
  }

  /** Currencies enabled, base first. */
  async supported(): Promise<string[]> {
    const { enabledCurrencies } = await this.settings();
    return [BASE_CURRENCY, ...enabledCurrencies.filter((c) => c !== BASE_CURRENCY)];
  }

  /** What is stored per enabled currency, and how old it is (for the finance screen). */
  async rateStatus(): Promise<Array<{ currency: string; perInr: number; fetchedAt: Date; ageHours: number; stale: boolean }>> {
    const { staleHours } = await this.settings();
    const rows = await this.prisma.fxRate.findMany({ orderBy: { currency: 'asc' } });
    return rows.map((r) => {
      const ageHours = (Date.now() - r.fetchedAt.getTime()) / 3_600_000;
      return { currency: r.currency, perInr: r.perInr, fetchedAt: r.fetchedAt, ageHours: Math.round(ageHours * 10) / 10, stale: ageHours >= staleHours };
    });
  }

  /** Foreign units per INR including our margin, for display. Currencies with no fresh rate are left out (not offered). */
  async displayRates(): Promise<Record<string, number>> {
    await this.load();
    const { fxMarginBps, staleHours } = await this.settings();
    const out: Record<string, number> = {};
    for (const c of await this.supported()) {
      if (c === BASE_CURRENCY) continue;
      const r = this.cache.get(c);
      if (r && Date.now() - r.fetchedAt < staleHours * 3_600_000) out[c] = withMargin(r.perInr, fxMarginBps);
    }
    return out;
  }

  /** Currencies that can actually be charged right now. */
  async available(): Promise<string[]> {
    return [BASE_CURRENCY, ...Object.keys(await this.displayRates())];
  }

  /** Converts an INR amount and locks the rate. Returns undefined for the base currency (no conversion). */
  async lock(paise: number, currency: string): Promise<LockedCharge | undefined> {
    if (currency === BASE_CURRENCY) return undefined;
    const rate = (await this.displayRates())[currency];
    if (!rate) throw new AppError('VALIDATION_FAILED', `Payments in ${currency} are not available right now`);
    return { currency, rate, basePaise: paise, amountMinor: convertPaise(paise, rate, currency) };
  }

  /** Pulls the latest rates for the enabled currencies. Keeps the old rates if the provider is down. */
  async refresh(): Promise<number> {
    const wanted = (await this.supported()).filter((c) => c !== BASE_CURRENCY);
    if (wanted.length === 0) return 0;
    const res = await fetch(this.cfg.FX_RATES_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`FX provider answered ${res.status}`);
    const body = (await res.json()) as { rates?: Record<string, number> };
    const now = new Date();
    let n = 0;
    for (const currency of wanted) {
      const perInr = body.rates?.[currency];
      if (!perInr || !Number.isFinite(perInr) || perInr <= 0) continue;
      await this.prisma.fxRate.upsert({
        where: { currency },
        create: { currency, perInr, source: this.cfg.FX_RATES_URL, fetchedAt: now },
        update: { perInr, source: this.cfg.FX_RATES_URL, fetchedAt: now },
      });
      n++;
    }
    this.loadedAt = 0;
    this.logger.log(`FX rates refreshed for ${n}/${wanted.length} currencies`);
    return n;
  }

  private async ensureRates(): Promise<void> {
    try {
      await this.load();
      const missing = (await this.supported()).some((c) => c !== BASE_CURRENCY && !this.cache.has(c));
      if (missing) await this.refresh();
    } catch (err) {
      this.logger.warn(`FX rates unavailable: ${(err as Error).message}`);
    }
  }

  private async load(): Promise<void> {
    if (Date.now() - this.loadedAt < CACHE_MS) return;
    const rows = await this.prisma.fxRate.findMany();
    this.cache = new Map(rows.map((r) => [r.currency, { perInr: r.perInr, fetchedAt: r.fetchedAt.getTime() }]));
    this.loadedAt = Date.now();
  }
}
