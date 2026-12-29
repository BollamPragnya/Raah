import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { CatalogueFacade, type CatalogueProductType } from '../../catalogue';
import { markupFor, selectMarkupRule, TaxRatesService, type MarkupRule } from '../../pricing';
import { markupFromRule } from '../domain/finance';
import { allowedMarkup, checkPartnerMarkup, computePartnerPricing, selectLimit, wholeRupees, type PartnerPricing, type ScopedLimit } from '../domain/partner-pricing';
import { SubscriptionsService } from './subscriptions.service';
import { TermsService } from './terms.service';

export const PARTNER_PRODUCT_TYPES = ['PACKAGE', 'EXPERIENCE', 'CRUISE'] as const;

export interface TripInput {
  productType: 'PACKAGE' | 'EXPERIENCE' | 'CRUISE';
  productId: string;
  adults: number;
  children?: number;
}

export interface PricedTrip extends PartnerPricing {
  title: string;
  international: boolean;
  gstBps: number;
  allowedMarkup: { minPaise: number; maxPaise: number | null };
  /** Which rules produced the numbers (audit). */
  rules: { anytymflyMarkupRuleId: string | null; limitId: string | null; limitSource: 'LIMIT' | 'TERMS' | 'NONE' };
}

const CATALOGUE: Record<string, CatalogueProductType> = { PACKAGE: 'PACKAGE', EXPERIENCE: 'EXPERIENCE', CRUISE: 'CRUISE' };

export interface AnytymflyMarkupInput {
  /** null = every lead-based partner */
  tenantId?: string | null;
  scope: 'DEFAULT' | 'CATEGORY' | 'PRODUCT';
  category?: string;
  productId?: string;
  kind: 'PERCENT' | 'FIXED';
  valueBps?: number;
  fixedPaise?: number;
  minPaise?: number;
  maxPaise?: number;
  effectiveFrom?: string;
}

export interface LimitInput {
  tenantId?: string | null;
  scope: 'DEFAULT' | 'CATEGORY' | 'PRODUCT';
  category?: string;
  productId?: string;
  minPaise?: number;
  maxPaise?: number;
  minBps?: number;
  maxBps?: number;
}

const SCOPE_MAP = { DEFAULT: 'GLOBAL', CATEGORY: 'PRODUCT_TYPE', PRODUCT: 'ITEM' } as const;

/**
 * What a trip costs a lead-based partner and what they may charge. Supplier base comes from the catalogue; AnytymFly's
 * markup from partner-audience markup rules (never the retail ones); the partner's markup is bounded by configurable
 * limits. Nothing here writes: quotations and bookings copy the result.
 */
