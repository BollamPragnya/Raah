/** Pure agent-wallet rules. The wallet may dip below zero, but never past -creditLimit. Integer paise throughout. */

export interface WalletState {
  balancePaise: number;
  creditLimitPaise: number;
}

/** What the agent can still spend: their balance plus unused credit (never negative). */
export const availablePaise = (w: WalletState): number => Math.max(0, w.balancePaise + w.creditLimitPaise);

/** How far into credit the wallet is (0 while it holds money of its own). */
export const creditUsedPaise = (w: WalletState): number => Math.max(0, -w.balancePaise);

export const canSpend = (w: WalletState, amountPaise: number): boolean => Number.isSafeInteger(amountPaise) && amountPaise > 0 && w.balancePaise - amountPaise >= -w.creditLimitPaise;

export type LedgerType = 'TOPUP' | 'BOOKING' | 'REFUND' | 'ADJUSTMENT';

/** Idempotency keys: the same booking or refund can only ever post once. */
export const bookingReference = (bookingId: string): string => `booking:${bookingId}`;
export const refundReference = (refundId: string): string => `refund:${refundId}`;

/** A refund returns at most what the booking took out of the wallet, across all of its refunds. */
export function refundableBack(spentPaise: number, alreadyReturnedPaise: number, refundPaise: number): number {
  return Math.max(0, Math.min(refundPaise, spentPaise - alreadyReturnedPaise));
}
