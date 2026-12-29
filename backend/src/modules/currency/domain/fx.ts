import { minorDigits } from './currencies';

export interface LockedCharge {
  currency: string;
  /** Amount charged at the gateway, in the currency's minor units. */
  amountMinor: number;
  /** Foreign major units per 1 INR, margin included. Locked when the order is opened. */
  rate: number;
  /** What this covers in INR paise: the booking-side amount and the basis for refunds. */
  basePaise: number;
}

/** INR paise to minor units of `currency` at `rate` (foreign major per INR major). */
export function convertPaise(paise: number, rate: number, currency: string): number {
  return Math.round((paise / 100) * rate * 10 ** minorDigits(currency));
}

/** The margin makes the customer pay slightly more foreign currency than the mid-market rate. */
export const withMargin = (midRate: number, marginBps: number): number => midRate * (1 + marginBps / 10_000);

/**
 * A refund of `refundPaise` out of an order that covered `charge.basePaise`, expressed in the charged currency.
 * A full refund returns exactly what was charged; partial ones are pro-rata.
 */
export function refundMinor(charge: LockedCharge, refundPaise: number): number {
  if (refundPaise >= charge.basePaise) return charge.amountMinor;
  return Math.round((charge.amountMinor * refundPaise) / charge.basePaise);
}
