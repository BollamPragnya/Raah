/**
 * Pricing for LEAD_BASED_COMMISSION partners. Pure functions: no I/O, no clock.
 *
 *   AnytymFly partner price = supplier base price + AnytymFly markup
 *   customer selling price  = partner price + partner markup - discount
 *   partner gross margin    = partner markup - discount
 *   AnytymFly gross margin  = AnytymFly markup
 *   supplier receives       = supplier base price
 *
 * Booking value (what the customer pays), supplier cost and each side's gross margin are kept as separate numbers
 * so none can be mistaken for another. All amounts are whole paise; trips are priced in whole rupees.
 */

export const wholeRupees = (paise: number): number => Math.ceil(paise / 100) * 100;
const bpsOf = (amount: number, bps: number): number => Math.round((amount * bps) / 10_000);

export interface PartnerPriceInput {
  /** What the supplier is paid for the trip. */
  supplierBasePaise: number;
  /** What AnytymFly adds (from its markup rule). Rounded up to a whole rupee so the partner price is a whole rupee. */
  anytymflyMarkupPaise: number;
  /** What the partner adds on top. */
  partnerMarkupPaise: number;
  /** A reduction the partner gives the customer; it comes out of the partner's margin only. */
  discountPaise?: number;
  /** GST rate contained in the customer price (the price is GST-inclusive). */
  gstBps: number;
}

export interface PartnerPricing {
  supplierBasePaise: number;
  anytymflyMarkupPaise: number;
  /** supplier base + AnytymFly markup: the floor the partner can never sell below. */
  partnerPricePaise: number;
  partnerMarkupPaise: number;
  discountPaise: number;
  /** What the customer pays (GST included). */
  customerPricePaise: number;
  /** GST contained in the customer price. */
  taxPaise: number;
  anytymflyGrossMarginPaise: number;
  partnerGrossMarginPaise: number;
  supplierPaymentPaise: number;
}

export function computePartnerPricing(i: PartnerPriceInput): PartnerPricing {
  const discountPaise = i.discountPaise ?? 0;
  for (const v of [i.supplierBasePaise, i.anytymflyMarkupPaise, i.partnerMarkupPaise, discountPaise, i.gstBps]) {
    if (!Number.isInteger(v) || v < 0) throw new Error('amounts must be whole, non-negative paise');
  }
  if (i.partnerMarkupPaise % 100 !== 0 || discountPaise % 100 !== 0) throw new Error('markup and discount are in whole rupees');
  if (discountPaise > i.partnerMarkupPaise) throw new Error('a discount cannot exceed the partner markup: it would cut into the AnytymFly price');
  const anytymflyMarkupPaise = wholeRupees(i.anytymflyMarkupPaise);
  const partnerPricePaise = i.supplierBasePaise + anytymflyMarkupPaise;
  const customerPricePaise = partnerPricePaise + i.partnerMarkupPaise - discountPaise;
  return {
    supplierBasePaise: i.supplierBasePaise,
    anytymflyMarkupPaise,
    partnerPricePaise,
    partnerMarkupPaise: i.partnerMarkupPaise,
    discountPaise,
    customerPricePaise,
    // GST is included in the price: tax = price x rate / (100% + rate).
    taxPaise: Math.round((customerPricePaise * i.gstBps) / (10_000 + i.gstBps)),
    anytymflyGrossMarginPaise: anytymflyMarkupPaise,
    partnerGrossMarginPaise: i.partnerMarkupPaise - discountPaise,
    supplierPaymentPaise: i.supplierBasePaise,
  };
}

/** What a partner may add on top of the AnytymFly price: bounds in paise, in percent of that price, or both. */
export interface MarkupLimit {
  minPaise?: number | null;
  maxPaise?: number | null;
  minBps?: number | null;
  maxBps?: number | null;
}

export interface AllowedMarkup {
  /** Never below zero: a partner cannot sell below the AnytymFly price. */
  minPaise: number;
  /** null = no upper limit configured. */
  maxPaise: number | null;
}

/** Turns a limit into an allowed range of paise for this price. The tighter of the two kinds of bound wins. */
export function allowedMarkup(partnerPricePaise: number, limit?: MarkupLimit | null): AllowedMarkup {
  if (!limit) return { minPaise: 0, maxPaise: null };
  const mins = [limit.minPaise, limit.minBps != null ? bpsOf(partnerPricePaise, limit.minBps) : null].filter((v): v is number => v != null);
  const maxs = [limit.maxPaise, limit.maxBps != null ? bpsOf(partnerPricePaise, limit.maxBps) : null].filter((v): v is number => v != null);
  return { minPaise: Math.max(0, ...mins), maxPaise: maxs.length ? Math.min(...maxs) : null };
}

export type MarkupCheck = { ok: true } | { ok: false; reason: 'BELOW_MIN' | 'ABOVE_MAX' | 'NOT_WHOLE_RUPEES'; minPaise: number; maxPaise: number | null };