@Injectable()
export class PartnerPricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly catalogue: CatalogueFacade,
    private readonly taxRates: TaxRatesService,
    private readonly terms: TermsService,
    private readonly subs: SubscriptionsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** The price build-up for a trip and a chosen partner markup / discount. Throws a readable error when the markup is not allowed. */
  async price(tenantId: string, trip: TripInput, markup: { partnerMarkupPaise?: number; discountPaise?: number } = {}): Promise<PricedTrip> {
    const adults = trip.adults;
    const children = trip.children ?? 0;
    if (!Number.isInteger(adults) || !Number.isInteger(children) || adults < 1 || children < 0 || adults + children > 50) throw new AppError('VALIDATION_FAILED', 'Between 1 and 50 travellers');

    await this.subs.assertService(tenantId, trip.productType);
    const product = await this.catalogue.requireProduct(CATALOGUE[trip.productType]!, trip.productId);
    // Supplier base for this party, in whole rupees (children at the configured share of the adult price).
    const supplierBasePaise = wholeRupees(Math.round(product.basePricePaise * (adults + (children * this.cfg.CHILD_PRICE_BPS) / 10_000)));

    const now = new Date();
    const rule = await this.markupRuleFor(tenantId, trip.productType, trip.productId, product.destinationId, supplierBasePaise, now);
    const anytymflyMarkupPaise = rule.markupPaise;
    const gstBps = await this.taxRates.gstRateBps(trip.productType);

    // First price with no partner markup to learn the partner price (the floor), then check the requested markup against its limits.
    const floor = computePartnerPricing({ supplierBasePaise, anytymflyMarkupPaise, partnerMarkupPaise: 0, gstBps });
    const limit = await this.limitFor(tenantId, trip.productType, trip.productId);
    const range = allowedMarkup(floor.partnerPricePaise, limit.limit);
    const partnerMarkupPaise = markup.partnerMarkupPaise ?? (await this.defaultMarkup(tenantId, trip.productType, floor.partnerPricePaise, range));
    const check = checkPartnerMarkup(floor.partnerPricePaise, partnerMarkupPaise, limit.limit);
    if (!check.ok) {
      const rupees = (p: number) => `INR ${(p / 100).toLocaleString('en-IN')}`;
      throw new AppError('VALIDATION_FAILED', {
        NOT_WHOLE_RUPEES: 'Enter the markup in whole rupees',
        BELOW_MIN: `Your markup must be at least ${rupees(check.minPaise)} on this trip`,
        ABOVE_MAX: `Your markup can be at most ${rupees(check.maxPaise ?? 0)} on this trip`,
      }[check.reason]);
    }
    const discountPaise = markup.discountPaise ?? 0;
    if (discountPaise > partnerMarkupPaise) throw new AppError('VALIDATION_FAILED', 'A discount cannot be more than your markup: AnytymFly\'s price is the lowest you can sell for');
    const pricing = computePartnerPricing({ supplierBasePaise, anytymflyMarkupPaise, partnerMarkupPaise, discountPaise, gstBps });
    return { ...pricing, title: product.title, international: product.isInternational, gstBps, allowedMarkup: range, rules: { anytymflyMarkupRuleId: rule.ruleId, limitId: limit.id, limitSource: limit.source } };
  }

  private async markupRuleFor(tenantId: string, productType: string, productId: string, destinationId: string, supplierBasePaise: number, now: Date): Promise<{ markupPaise: number; ruleId: string | null }> {
    const rows = await this.prisma.markupRule.findMany({ where: { audience: 'LEAD_PARTNER', active: true, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }], AND: [{ OR: [{ tenantId: null }, { tenantId }] }] } });
    const rules: MarkupRule[] = rows.map((r) => ({ ...r, scope: r.scope as MarkupRule['scope'], kind: r.kind as MarkupRule['kind'] }));
    const rule = selectMarkupRule({ lineId: 'trip', productType, productId, title: '', costPaise: supplierBasePaise, destinationId, isInternational: false }, rules, now, undefined, tenantId);
    return { markupPaise: wholeRupees(markupFor(rule, supplierBasePaise)), ruleId: rule?.id ?? null };
  }

  /**
   * The markup a partner gets when it does not type one: its own default rule (Business portal > markup rules), kept
   * inside what AnytymFly allows. Without a rule, the lowest allowed markup.
   */
  private async defaultMarkup(tenantId: string, productType: string, partnerPricePaise: number, range: { minPaise: number; maxPaise: number | null }): Promise<number> {
    const own = await this.prisma.tenantMarkupRule.findMany({ where: { tenantId, active: true, service: { in: [productType, 'ALL'] } } });
    const rule = own.find((r) => r.service === productType) ?? own[0];
    const wanted = markupFromRule(partnerPricePaise, rule ? { kind: rule.kind as 'PERCENT' | 'FLAT', valueBps: rule.valueBps, flatPaise: rule.flatPaise } : null);
    return Math.min(Math.max(wanted, range.minPaise), range.maxPaise ?? Number.MAX_SAFE_INTEGER);
  }

  /** The limit for this partner and trip: a configured limit, else the business's own maximum from its terms. */
  private async limitFor(tenantId: string, productType: string, productId: string): Promise<{ limit: ScopedLimit | { maxBps: number } | null; id: string | null; source: 'LIMIT' | 'TERMS' | 'NONE' }> {
    const rows = await this.prisma.partnerMarkupLimit.findMany({ where: { active: true, OR: [{ tenantId: null }, { tenantId }] } });
    const limits: ScopedLimit[] = rows.map((r) => ({ ...r, scope: r.scope as ScopedLimit['scope'] }));
    const picked = selectLimit(limits, { tenantId, category: productType, productId });
    if (picked) return { limit: picked, id: picked.id, source: 'LIMIT' };
    const terms = await this.terms.get(tenantId);
    return terms.maxMarkupBps > 0 ? { limit: { maxBps: terms.maxMarkupBps }, id: null, source: 'TERMS' } : { limit: null, id: null, source: 'NONE' };
  }

  // -- AnytymFly staff: configure ----------------------------------------------------------------------------

  async listConfig() {
    const [markupRules, limits] = await Promise.all([
      this.prisma.markupRule.findMany({ where: { audience: 'LEAD_PARTNER' }, orderBy: { effectiveFrom: 'desc' }, take: 300 }),
      this.prisma.partnerMarkupLimit.findMany({ orderBy: { createdAt: 'desc' }, take: 300 }),
    ]);
    return { markupRules, limits };
  }

  async createMarkupRule(actor: AuthUser, i: AnytymflyMarkupInput) {
    this.validateTarget(i);
    if (i.kind === 'PERCENT' && (i.valueBps === undefined || !Number.isInteger(i.valueBps) || i.valueBps < 0 || i.valueBps > 10_000)) throw new AppError('VALIDATION_FAILED', 'Percentage must be 0 to 100');
    if (i.kind === 'FIXED' && (i.fixedPaise === undefined || !Number.isInteger(i.fixedPaise) || i.fixedPaise < 0 || i.fixedPaise % 100 !== 0)) throw new AppError('VALIDATION_FAILED', 'The fixed amount must be whole rupees');
    for (const v of [i.minPaise, i.maxPaise]) if (v !== undefined && (!Number.isInteger(v) || v < 0)) throw new AppError('VALIDATION_FAILED', 'Minimum and maximum must be whole paise, zero or more');
    if (i.minPaise !== undefined && i.maxPaise !== undefined && i.minPaise > i.maxPaise) throw new AppError('VALIDATION_FAILED', 'The minimum cannot be above the maximum');
    if (i.tenantId) await this.assertLeadBased(i.tenantId);
    const effectiveFrom = i.effectiveFrom ? new Date(i.effectiveFrom) : new Date();
    if (Number.isNaN(effectiveFrom.getTime())) throw new AppError('VALIDATION_FAILED', 'Invalid start date');
    const scope = SCOPE_MAP[i.scope];
    const productType = i.scope === 'CATEGORY' ? i.category : null;
    return this.prisma.inTransaction(async (tx) => {
      // Rules are versioned, never edited: the one this replaces ends when the new one begins.
      await tx.markupRule.updateMany({ where: { audience: 'LEAD_PARTNER', scope, productType: productType ?? null, itemId: i.scope === 'PRODUCT' ? i.productId : null, tenantId: i.tenantId ?? null, effectiveTo: null, effectiveFrom: { lte: effectiveFrom } }, data: { effectiveTo: effectiveFrom } });
      const created = await tx.markupRule.create({
        data: { id: uuid7(), name: `Partner markup (${i.scope.toLowerCase()}${i.tenantId ? ', one partner' : ''})`, audience: 'LEAD_PARTNER', tenantId: i.tenantId ?? null, scope, productType: productType ?? null, itemId: i.scope === 'PRODUCT' ? i.productId : null, kind: i.kind === 'FIXED' ? 'FLAT' : 'PERCENT', valueBps: i.kind === 'PERCENT' ? i.valueBps : null, flatPaise: i.kind === 'FIXED' ? i.fixedPaise : null, minPaise: i.minPaise ?? null, maxPaise: i.maxPaise ?? null, effectiveFrom, createdBy: actor.sub },
      });
      await this.audit.record({ actorId: actor.sub, action: 'partner.pricing.markup.create', entityType: 'markup_rule', entityId: created.id, after: created }, tx);
      return created;
    });
  }

  async createLimit(actor: AuthUser, i: LimitInput) {
    this.validateTarget(i);
    for (const v of [i.minPaise, i.maxPaise, i.minBps, i.maxBps]) if (v !== undefined && (!Number.isInteger(v) || v < 0)) throw new AppError('VALIDATION_FAILED', 'Limits must be whole numbers, zero or more');
    if ((i.minPaise ?? 0) % 100 !== 0 || (i.maxPaise ?? 0) % 100 !== 0) throw new AppError('VALIDATION_FAILED', 'Limits in rupees must be whole rupees');
    if (i.minPaise !== undefined && i.maxPaise !== undefined && i.minPaise > i.maxPaise) throw new AppError('VALIDATION_FAILED', 'The minimum cannot be above the maximum');
    if (i.minBps !== undefined && i.maxBps !== undefined && i.minBps > i.maxBps) throw new AppError('VALIDATION_FAILED', 'The minimum cannot be above the maximum');
    if (i.minPaise === undefined && i.maxPaise === undefined && i.minBps === undefined && i.maxBps === undefined) throw new AppError('VALIDATION_FAILED', 'Set at least one limit');
    if (i.tenantId) await this.assertLeadBased(i.tenantId);
    return this.prisma.inTransaction(async (tx) => {
      await tx.partnerMarkupLimit.updateMany({ where: { tenantId: i.tenantId ?? null, scope: i.scope, category: i.scope === 'CATEGORY' ? i.category : null, productId: i.scope === 'PRODUCT' ? i.productId : null, active: true }, data: { active: false } });
      const created = await tx.partnerMarkupLimit.create({ data: { id: uuid7(), tenantId: i.tenantId ?? null, scope: i.scope, category: i.scope === 'CATEGORY' ? i.category : null, productId: i.scope === 'PRODUCT' ? i.productId : null, minPaise: i.minPaise ?? null, maxPaise: i.maxPaise ?? null, minBps: i.minBps ?? null, maxBps: i.maxBps ?? null, createdBy: actor.sub } });
      await this.audit.record({ actorId: actor.sub, action: 'partner.pricing.limit.create', entityType: 'partner_markup_limit', entityId: created.id, after: created }, tx);
      return created;
    });
  }

  async deactivate(actor: AuthUser, kind: 'markup' | 'limit', id: string) {
    const now = new Date();
    const { count } = kind === 'markup'
      ? await this.prisma.markupRule.updateMany({ where: { id, audience: 'LEAD_PARTNER', effectiveTo: null }, data: { active: false, effectiveTo: now } })
      : await this.prisma.partnerMarkupLimit.updateMany({ where: { id, active: true }, data: { active: false } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Rule not found or already off');
    await this.audit.record({ actorId: actor.sub, action: `partner.pricing.${kind}.deactivate`, entityType: kind === 'markup' ? 'markup_rule' : 'partner_markup_limit', entityId: id });
  }

  private validateTarget(i: { scope: string; category?: string; productId?: string }): void {
    if (i.scope === 'CATEGORY' && !(PARTNER_PRODUCT_TYPES as readonly string[]).includes(i.category ?? '')) throw new AppError('VALIDATION_FAILED', 'Choose a category: PACKAGE, EXPERIENCE or CRUISE');
    if (i.scope === 'PRODUCT' && !i.productId) throw new AppError('VALIDATION_FAILED', 'Choose the product');
  }

  private async assertLeadBased(tenantId: string): Promise<void> {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { type: true } });
    if (!t) throw new AppError('NOT_FOUND', 'Business not found');
    if (t.type !== 'LEAD_BASED') throw new AppError('CONFLICT', 'These rules are for lead-based partners only');
  }
}
