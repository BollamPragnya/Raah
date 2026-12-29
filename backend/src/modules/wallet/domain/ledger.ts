/**
 * Double-entry ledger rules (pure).
 *
 * Every movement of value is a transaction of at least two entries whose
 * debits equal its credits. One convention for every account:
 *     balance = sum(credits) - sum(debits)
 * A customer wallet is a liability of ours (credits increase what we owe them);
 * system accounts are the other side of each movement and may go negative.
 */

export type Direction = 'DEBIT' | 'CREDIT';

export interface LedgerLine {
  accountCode: string;
  direction: Direction;
  amountPaise: number;
}

export class LedgerError extends Error {
  constructor(
    readonly code: 'UNBALANCED' | 'INVALID_AMOUNT' | 'TOO_FEW_ENTRIES' | 'OVERDRAFT' | 'SAME_ACCOUNT_BOTH_SIDES',
    message: string,
  ) {
    super(message);
  }
}

/** System accounts. Anything starting with `user:` is a customer wallet. */
export const SYSTEM = {
  GIFT_CARD_LIABILITY: 'system:gift_card_liability',
  CASH_RECEIVED: 'system:cash_received',
  PROMO_EXPENSE: 'system:promo_expense',
  WALLET_SPENT: 'system:wallet_spent',
  ADJUSTMENTS: 'system:adjustments',
} as const;

export const userAccount = (userId: string): string => `user:${userId}`;
export const isUserAccount = (code: string): boolean => code.startsWith('user:');

export function assertBalanced(lines: LedgerLine[]): void {
  if (lines.length < 2) throw new LedgerError('TOO_FEW_ENTRIES', 'A transaction needs at least two entries');
  let debit = 0;
  let credit = 0;
  for (const l of lines) {
    if (!Number.isSafeInteger(l.amountPaise) || l.amountPaise <= 0) throw new LedgerError('INVALID_AMOUNT', `Invalid amount ${l.amountPaise} on ${l.accountCode}`);
    if (l.direction === 'DEBIT') debit += l.amountPaise;
    else credit += l.amountPaise;
  }
  if (debit !== credit) throw new LedgerError('UNBALANCED', `Debits ${debit} != credits ${credit}`);
  if (debit === 0) throw new LedgerError('INVALID_AMOUNT', 'Transaction moves nothing');
}

/** Net effect on each account (credits - debits). */
export function deltas(lines: LedgerLine[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) out.set(l.accountCode, (out.get(l.accountCode) ?? 0) + (l.direction === 'CREDIT' ? l.amountPaise : -l.amountPaise));
  return out;
}

/** Customer wallets must never go below zero; system accounts may. */
export function assertNoOverdraft(current: Map<string, number>, lines: LedgerLine[]): void {
  for (const [code, delta] of deltas(lines)) {
    if (!isUserAccount(code)) continue;
    const after = (current.get(code) ?? 0) + delta;
    if (after < 0) throw new LedgerError('OVERDRAFT', `Insufficient balance on ${code}: ${current.get(code) ?? 0} + (${delta}) < 0`);
  }
}

// -- ready-made movements -------------------------------------------------------------

const move = (from: string, to: string, amountPaise: number): LedgerLine[] => [
  { accountCode: from, direction: 'DEBIT', amountPaise },
  { accountCode: to, direction: 'CREDIT', amountPaise },
];

export const entries = {
  /** Customer redeems a gift card: our gift-card liability becomes wallet balance. */
  giftCardRedeem: (userId: string, amount: number) => move(SYSTEM.GIFT_CARD_LIABILITY, userAccount(userId), amount),
  /** Gift card sold for cash. */
  giftCardIssue: (amount: number) => move(SYSTEM.CASH_RECEIVED, SYSTEM.GIFT_CARD_LIABILITY, amount),
  referralReward: (userId: string, amount: number) => move(SYSTEM.PROMO_EXPENSE, userAccount(userId), amount),
  /** Customer pays (part of) a booking from the wallet. */
  spend: (userId: string, amount: number) => move(userAccount(userId), SYSTEM.WALLET_SPENT, amount),
  /** Refund back into the wallet. */
  refund: (userId: string, amount: number) => move(SYSTEM.WALLET_SPENT, userAccount(userId), amount),
  adjustment: (userId: string, amount: number, direction: 'CREDIT' | 'DEBIT') =>
    direction === 'CREDIT' ? move(SYSTEM.ADJUSTMENTS, userAccount(userId), amount) : move(userAccount(userId), SYSTEM.ADJUSTMENTS, amount),
};

// -- gift card codes ----------------------------------------------------------------------

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** AFGC-XXXX-XXXX-XXXX from random bytes (60 bits of entropy). */
export function formatGiftCardCode(random: Uint8Array): string {
  let chars = '';
  for (let i = 0; i < 12; i++) chars += ALPHABET[random[i]! % 32];
  return `AFGC-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/** Tolerant input: case, spaces, missing dashes, and the usual O/0 I/1 L/1 mix-ups. */
export function normalizeGiftCardCode(input: string): string | undefined {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^AFGC/, '');
  const fixed = raw.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  if (!/^[0-9A-HJKMNP-TV-Z]{12}$/.test(fixed)) return undefined;
  return `AFGC-${fixed.slice(0, 4)}-${fixed.slice(4, 8)}-${fixed.slice(8, 12)}`;
}

export function generateReferralCode(random: Uint8Array): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[random[i]! % 32];
  return s;
}
