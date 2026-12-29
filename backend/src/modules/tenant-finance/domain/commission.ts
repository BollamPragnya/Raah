/** Pure rules for commission: which rule applies, what it is calculated from, and what a partial cancellation takes back. */
import { BPS } from './finance';

/** Everything a commission rule can target: catalogue products, supplier-sourced products, and services a business sources itself. */
export const COMMISSION_SERVICES = ['PACKAGE', 'EXPERIENCE', 'CRUISE', 'FLIGHT', 'HOTEL', 'bus', 'cabs', 'self_drive'] as const;

export const COMMISSION_BASES = ['PARTNER_PRICE', 'CUSTOMER_PRICE', 'MARGIN'] as const;
export type CommissionBasis = (typeof COMMISSION_BASES)[number];

export const COMMISSION_LIFECYCLE = ['BOOKING_CREATED', 'PAYMENT_PENDING', 'PAYMENT_CONFIRMED', 'TRIP_COMPLETED', 'COMMISSION_PENDING', 'COMMISSION_AVAILABLE', 'PAYOUT_REQUESTED', 'PAYOUT_COMPLETED', 'CANCELLED', 'REVERSED'] as const;
export type CommissionLifecycle = (typeof COMMISSION_LIFECYCLE)[number];

/** Forward-only, so a replayed or late event can never move a commission backwards. Terminal states never move. */
const ORDER: Record<CommissionLifecycle, number> = {
  BOOKING_CREATED: 0, PAYMENT_PENDING: 1, PAYMENT_CONFIRMED: 2, TRIP_COMPLETED: 3, COMMISSION_PENDING: 4, COMMISSION_AVAILABLE: 5, PAYOUT_REQUESTED: 6, PAYOUT_COMPLETED: 7, CANCELLED: 99, REVERSED: 99,
};
export function canAdvance(from: CommissionLifecycle, to: CommissionLifecycle): boolean {
  if (from === 'CANCELLED' || from === 'REVERSED') return false;
  if (to === 'CANCELLED' || to === 'REVERSED') return true;
  return ORDER[to] > ORDER[from];
}

export interface RuleLike {
  id: string;
  tenantId: string | null;
  service: string | null;
  kind: 'PERCENT' | 'FIXED';
  valueBps: number | null;
  fixedPaise: number | null;
  basis: CommissionBasis;
  settlementDelayDays: number | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  active: boolean;
}

/** A business's own rule beats the default; a service-specific rule beats "any service"; the newest start date breaks ties. */
export function selectCommissionRule<T extends RuleLike>(rules: T[], q: { tenantId: string; service: string; at: Date }): T | undefined {
  const score = (r: T) => (r.tenantId === q.tenantId ? 2 : 0) + (r.service === q.service ? 1 : 0);
  return rules
    .filter((r) => r.active && (r.tenantId === null || r.tenantId === q.tenantId) && (r.service === null || r.service === q.service) && r.effectiveFrom <= q.at && (r.effectiveTo === null || r.effectiveTo > q.at))
    .sort((a, b) => score(b) - score(a) || b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];
}

export function eligibleAmount(basis: CommissionBasis, basePaise: number, sellingPaise: number): number {
  return basis === 'CUSTOMER_PRICE' ? sellingPaise : basis === 'MARGIN' ? Math.max(sellingPaise - basePaise, 0) : basePaise;
}

export function commissionFrom(rule: { kind: 'PERCENT' | 'FIXED'; valueBps?: number | null; fixedPaise?: number | null }, eligiblePaise: number): number {
  if (rule.kind === 'FIXED') return rule.fixedPaise ?? 0;
  return Math.round((eligiblePaise * (rule.valueBps ?? 0)) / BPS);
}

export interface PartialCancel {
  /** What the commission was worth when booked. */
  earningPaise: number;
  /** Earlier partial cancellations (zero or negative). */
  priorAdjustmentPaise: number;
  /** The whole booking, and the part being cancelled, on the booking's own line values (travellers and items can differ in price). */
  bookingValuePaise: number;
  cancelledValuePaise: number;
  /** What the customer had paid for the cancelled part, and what is being returned of it. The rest is a cancellation fee. */
  paidSlicePaise: number;
  refundPaise: number;
}

export interface PartialCancelResult {
  /** Share of the booking cancelled, in basis points. */
  valueBps: number;
  /** Share of the cancelled part's payment that is refunded, in basis points. */
  refundedBps: number;
  /** Zero or negative: commission taken back. */
  deltaPaise: number;
}

/**
 * Commission given up for a partial cancellation = the commission of the cancelled part x the share of it that is refunded.
 * The cancelled part is measured on the booking's actual line values, never by counting travellers; a cancellation fee the
 * business keeps keeps its matching share of commission. Can never take back more than is left.
 */
export function partialCancelAdjustment(p: PartialCancel): PartialCancelResult {
  const clamp = (n: number) => Math.min(Math.max(Math.round(n), 0), BPS);
  const valueBps = p.bookingValuePaise > 0 ? clamp((p.cancelledValuePaise * BPS) / p.bookingValuePaise) : 0;
  const refundedBps = p.paidSlicePaise > 0 ? clamp((Math.min(p.refundPaise, p.paidSlicePaise) * BPS) / p.paidSlicePaise) : BPS;
  const raw = Math.round((p.earningPaise * valueBps * refundedBps) / (BPS * BPS));
  const left = Math.max(p.earningPaise + p.priorAdjustmentPaise, 0);
  return { valueBps, refundedBps, deltaPaise: 0 - Math.min(raw, left) };
}
