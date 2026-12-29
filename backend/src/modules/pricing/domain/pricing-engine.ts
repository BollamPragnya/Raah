/**
 * Pricing engine: a pure function.
 *
 *   price = cost -> markup -> discount -> GST -> TCS -> rounding
 *
 * No I/O, no clock, no randomness: the same input and the same rule versions
 * always produce the same breakdown, so an old invoice can be recomputed
 * exactly. Every step is recorded so the customer can see how the price is
 * built.
 *
 * NOTE: tax rates and slabs come from the rule tables (effective-dated). The
 * defaults used in seeds/tests mirror current Indian GST/TCS practice but must
 * be confirmed by the finance/tax adviser before launch.
 */

export interface PriceLineInput {
  lineId: string;
  productType: string;
  productId: string;
  title: string;
  /** Total supplier/base cost for this line (already x quantity), in paise. */
  costPaise: number;
  destinationId?: string;
  isInternational: boolean;
  /** For hotel-style GST slabs that depend on the per-night tariff. */
  perNightPaise?: number;
}

export interface MarkupRule {
  id: string;
  scope: 'GLOBAL' | 'PRODUCT_TYPE' | 'DESTINATION' | 'ITEM';
  productType?: string | null;
  destinationId?: string | null;
  itemId?: string | null;
  kind: 'PERCENT' | 'FLAT';
  valueBps?: number | null;
  flatPaise?: number | null;
  /** Net-rate rule for one B2B agent; ignored for everyone else. */
  agentId?: string | null;
  /** RETAIL (the default) prices customers; LEAD_PARTNER rules are what AnytymFly adds for a lead-based partner and never touch retail. */
  audience?: string | null;
  /** A partner rule for one business only. */
  tenantId?: string | null;
  /** The markup this rule produces is kept between these bounds. */
  minPaise?: number | null;
  maxPaise?: number | null;
  priority: number;
  active: boolean;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
}

export interface TaxRule {
  id: string;
  code: 'GST' | 'TCS';
  productType?: string | null;
  region: 'DOMESTIC' | 'INTERNATIONAL' | 'ALL';
  rateBps: number;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
}

export interface DiscountInput {
  id: string;
  type: string;
  label: string;
  discountPaise: number;
}

export interface TcsPolicy {
  /** FY threshold below which the low rate applies (paise). */
  thresholdPaise: number;
  /** Amount of the threshold already consumed by earlier purchases this FY (paise). */
  consumedPaise: number;
  /** Rate above the threshold, in bps (e.g. 2000 = 20%). */
  highBps: number;
}

export interface PricingInput {
  lines: PriceLineInput[];
  discounts: DiscountInput[];
  markupRules: MarkupRule[];
  taxRules: TaxRule[];
  asOf: Date;
  currency: string;
  /** Round the payable total to a whole rupee (default true). */
  roundToRupee?: boolean;
  tcs?: TcsPolicy;
  /** Pricing for a B2B agent: their own net-rate rules replace the retail ones where they apply. */
  agentId?: string;
}

export type StepKind = 'COST' | 'MARKUP' | 'DISCOUNT' | 'GST' | 'TCS' | 'ROUNDING';

export interface BreakdownStep {
  step: StepKind;
  label: string;
  amountPaise: number;
  runningTotalPaise: number;
  /** Rule/offer ids that produced this step (audit + recompute). */
  refs?: string[];
}

export interface LineBreakdown {
  lineId: string;
  title: string;
  costPaise: number;
  markupPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstPaise: number;
  gstRateBps: number;
  markupRuleId?: string;
  gstRuleId?: string;
}

export interface PricingBreakdown {
  currency: string;
  lines: LineBreakdown[];
  steps: BreakdownStep[];
  costPaise: number;
  markupPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstPaise: number;
  tcsPaise: number;
  roundingPaise: number;
  totalPaise: number;
  ruleRefs: { markupRuleIds: string[]; taxRuleIds: string[] };
}

export class PricingError extends Error {}

const SCOPE_RANK: Record<MarkupRule['scope'], number> = { ITEM: 4, DESTINATION: 3, PRODUCT_TYPE: 2, GLOBAL: 1 };

const inEffect = (r: { effectiveFrom: Date; effectiveTo?: Date | null }, at: Date): boolean =>
  r.effectiveFrom <= at && (!r.effectiveTo || r.effectiveTo > at);

