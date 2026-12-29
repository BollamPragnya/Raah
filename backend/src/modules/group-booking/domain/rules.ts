/** Pure split-pay rules. Integer paise; shares always add up to the booking total exactly. */

export const MIN_SHARE_PAISE = 10_000; // INR 100
export const MAX_MEMBERS = 20;
export const DEFAULT_WINDOW_HOURS = 24;
export const MAX_WINDOW_HOURS = 72;

/** Splits `total` into `n` shares that differ by at most one paise; the first shares take the extra paise. */
export function splitEvenly(total: number, n: number): number[] {
  if (!Number.isInteger(total) || total <= 0) throw new Error('total must be a positive integer');
  if (!Number.isInteger(n) || n < 2 || n > MAX_MEMBERS) throw new Error(`a group has 2 to ${MAX_MEMBERS} members`);
  const base = Math.floor(total / n);
  const extra = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface ShareInput {
  name: string;
  contact?: string;
  amountPaise: number;
}

/** Why a set of shares cannot be used, or undefined if it can. */
export function shareIssue(total: number, shares: ShareInput[]): string | undefined {
  if (shares.length < 2) return 'A group needs at least two people';
  if (shares.length > MAX_MEMBERS) return `A group can have at most ${MAX_MEMBERS} people`;
  if (shares.some((s) => !s.name.trim())) return 'Every person needs a name';
  if (shares.some((s) => !Number.isInteger(s.amountPaise) || s.amountPaise < MIN_SHARE_PAISE)) return `Each share must be at least INR ${MIN_SHARE_PAISE / 100}`;
  const sum = shares.reduce((a, s) => a + s.amountPaise, 0);
  if (sum !== total) return `The shares add up to INR ${(sum / 100).toFixed(2)} but the booking is INR ${(total / 100).toFixed(2)}`;
  return undefined;
}

export function progress(shares: Array<{ status: string; amountPaise: number }>): { paidShares: number; totalShares: number; paidPaise: number; totalPaise: number; percent: number } {
  const totalPaise = shares.reduce((a, s) => a + s.amountPaise, 0);
  const paid = shares.filter((s) => s.status === 'PAID');
  const paidPaise = paid.reduce((a, s) => a + s.amountPaise, 0);
  return { paidShares: paid.length, totalShares: shares.length, paidPaise, totalPaise, percent: totalPaise ? Math.floor((paidPaise / totalPaise) * 100) : 0 };
}

export const clampWindowHours = (h: number | undefined): number => Math.min(MAX_WINDOW_HOURS, Math.max(1, Math.floor(h ?? DEFAULT_WINDOW_HOURS)));

/** A member's link works only while the group is open and their share is unpaid. */
export function canPay(group: { status: string; expiresAt: Date }, share: { status: string }, now = new Date()): string | undefined {
  if (group.status === 'COMPLETE' || share.status === 'PAID') return 'This share is already paid';
  if (group.status !== 'OPEN' || share.status === 'EXPIRED' || group.expiresAt.getTime() <= now.getTime()) return 'The time to pay for this trip has run out';
  return undefined;
}
