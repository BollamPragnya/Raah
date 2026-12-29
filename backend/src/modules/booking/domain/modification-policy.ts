/**
 * Pricing rules for changing a confirmed booking (date, travellers).
 *
 * A change is settled as ONE net amount: the price difference between the new
 * and the old itinerary, plus a change fee when the date moves close to
 * departure. Positive net is collected from the customer, negative net is
 * refunded, and the fee is never refunded.
 */

export type ModificationKind = 'CHANGE_DATE' | 'ADD_TRAVELLER' | 'CHANGE_ITEMS';

export interface ChangeFeeTier {
  /** Applies when the trip starts at least this many days away. */
  minDaysBefore: number;
  /** Fee as a share of the amount already booked, in basis points. */
  feeBps: number;
}

/** Inside the last tier a date cannot be moved at all: the supplier is already committed. */
export const DATE_CHANGE_FEE_TIERS: readonly ChangeFeeTier[] = [
  { minDaysBefore: 30, feeBps: 0 },
  { minDaysBefore: 15, feeBps: 500 },
  { minDaysBefore: 7, feeBps: 1000 },
];

export interface DateChangeFee {
  allowed: boolean;
  feePaise: number;
  feeBps: number;
}

export function dateChangeFee(daysBeforeTrip: number, bookedPaise: number, tiers: readonly ChangeFeeTier[] = DATE_CHANGE_FEE_TIERS): DateChangeFee {
  const sorted = [...tiers].sort((a, b) => b.minDaysBefore - a.minDaysBefore);
  const tier = sorted.find((t) => daysBeforeTrip >= t.minDaysBefore);
  if (!tier) return { allowed: false, feePaise: 0, feeBps: 0 };
  return { allowed: true, feePaise: Math.floor((bookedPaise * tier.feeBps) / 10_000), feeBps: tier.feeBps };
}

export interface Settlement {
  /** New itinerary price minus the old one (may be negative). */
  diffPaise: number;
  feePaise: number;
  /** diffPaise + feePaise: what the customer owes (positive) or is owed (negative). */
  netPaise: number;
  action: 'PAY' | 'REFUND' | 'NONE';
  payPaise: number;
  refundPaise: number;
}

export function settleModification(oldTotalPaise: number, newTotalPaise: number, feePaise: number): Settlement {
  const diffPaise = newTotalPaise - oldTotalPaise;
  const netPaise = diffPaise + feePaise;
  return {
    diffPaise,
    feePaise,
    netPaise,
    action: netPaise > 0 ? 'PAY' : netPaise < 0 ? 'REFUND' : 'NONE',
    payPaise: Math.max(0, netPaise),
    refundPaise: Math.max(0, -netPaise),
  };
}
