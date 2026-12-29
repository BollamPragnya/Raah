/** Pure money rules for tenants. Amounts are whole paise (integers); every rounding is explicit. */

export const BPS = 10_000;
export const SERVICES = ['PACKAGE', 'EXPERIENCE', 'CRUISE'] as const;
export type Service = (typeof SERVICES)[number];

const bpsOf = (amount: number, bps: number): number => Math.round((amount * bps) / BPS);

export interface EarningsInput {
  /** What the platform charges for the trip (GST included, before TCS). */
  basePaise: number;
  /** What the customer pays for the trip (same basis). Never below basePaise. */
  sellingPaise: number;
  /** Share of the platform price the tenant earns as commission. */
  commissionBps: number;
  /** Share of the tenant's own markup the platform keeps. */
  markupShareBps: number;
  /** A fixed commission for the booking (instead of a percentage). */
  commissionFixedPaise?: number;
  /** What the commission percentage applies to. Defaults to the platform price. */
  commissionBasisPaise?: number;
}

export interface Earnings {
  markupPaise: number;
  commissionPaise: number;
  markupSharePaise: number;
  /** What the tenant ends up with: commission + markup - markup share. */
  earningPaise: number;
  /** What the platform keeps of the selling price: selling - tenant earning. */
  platformPaise: number;
}

export function computeEarnings(i: EarningsInput): Earnings {
  if (![i.basePaise, i.sellingPaise, i.commissionBps, i.markupShareBps].every(Number.isInteger)) throw new Error('amounts must be whole numbers');
  if (i.basePaise < 0 || i.commissionBps < 0 || i.commissionBps > BPS || i.markupShareBps < 0 || i.markupShareBps > BPS) throw new Error('out of range');
  if (i.sellingPaise < i.basePaise) throw new Error('selling price is below the platform price');
  const markupPaise = i.sellingPaise - i.basePaise;
  const commissionPaise = i.commissionFixedPaise !== undefined ? i.commissionFixedPaise : bpsOf(i.commissionBasisPaise ?? i.basePaise, i.commissionBps);
  const markupSharePaise = bpsOf(markupPaise, i.markupShareBps);
  const earningPaise = commissionPaise + markupPaise - markupSharePaise;
  if (earningPaise > i.sellingPaise) throw new Error('the earning cannot exceed the selling price');
  return { markupPaise, commissionPaise, markupSharePaise, earningPaise, platformPaise: i.sellingPaise - earningPaise };
}

export interface MarkupRule {
  kind: 'PERCENT' | 'FLAT';
  valueBps?: number | null;
  flatPaise?: number | null;
}

/** The platform price rounded up to a whole rupee: trips are priced in whole rupees. */
export const wholeRupees = (paise: number): number => Math.ceil(paise / 100) * 100;

/** The markup a rule adds to a base price, rounded up to a whole rupee. Zero when there is no usable rule. */
export function markupFromRule(basePaise: number, rule?: MarkupRule | null): number {
  if (!rule) return 0;
  const raw = rule.kind === 'PERCENT' ? bpsOf(basePaise, rule.valueBps ?? 0) : (rule.flatPaise ?? 0);
  return Math.max(0, wholeRupees(raw));
}

export type PriceCheck = { ok: true } | { ok: false; reason: 'BELOW_BASE' | 'ABOVE_MAX_MARKUP' | 'NOT_WHOLE_RUPEES' };

/** A tenant's selling price must cover the platform price, stay within the allowed markup, and be in whole rupees. */
export function checkSellingPrice(basePaise: number, sellingPaise: number, maxMarkupBps: number): PriceCheck {
  if (sellingPaise % 100 !== 0) return { ok: false, reason: 'NOT_WHOLE_RUPEES' };
  if (sellingPaise < basePaise) return { ok: false, reason: 'BELOW_BASE' };
  if (sellingPaise - basePaise > bpsOf(basePaise, maxMarkupBps)) return { ok: false, reason: 'ABOVE_MAX_MARKUP' };
  return { ok: true };
}

