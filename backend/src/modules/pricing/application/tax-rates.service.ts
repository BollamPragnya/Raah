import { Inject, Injectable } from '@nestjs/common';
import { Prisma, TaxRate } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { PricingRulesService } from './pricing-rules.service';

/** Product types a rate can be set for. Hotel room slabs are tariff-based and are not edited here. */
export const TAXABLE_PRODUCT_TYPES = ['PACKAGE', 'CUSTOM_PACKAGE', 'EXPERIENCE', 'CRUISE', 'ROOM_TYPE', 'HOTEL', 'FLIGHT'] as const;

/** The GSTIN shipped as a stand-in until the company registers: never valid for real invoices. */
export const PLACEHOLDER_GSTIN = '29AAAAA0000A1Z5';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export interface TaxRateInput {
  /** Service accounting code printed on invoices for `productType`. */
  sac?: string;
  /** Product the GST rate (and SAC) is for. Leave empty for "everything else". */
  productType?: string;
  /** GST rate as a percentage, up to 2 decimals (18 or 5.5). */
  ratePct?: number;
  description?: string;
  /** Tax collected at source on overseas packages. */
  tcs?: { lowPct: number; highPct?: number; thresholdPaise?: number; productType?: string };
  /** The supplier's GSTIN printed on invoices. */
  gstin?: string;
  /** When it starts. Never in the past: a rate cannot rewrite what has already been priced. */
  effectiveFrom?: string;
}

export interface TcsPolicyNow {
  thresholdPaise: number;
  highBps: number;
}

const pctToBps = (pct: number, what: string): number => {
  if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) throw new AppError('VALIDATION_FAILED', `${what} must be between 0 and 100`);
  const bps = Math.round(pct * 100);
  if (Math.abs(bps / 100 - pct) > 1e-9) throw new AppError('VALIDATION_FAILED', `${what} can have at most 2 decimals`);
  return bps;
};

const inEffect = (r: { effectiveFrom: Date; effectiveTo: Date | null }, at: Date): boolean => r.effectiveFrom <= at && (!r.effectiveTo || r.effectiveTo > at);

/**
 * Tax rates finance can change without a deploy: GST per product (with the SAC printed on the invoice), the TCS policy on
 * overseas packages, and the supplier GSTIN. Every change is a new dated row that closes the one it replaces, so old
 * quotes and invoices keep the rules they were made under. GST and TCS rows also write the matching pricing rule, which
 * is what the price engine reads.
 */