/** Most specific active rule wins; ties go to higher priority, then newest version. */
export function selectMarkupRule(line: PriceLineInput, rules: MarkupRule[], asOf: Date, agentId?: string, partnerTenantId?: string): MarkupRule | undefined {
  const forPartner = partnerTenantId !== undefined;
  const matches = rules.filter((r) => {
    if (!r.active || !inEffect(r, asOf)) return false;
    // Retail pricing sees retail rules only; a partner sees partner rules only (its own, or those for every partner).
    const partnerRule = (r.audience ?? 'RETAIL') === 'LEAD_PARTNER';
    if (partnerRule !== forPartner) return false;
    if (r.tenantId && r.tenantId !== partnerTenantId) return false;
    if (r.agentId && r.agentId !== agentId) return false; // someone else's net rate
    switch (r.scope) {
      case 'ITEM':
        return r.itemId === line.productId;
      case 'DESTINATION':
        return !!line.destinationId && r.destinationId === line.destinationId && (!r.productType || r.productType === line.productType);
      case 'PRODUCT_TYPE':
        return r.productType === line.productType;
      case 'GLOBAL':
        return true;
    }
  });
  // An agent's own rule always beats retail rules; among their own, the usual specificity order applies.
  return matches.sort(
    (a, b) =>
      Number(!!b.agentId) - Number(!!a.agentId) ||
      Number(!!b.tenantId) - Number(!!a.tenantId) || // a partner's own rule beats the all-partners one at the same specificity
      SCOPE_RANK[b.scope] - SCOPE_RANK[a.scope] ||
      b.priority - a.priority ||
      b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
      a.id.localeCompare(b.id),
  )[0];
}

export function markupFor(rule: MarkupRule | undefined, costPaise: number): number {
  if (!rule) return 0;
  const raw = rule.kind === 'PERCENT' ? roundHalfUp((costPaise * (rule.valueBps ?? 0)) / 10_000) : (rule.flatPaise ?? 0);
  // Optional bounds keep a percentage from producing a markup that is too small or too large.
  const bounded = Math.min(Math.max(raw, rule.minPaise ?? 0), rule.maxPaise ?? Number.MAX_SAFE_INTEGER);
  return Math.max(0, bounded);
}

export function selectTaxRule(
  code: TaxRule['code'],
  line: Pick<PriceLineInput, 'productType' | 'isInternational'>,
  rules: TaxRule[],
  asOf: Date,
): TaxRule | undefined {
  const region = line.isInternational ? 'INTERNATIONAL' : 'DOMESTIC';
  return rules
    .filter(
      (r) =>
        r.code === code &&
        inEffect(r, asOf) &&
        (r.region === 'ALL' || r.region === region) &&
        (!r.productType || r.productType === line.productType),
    )
    .sort(
      (a, b) =>
        Number(!!b.productType) - Number(!!a.productType) || // product-specific beats generic
        Number(b.region !== 'ALL') - Number(a.region !== 'ALL') ||
        b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
        a.id.localeCompare(b.id),
    )[0];
}

/**
 * Hotel room GST slabs by per-night tariff (rate in bps): up to INR 1,000 exempt,
 * up to INR 7,500 12%, above 18%. Used only when no explicit rule covers the product.
 */
export function hotelGstRateBps(perNightPaise: number): number {
  if (perNightPaise <= 100_000) return 0;
  if (perNightPaise <= 750_000) return 1200;
  return 1800;
}