export function checkPartnerMarkup(partnerPricePaise: number, partnerMarkupPaise: number, limit?: MarkupLimit | null): MarkupCheck {
  const range = allowedMarkup(partnerPricePaise, limit);
  if (partnerMarkupPaise % 100 !== 0) return { ok: false, reason: 'NOT_WHOLE_RUPEES', ...range };
  if (partnerMarkupPaise < range.minPaise) return { ok: false, reason: 'BELOW_MIN', ...range };
  if (range.maxPaise !== null && partnerMarkupPaise > range.maxPaise) return { ok: false, reason: 'ABOVE_MAX', ...range };
  return { ok: true };
}

export interface ScopedLimit extends MarkupLimit {
  id: string;
  tenantId: string | null;
  scope: 'DEFAULT' | 'CATEGORY' | 'PRODUCT';
  category?: string | null;
  productId?: string | null;
  active: boolean;
  createdAt: Date;
}

const SCOPE_RANK = { PRODUCT: 3, CATEGORY: 2, DEFAULT: 1 } as const;

/** Most specific active limit wins (product > category > default); a partner's own beats the one for every partner; newest last. */
export function selectLimit(limits: ScopedLimit[], q: { tenantId: string; category: string; productId: string }): ScopedLimit | undefined {
  return limits
    .filter((l) => l.active && (l.tenantId === null || l.tenantId === q.tenantId) && (l.scope === 'DEFAULT' || (l.scope === 'CATEGORY' && l.category === q.category) || (l.scope === 'PRODUCT' && l.productId === q.productId)))
    .sort((a, b) => SCOPE_RANK[b.scope] - SCOPE_RANK[a.scope] || Number(b.tenantId !== null) - Number(a.tenantId !== null) || b.createdAt.getTime() - a.createdAt.getTime())[0];
}

// -- cancellations and refunds ---------------------------------------------------------------------------------

export interface Adjustment {
  /** Share of the booking the business keeps (basis points of what was paid): 0 = full refund, 10000 = nothing refunded. */
  retainedBps: number;
  partnerKeepPaise: number;
  /** Negative or zero: how much of the partner's margin is given up. */
  partnerDeltaPaise: number;
  anytymflyKeepPaise: number;
  anytymflyDeltaPaise: number;
}

/**
 * A cancellation that refunds part of what the customer paid. Each side keeps its margin in the same proportion as the
 * money that was not refunded (a full refund gives up all of it; a cancellation charge keeps a matching share).
 */
export function adjustForRefund(p: { partnerMarginPaise: number; anytymflyMarginPaise: number; paidPaise: number; refundPaise: number }): Adjustment {
  if (p.paidPaise <= 0) return { retainedBps: 0, partnerKeepPaise: 0, partnerDeltaPaise: -p.partnerMarginPaise, anytymflyKeepPaise: 0, anytymflyDeltaPaise: -p.anytymflyMarginPaise };
  const refund = Math.min(Math.max(p.refundPaise, 0), p.paidPaise);
  const retainedBps = Math.round(((p.paidPaise - refund) * 10_000) / p.paidPaise);
  const partnerKeepPaise = bpsOf(p.partnerMarginPaise, retainedBps);
  const anytymflyKeepPaise = bpsOf(p.anytymflyMarginPaise, retainedBps);
  return { retainedBps, partnerKeepPaise, partnerDeltaPaise: partnerKeepPaise - p.partnerMarginPaise, anytymflyKeepPaise, anytymflyDeltaPaise: anytymflyKeepPaise - p.anytymflyMarginPaise };
}

// -- features ---------------------------------------------------------------------------------------------------

export const FEATURES = ['leads', 'customers', 'quotations', 'bookings', 'earnings', 'payouts', 'team', 'branches', 'branding', 'domains', 'subscription', 'commissions'] as const;
export type Feature = (typeof FEATURES)[number];

/** What each kind of business gets by default. AnytymFly can switch an individual feature off (or on) per business. */
export const MODEL_FEATURES: Record<string, readonly Feature[]> = {
  LEAD_BASED: ['leads', 'customers', 'quotations', 'bookings', 'earnings', 'payouts', 'team', 'branding', 'domains'],
  FRANCHISE: ['leads', 'customers', 'bookings', 'earnings', 'payouts', 'team', 'branches', 'domains', 'subscription', 'commissions'],
  WHITE_LABEL: ['leads', 'customers', 'bookings', 'earnings', 'payouts', 'team', 'branches', 'branding', 'domains', 'subscription', 'commissions'],
  PLATFORM: [],
};

export function featuresFor(type: string, overrides: Record<string, unknown> | null | undefined): Feature[] {
  const base = new Set<Feature>(MODEL_FEATURES[type] ?? []);
  for (const f of FEATURES) {
    const v = overrides?.[f];
    if (v === true) base.add(f);
    else if (v === false) base.delete(f);
  }
  return [...base];
}