export const commissionBpsFor = (terms: { commissionBps: number; serviceCommissionBps?: Record<string, unknown> | null }, service: string): number => {
  const v = terms.serviceCommissionBps?.[service];
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= BPS ? v : terms.commissionBps;
};

// -- subscriptions -------------------------------------------------------------------------------------------

export const INTERVALS = ['MONTHLY', 'QUARTERLY', 'ANNUAL'] as const;
export type Interval = (typeof INTERVALS)[number];
const MONTHS: Record<Interval, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUAL: 12 };

/** Start + n calendar months in UTC. Month ends clamp (31 Jan + 1 month = 28/29 Feb), never spill into the next month. */
export function addMonths(start: Date, months: number): Date {
  const d = new Date(start.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export const periodEnd = (start: Date, interval: Interval): Date => addMonths(start, MONTHS[interval]);

export function priceFor(plan: { monthlyPaise: number; quarterlyPaise: number; annualPaise: number }, interval: Interval): number {
  return interval === 'MONTHLY' ? plan.monthlyPaise : interval === 'QUARTERLY' ? plan.quarterlyPaise : plan.annualPaise;
}

/** Tax on a subscription fee, rounded to the nearest paisa. */
export const taxOn = (subtotalPaise: number, rateBps: number): number => bpsOf(subtotalPaise, rateBps);

export const invoiceNumber = (year: number, n: number): string => `TI-${year}-${String(n).padStart(6, '0')}`;

export interface Entitlements {
  maxBranches?: number | null;
  maxEmployees?: number | null;
  /** Custom domains a white-label business may connect. Missing = unlimited. */
  maxDomains?: number | null;
  /** Travel services (keys from Services & access) the plan includes. Missing or empty = every service. */
  services?: string[];
}

export function withinLimit(limit: number | null | undefined, current: number): boolean {
  return limit === undefined || limit === null || current < limit;
}

/** The storefront service a sellable catalogue product belongs to (keys match Services & access). */
/** Services with no catalogue behind them: the business sources them itself and types in the cost and the price. */
export const MANUAL_SERVICE_CATEGORY_PREFIX = 'svc:';

export const PRODUCT_SERVICE: Record<string, string> = { PACKAGE: 'holidays', EXPERIENCE: 'experiences', CRUISE: 'cruises' };

/**
 * Starting points for a plan: which services it bundles. They are only presets (no prices): an admin picks one, adjusts
 * the services and sets the price. Keys must match the services in Services & access.
 */
export const PLAN_TEMPLATES: ReadonlyArray<{ code: string; name: string; description: string; services: readonly string[] }> = [
  { code: 'TRANSPORT', name: 'Transport', description: 'Bus, cabs and self-drive for a ground-transport business', services: ['bus', 'cabs', 'self_drive'] },
  { code: 'HOLIDAYS', name: 'Holidays & experiences', description: 'Holiday packages, experiences, destinations and offers for a tour operator', services: ['holidays', 'experiences', 'destinations', 'offers', 'blog'] },
  { code: 'STAYS_FLIGHTS', name: 'Hotels & flights', description: 'Hotels and flights for a ticketing and stays desk', services: ['hotels', 'flights'] },
  { code: 'CRUISES', name: 'Cruises', description: 'Cruise sailings and the holidays around them', services: ['cruises', 'holidays', 'destinations'] },
  { code: 'FULL_SUITE', name: 'Full travel suite', description: 'Every service AnytymFly offers', services: [] },
];

// -- white-label tiers ---------------------------------------------------------------------------------------

export const TIERS = ['STARTER', 'PROFESSIONAL', 'ENTERPRISE', 'CUSTOM'] as const;
export const SUPPORT_LEVELS = ['STANDARD', 'PRIORITY', 'DEDICATED'] as const;

export interface PlanFeatures {
  branding?: boolean;
  customerManagement?: boolean;
  crm?: boolean;
  reports?: boolean;
  apiAccess?: boolean;
  support?: (typeof SUPPORT_LEVELS)[number];
  /** Free-text extra permissions an admin attaches to a plan (shown to the business, e.g. "Priority onboarding"). */
  additional?: string[];
}

/** Which plan feature switches a portal screen. A feature the plan explicitly turns off hides and blocks that screen. */
export const PLAN_FEATURE_TO_PORTAL: Record<string, string> = { branding: 'branding', crm: 'leads', customerManagement: 'customers', reports: 'commissions' };

/**
 * Starting points only: they pre-fill the shape of a plan (limits and feature set), never a price. An admin sets every
 * amount; nothing here is a default charge.
 */
export const TIER_TEMPLATES: ReadonlyArray<{ tier: (typeof TIERS)[number]; name: string; description: string; maxBranches: number | null; maxEmployees: number | null; maxDomains: number | null; features: PlanFeatures }> = [
  { tier: 'STARTER', name: 'Starter', description: 'A small agency getting its own branded website', maxBranches: 1, maxEmployees: 3, maxDomains: 1, features: { branding: true, customerManagement: true, crm: false, reports: false, apiAccess: false, support: 'STANDARD' } },
  { tier: 'PROFESSIONAL', name: 'Professional', description: 'A growing business with a team, CRM and reports', maxBranches: 5, maxEmployees: 15, maxDomains: 3, features: { branding: true, customerManagement: true, crm: true, reports: true, apiAccess: false, support: 'PRIORITY' } },
  { tier: 'ENTERPRISE', name: 'Enterprise', description: 'A large operator: unlimited branches and people, API access', maxBranches: null, maxEmployees: null, maxDomains: null, features: { branding: true, customerManagement: true, crm: true, reports: true, apiAccess: true, support: 'DEDICATED' } },
];

/**
 * What a business owes now when it moves to a dearer plan part-way through a period: the price difference for the time
 * that is left, rounded up to a whole rupee. Zero when the new plan is not dearer.
 */
export function proratedUpgrade(oldPaise: number, newPaise: number, periodStart: Date, periodEnd: Date, now: Date): number {
  const total = periodEnd.getTime() - periodStart.getTime();
  const left = Math.min(Math.max(periodEnd.getTime() - now.getTime(), 0), total);
  if (total <= 0 || newPaise <= oldPaise) return 0;
  return Math.ceil(((newPaise - oldPaise) * left) / total / 100) * 100;
}

// -- commercial payments -------------------------------------------------------------------------------------

export const COMMERCIAL_PAYMENT_TYPES = ['WHITE_LABEL_SETUP_FEE', 'WHITE_LABEL_SUBSCRIPTION', 'FRANCHISE_JOINING_FEE', 'FRANCHISE_SECURITY_DEPOSIT', 'SUBSCRIPTION_RENEWAL', 'ADDITIONAL_SERVICE_FEE'] as const;
export type CommercialPaymentType = (typeof COMMERCIAL_PAYMENT_TYPES)[number];

/** The payment type an invoice is paid under. Decided here, from the invoice, so a client can never relabel a payment. */
export function paymentTypeForInvoice(kind: string, firstSubscriptionInvoice: boolean): CommercialPaymentType | undefined {
  if (kind === 'SETUP_FEE') return 'WHITE_LABEL_SETUP_FEE';
  if (kind === 'SUBSCRIPTION') return firstSubscriptionInvoice ? 'WHITE_LABEL_SUBSCRIPTION' : 'SUBSCRIPTION_RENEWAL';
  if (kind === 'PLAN_CHANGE') return 'WHITE_LABEL_SUBSCRIPTION';
  if (kind === 'ADDITIONAL_SERVICE') return 'ADDITIONAL_SERVICE_FEE';
  return undefined;
}

/** Splits an amount that already includes GST into its taxable value and the tax (to the nearest paisa). */
export function splitInclusive(totalPaise: number, rateBps: number): { subtotalPaise: number; taxPaise: number } {
  const taxPaise = Math.round((totalPaise * rateBps) / (BPS + rateBps));
  return { subtotalPaise: totalPaise - taxPaise, taxPaise };
}