/** Largest-remainder split of `total` proportionally to `weights`; always sums to `total`. */
export function allocateProportional(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (weights.length === 0) return [];
  if (sum <= 0 || total === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const floors = exact.map(Math.floor);
  let remainder = total - floors.reduce((s, f) => s + f, 0);
  const order = exact
    .map((e, i) => ({ i, frac: e - Math.floor(e) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floors[i]! += 1;
    remainder -= 1;
  }
  return floors;
}

export const roundHalfUp = (n: number): number => Math.floor(n + 0.5);

export function computePrice(input: PricingInput): PricingBreakdown {
  if (input.lines.length === 0) throw new PricingError('At least one line is required');
  for (const l of input.lines) {
    if (!Number.isSafeInteger(l.costPaise) || l.costPaise < 0) throw new PricingError(`Invalid cost for ${l.lineId}`);
  }

  const markupRuleIds = new Set<string>();
  const taxRuleIds = new Set<string>();

  // 1) cost, 2) markup  (per line)
  const base = input.lines.map((line) => {
    const rule = selectMarkupRule(line, input.markupRules, input.asOf, input.agentId);
    if (rule) markupRuleIds.add(rule.id);
    return { line, markupRule: rule, markup: markupFor(rule, line.costPaise) };
  });
  const preDiscount = base.map((b) => b.line.costPaise + b.markup);
  const preDiscountTotal = preDiscount.reduce((s, n) => s + n, 0);

  // 3) discount: spread over lines in proportion to their value so tax applies to the discounted amount
  const discountTotal = Math.min(
    input.discounts.reduce((s, d) => s + d.discountPaise, 0),
    preDiscountTotal,
  );
  const lineDiscounts = allocateProportional(discountTotal, preDiscount);

  // 4) GST per line on the discounted (taxable) value
  const lines: LineBreakdown[] = base.map((b, idx) => {
    const taxable = preDiscount[idx]! - lineDiscounts[idx]!;
    const rule = selectTaxRule('GST', b.line, input.taxRules, input.asOf);
    let rateBps = rule?.rateBps ?? 0;
    if (!rule && b.line.productType === 'ROOM_TYPE' && b.line.perNightPaise !== undefined) {
      rateBps = hotelGstRateBps(b.line.perNightPaise);
    }
    if (rule) taxRuleIds.add(rule.id);
    return {
      lineId: b.line.lineId,
      title: b.line.title,
      costPaise: b.line.costPaise,
      markupPaise: b.markup,
      discountPaise: lineDiscounts[idx]!,
      taxablePaise: taxable,
      gstPaise: roundHalfUp((taxable * rateBps) / 10_000),
      gstRateBps: rateBps,
      markupRuleId: b.markupRule?.id,
      gstRuleId: rule?.id,
    };
  });

  const costPaise = lines.reduce((s, l) => s + l.costPaise, 0);
  const markupPaise = lines.reduce((s, l) => s + l.markupPaise, 0);
  const taxablePaise = lines.reduce((s, l) => s + l.taxablePaise, 0);
  const gstPaise = lines.reduce((s, l) => s + l.gstPaise, 0);

  // 5) TCS on the amount collected (taxable + GST) for lines with a TCS rule (overseas packages)
  let tcsPaise = 0;
  let tcsConsumed = input.tcs?.consumedPaise ?? 0;
  const tcsRefs: string[] = [];
  for (const [idx, l] of lines.entries()) {
    const rule = selectTaxRule('TCS', input.lines[idx]!, input.taxRules, input.asOf);
    if (!rule) continue;
    taxRuleIds.add(rule.id);
    tcsRefs.push(rule.id);
    const collected = l.taxablePaise + l.gstPaise;
    tcsPaise += tcsFor(collected, rule.rateBps, input.tcs, tcsConsumed);
    tcsConsumed += collected;
  }

  const beforeRounding = taxablePaise + gstPaise + tcsPaise;
  // 6) rounding to a whole rupee, recorded as its own (+/-) step
  const total = input.roundToRupee === false ? beforeRounding : Math.round(beforeRounding / 100) * 100;
  const roundingPaise = total - beforeRounding;

  const steps: BreakdownStep[] = [];
  let running = 0;
  const push = (step: StepKind, label: string, amountPaise: number, refs?: string[]) => {
    running += amountPaise;
    steps.push({ step, label, amountPaise, runningTotalPaise: running, ...(refs?.length ? { refs } : {}) });
  };
  push('COST', 'Base price', costPaise);
  if (markupPaise) push('MARKUP', 'Service charges', markupPaise, [...markupRuleIds]);
  const rawDiscountTotal = input.discounts.reduce((s, d) => s + d.discountPaise, 0);
  if (discountTotal > 0) {
    if (rawDiscountTotal === discountTotal) {
      for (const d of input.discounts) if (d.discountPaise > 0) push('DISCOUNT', d.label, -d.discountPaise, [d.id]);
    } else {
      // Discounts exceeded the order value and were capped: show one aggregate line.
      push('DISCOUNT', 'Discounts', -discountTotal, input.discounts.map((d) => d.id));
    }
  }
  if (gstPaise) push('GST', 'GST', gstPaise, [...taxRuleIds].filter((id) => !tcsRefs.includes(id)));
  if (tcsPaise) push('TCS', 'Tax collected at source (TCS)', tcsPaise, tcsRefs);
  if (roundingPaise) push('ROUNDING', 'Rounding', roundingPaise);

  return {
    currency: input.currency,
    lines,
    steps,
    costPaise,
    markupPaise,
    discountPaise: discountTotal,
    taxablePaise,
    gstPaise,
    tcsPaise,
    roundingPaise,
    totalPaise: total,
    ruleRefs: { markupRuleIds: [...markupRuleIds].sort(), taxRuleIds: [...taxRuleIds].sort() },
  };
}

/**
 * TCS for one line: the low rate applies until the FY threshold is crossed,
 * the high rate on whatever exceeds it. `consumed` is the amount already used
 * (earlier purchases + earlier lines of this quote).
 */
export function tcsFor(collected: number, lowBps: number, policy: TcsPolicy | undefined, consumed: number): number {
  if (!policy) return roundHalfUp((collected * lowBps) / 10_000);
  const headroom = Math.max(0, policy.thresholdPaise - consumed);
  const lowPart = Math.min(collected, headroom);
  const highPart = collected - lowPart;
  return roundHalfUp((lowPart * lowBps) / 10_000 + (highPart * policy.highBps) / 10_000);
}
