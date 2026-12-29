/**
 * Cancellation refunds for catalogue products (packages, experiences, stays).
 * Flights and hotels are priced by the supplier's own fare rules instead
 */

export interface RefundTier {
  /** Applies when the trip starts at least this many days away. */
  minDaysBefore: number;
  /** Share of the amount paid that is refunded, in basis points. */
  refundBps: number;
}

export const DEFAULT_CANCELLATION_TIERS: readonly RefundTier[] = [
  { minDaysBefore: 30, refundBps: 9000 },
  { minDaysBefore: 15, refundBps: 7000 },
  { minDaysBefore: 7, refundBps: 5000 },
  { minDaysBefore: 0, refundBps: 0 },
];

/** Whole days between `now` and the trip start (floor); negative once it has started. */
export function daysBefore(tripStart: Date, now: Date): number {
  return Math.floor((tripStart.getTime() - now.getTime()) / 86_400_000);
}

export function refundBpsFor(days: number, tiers: readonly RefundTier[] = DEFAULT_CANCELLATION_TIERS): number {
  const sorted = [...tiers].sort((a, b) => b.minDaysBefore - a.minDaysBefore);
  return sorted.find((t) => days >= t.minDaysBefore)?.refundBps ?? 0;
}

export interface RefundResult {
  refundPaise: number;
  feePaise: number;
  refundBps: number;
}

/** Refund for `paidPaise` when the trip starts in `days` days. */
export function computeRefund(paidPaise: number, days: number, tiers: readonly RefundTier[] = DEFAULT_CANCELLATION_TIERS): RefundResult {
  const refundBps = refundBpsFor(days, tiers);
  const refundPaise = Math.min(paidPaise, Math.floor((paidPaise * refundBps) / 10_000));
  return { refundPaise, feePaise: paidPaise - refundPaise, refundBps };
}

/**
 * One traveller's slice of a per-person item. The remainder paise go to the
 * first travellers so the shares always sum to the item's total.
 */
export function travellerShare(itemPaidPaise: number, activeTravellers: number, position: number): number {
  if (activeTravellers <= 0) return 0;
  const base = Math.floor(itemPaidPaise / activeTravellers);
  const remainder = itemPaidPaise - base * activeTravellers;
  return base + (position < remainder ? 1 : 0);
}

/**
 * Splits a booking total across its items by weight so that item totals add up
 * to the booking total exactly (largest remainder).
 */
export function allocateTotals(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (weights.length === 0) return [];
  if (sum <= 0) {
    const out = weights.map(() => 0);
    out[0] = total;
    return out;
  }
  const exact = weights.map((w) => (total * w) / sum);
  const floors = exact.map(Math.floor);
  let rest = total - floors.reduce((s, f) => s + f, 0);
  const order = exact.map((e, i) => ({ i, f: e - Math.floor(e) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (const { i } of order) {
    if (rest-- <= 0) break;
    floors[i]! += 1;
  }
  return floors;
}
