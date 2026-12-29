/** Pure rules for payouts. */

export const PAYOUT_STATUSES = ['REQUESTED', 'APPROVED', 'PROCESSING', 'PAID', 'REJECTED', 'FAILED'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

/** Open = the money has left the wallet but has not reached the business (or come back). */
export const OPEN_STATUSES: readonly PayoutStatus[] = ['REQUESTED', 'APPROVED', 'PROCESSING'];

const NEXT: Record<PayoutStatus, readonly PayoutStatus[]> = {
  REQUESTED: ['APPROVED', 'REJECTED'],
  APPROVED: ['PROCESSING', 'PAID', 'REJECTED', 'FAILED'],
  PROCESSING: ['PAID', 'FAILED'],
  PAID: [],
  REJECTED: [],
  FAILED: [],
};
export const canMovePayout = (from: PayoutStatus, to: PayoutStatus): boolean => NEXT[from].includes(to);

export interface PayoutPolicy {
  minPaise: number;
  maxPaise: number | null;
  maxOpenRequests: number;
  requireVerifiedBank: boolean;
  dualControl: boolean;
}

/** Used until staff configure a policy. Conservative, and nothing here is a business amount. */
export const DEFAULT_POLICY: PayoutPolicy = { minPaise: 0, maxPaise: null, maxOpenRequests: 3, requireVerifiedBank: true, dualControl: true };

export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_NUMBER = /^[0-9]{9,18}$/;

/** Why a payout request is not allowed (null = fine). */
export function checkRequest(p: { amountPaise: number; payablePaise: number; openRequests: number; policy: PayoutPolicy }): string | null {
  if (!Number.isSafeInteger(p.amountPaise) || p.amountPaise <= 0) return 'Enter an amount above zero';
  if (p.amountPaise % 100 !== 0) return 'Enter the amount in whole rupees';
  if (p.amountPaise < p.policy.minPaise) return `The smallest payout is ₹${p.policy.minPaise / 100}`;
  if (p.policy.maxPaise !== null && p.amountPaise > p.policy.maxPaise) return `The largest single payout is ₹${p.policy.maxPaise / 100}`;
  if (p.openRequests >= p.policy.maxOpenRequests) return `You already have ${p.openRequests} payouts waiting. Wait for one to finish.`;
  if (p.amountPaise > p.payablePaise) return 'That is more than is available to pay out';
  return null;
}

export const maskAccount = (last4: string): string => `XXXXXX${last4}`;