@Injectable()
export class TaxRatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rules: PricingRulesService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // -- reading -------------------------------------------------------------------------------

  list(): Promise<TaxRate[]> {
    return this.prisma.taxRate.findMany({ orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }], take: 500 });
  }

  /** SAC to print per product type, from the rates in force at `at`. */
  async sacMap(at = new Date()): Promise<Record<string, string>> {
    const rows = await this.prisma.taxRate.findMany({ where: { kind: 'GST', sac: { not: null }, productType: { not: null }, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }] } });
    return Object.fromEntries(rows.map((r) => [r.productType!, r.sac!]));
  }

  /** The supplier GSTIN in force at `at` (the date the invoice was issued), falling back to the environment setting. */
  async supplierGstin(at = new Date()): Promise<string> {
    const row = await this.prisma.taxRate.findFirst({ where: { kind: 'GSTIN', effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }] }, orderBy: { effectiveFrom: 'desc' } });
    return row?.gstin ?? this.cfg.SUPPLIER_GSTIN;
  }

  /** The TCS threshold and the rate above it, from the policy in force now. */
  async tcsPolicy(at = new Date()): Promise<TcsPolicyNow> {
    const row = await this.prisma.taxRate.findFirst({ where: { kind: 'TCS', effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }] }, orderBy: { effectiveFrom: 'desc' } });
    return { thresholdPaise: row?.tcsThresholdPaise ?? this.cfg.TCS_THRESHOLD_PAISE, highBps: row?.tcsHighBps ?? this.cfg.TCS_HIGH_BPS };
  }

  /** GST rate for a product (finance's rule for it, else the default rule, else GST_PACKAGE_BPS). */
  async gstRateBps(productType: string, at = new Date()): Promise<number> {
    const type = productType === 'CUSTOM_PACKAGE' || productType === 'EVENT' ? 'PACKAGE' : productType;
    const rules = await this.prisma.taxRule.findMany({ where: { code: 'GST', effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }], AND: [{ OR: [{ productType: type }, { productType: null }] }] }, orderBy: { effectiveFrom: 'desc' } });
    return (rules.find((r) => r.productType === type) ?? rules.find((r) => r.productType === null))?.rateBps ?? this.cfg.GST_PACKAGE_BPS;
  }

  /** The full TCS rule on overseas packages: rate below the FY threshold, rate above it, and the threshold. */
  async tcsRates(at = new Date()): Promise<{ lowBps: number; highBps: number; thresholdPaise: number }> {
    const row = await this.prisma.taxRate.findFirst({ where: { kind: 'TCS', effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }] }, orderBy: { effectiveFrom: 'desc' } });
    return { lowBps: row?.rateBps ?? this.cfg.TCS_LOW_BPS, highBps: row?.tcsHighBps ?? this.cfg.TCS_HIGH_BPS, thresholdPaise: row?.tcsThresholdPaise ?? this.cfg.TCS_THRESHOLD_PAISE };
  }

  /** What is still a stand-in value, so finance can see what is left to confirm with the tax adviser. */
  async placeholders(): Promise<Array<{ field: string; value: string; note: string }>> {
    const now = new Date();
    const rows = await this.prisma.taxRate.findMany({ where: { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } });
    const out: Array<{ field: string; value: string; note: string }> = [];
    const gstin = await this.supplierGstin(now);
    if (gstin === PLACEHOLDER_GSTIN) out.push({ field: 'Supplier GSTIN', value: gstin, note: 'Stand-in number. Enter the registered GSTIN before issuing real invoices.' });
    if (!rows.some((r) => r.kind === 'TCS')) out.push({ field: 'TCS', value: `${this.cfg.TCS_HIGH_BPS / 100}% above ${(this.cfg.TCS_THRESHOLD_PAISE / 100).toLocaleString('en-IN')} a year`, note: 'Environment defaults, not confirmed. Set the TCS rates the adviser gives you.' });
    for (const type of ['PACKAGE', 'CRUISE', 'EXPERIENCE', 'ROOM_TYPE', 'FLIGHT']) {
      if (!rows.some((r) => r.kind === 'GST' && r.productType === type && r.sac)) out.push({ field: `GST and SAC for ${type}`, value: 'built-in default', note: 'Built-in rate and SAC, not confirmed. Enter the confirmed values.' });
    }
    return out;
  }

  // -- writing -----------------------------------------------------------------------------------

  async create(actor: AuthUser, input: TaxRateInput): Promise<TaxRate[]> {
    const hasGst = input.ratePct !== undefined || input.sac !== undefined;
    if (!hasGst && !input.tcs && !input.gstin) throw new AppError('VALIDATION_FAILED', 'Give a GST rate (with its SAC), a TCS policy, or a GSTIN');
    const effectiveFrom = input.effectiveFrom ? new Date(input.effectiveFrom) : new Date();
    if (Number.isNaN(effectiveFrom.getTime())) throw new AppError('VALIDATION_FAILED', 'Invalid effectiveFrom');
    if (effectiveFrom.getTime() < Date.now() - 60_000) throw new AppError('VALIDATION_FAILED', 'effectiveFrom cannot be in the past');

    // Validate everything before writing anything.
    let gst: { productType: string | null; sac: string | null; rateBps: number } | undefined;
    if (hasGst) {
      if (input.ratePct === undefined) throw new AppError('VALIDATION_FAILED', 'A SAC needs a GST rate (ratePct)');
      const productType = input.productType?.toUpperCase();
      if (productType && !(TAXABLE_PRODUCT_TYPES as readonly string[]).includes(productType)) throw new AppError('VALIDATION_FAILED', `Unknown product type ${productType}`);
      if (input.sac !== undefined) {
        if (!/^\d{4,8}$/.test(input.sac)) throw new AppError('VALIDATION_FAILED', 'A SAC is 4 to 8 digits');
        if (!productType) throw new AppError('VALIDATION_FAILED', 'A SAC is set for one product type');
      }
      gst = { productType: productType ?? null, sac: input.sac ?? null, rateBps: pctToBps(input.ratePct, 'ratePct') };
    }
    let tcs: { productType: string; lowBps: number; highBps: number; thresholdPaise: number } | undefined;
    if (input.tcs) {
      const current = await this.tcsPolicy();
      const lowBps = pctToBps(input.tcs.lowPct, 'tcs.lowPct');
      const highBps = input.tcs.highPct === undefined ? current.highBps : pctToBps(input.tcs.highPct, 'tcs.highPct');
      if (highBps < lowBps) throw new AppError('VALIDATION_FAILED', 'The rate above the threshold cannot be lower than the base rate');
      const thresholdPaise = input.tcs.thresholdPaise ?? current.thresholdPaise;
      if (!Number.isInteger(thresholdPaise) || thresholdPaise < 0) throw new AppError('VALIDATION_FAILED', 'tcs.thresholdPaise must be a whole number of paise');
      tcs = { productType: (input.tcs.productType ?? 'PACKAGE').toUpperCase(), lowBps, highBps, thresholdPaise };
      if (!(TAXABLE_PRODUCT_TYPES as readonly string[]).includes(tcs.productType)) throw new AppError('VALIDATION_FAILED', `Unknown product type ${tcs.productType}`);
    }
    let gstin: string | undefined;
    if (input.gstin !== undefined) {
      gstin = input.gstin.trim().toUpperCase();
      if (!GSTIN.test(gstin)) throw new AppError('VALIDATION_FAILED', 'That is not a valid GSTIN');
      if (gstin === PLACEHOLDER_GSTIN) throw new AppError('VALIDATION_FAILED', 'That is the stand-in GSTIN, not a registered one');
    }

    const created = await this.prisma.inTransaction(async (tx) => {
      const rows: TaxRate[] = [];
      if (gst) rows.push(await this.writeGst(tx, actor, gst, effectiveFrom, input.description));
      if (tcs) rows.push(await this.writeTcs(tx, actor, tcs, effectiveFrom, input.description));
      if (gstin) rows.push(await this.writeGstin(tx, actor, gstin, effectiveFrom, input.description));
      return rows;
    });
    this.rules.invalidate(); // the price engine must see the new rules straight away, not after its 30-second memo
    return created;
  }

  private async writeGst(tx: Tx, actor: AuthUser, g: { productType: string | null; sac: string | null; rateBps: number }, effectiveFrom: Date, description?: string): Promise<TaxRate> {
    // The price engine reads TaxRule: close the one this replaces and add the new one.
    await tx.taxRule.updateMany({ where: { code: 'GST', productType: g.productType, region: 'ALL', effectiveTo: null, effectiveFrom: { lte: effectiveFrom } }, data: { effectiveTo: effectiveFrom } });
    const rule = await tx.taxRule.create({ data: { id: uuid7(), code: 'GST', name: `GST - ${g.productType ?? 'default'}${g.sac ? ` (SAC ${g.sac})` : ''}`, productType: g.productType, region: 'ALL', rateBps: g.rateBps, effectiveFrom } });
    await tx.taxRate.updateMany({ where: { kind: 'GST', productType: g.productType, effectiveTo: null, effectiveFrom: { lte: effectiveFrom } }, data: { effectiveTo: effectiveFrom } });
    const row = await tx.taxRate.create({ data: { id: uuid7(), kind: 'GST', sac: g.sac, productType: g.productType, rateBps: g.rateBps, description, taxRuleId: rule.id, effectiveFrom, createdBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: 'tax.rate.create', entityType: 'tax_rate', entityId: row.id, after: row }, tx);
    return row;
  }

  private async writeTcs(tx: Tx, actor: AuthUser, t: { productType: string; lowBps: number; highBps: number; thresholdPaise: number }, effectiveFrom: Date, description?: string): Promise<TaxRate> {
    await tx.taxRule.updateMany({ where: { code: 'TCS', productType: t.productType, region: 'INTERNATIONAL', effectiveTo: null, effectiveFrom: { lte: effectiveFrom } }, data: { effectiveTo: effectiveFrom } });
    const rule = await tx.taxRule.create({ data: { id: uuid7(), code: 'TCS', name: `TCS - ${t.productType} (overseas)`, productType: t.productType, region: 'INTERNATIONAL', rateBps: t.lowBps, effectiveFrom } });
    await tx.taxRate.updateMany({ where: { kind: 'TCS', effectiveTo: null, effectiveFrom: { lte: effectiveFrom } }, data: { effectiveTo: effectiveFrom } });
    const row = await tx.taxRate.create({ data: { id: uuid7(), kind: 'TCS', productType: t.productType, rateBps: t.lowBps, tcsHighBps: t.highBps, tcsThresholdPaise: t.thresholdPaise, description, taxRuleId: rule.id, effectiveFrom, createdBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: 'tax.rate.create', entityType: 'tax_rate', entityId: row.id, after: row }, tx);
    return row;
  }

  private async writeGstin(tx: Tx, actor: AuthUser, gstin: string, effectiveFrom: Date, description?: string): Promise<TaxRate> {
    await tx.taxRate.updateMany({ where: { kind: 'GSTIN', effectiveTo: null, effectiveFrom: { lte: effectiveFrom } }, data: { effectiveTo: effectiveFrom } });
    const row = await tx.taxRate.create({ data: { id: uuid7(), kind: 'GSTIN', gstin, description, effectiveFrom, createdBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: 'tax.rate.create', entityType: 'tax_rate', entityId: row.id, after: row as unknown as Prisma.InputJsonValue }, tx);
    return row;
  }

  /** Where a row stands on `at`: live, scheduled for later, or replaced. */
  static status(r: { effectiveFrom: Date; effectiveTo: Date | null }, at = new Date()): 'CURRENT' | 'SCHEDULED' | 'SUPERSEDED' {
    return inEffect(r, at) ? 'CURRENT' : r.effectiveFrom > at ? 'SCHEDULED' : 'SUPERSEDED';
  }
}
