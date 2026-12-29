/**
 * Checkout fraud scoring. Rules today, behind `RiskModel` so a trained model
 * can replace it in Phase 3 without touching callers.
 */

export interface RiskSignals {
  amountPaise: number;
  accountAgeHours?: number;
  email?: string;
  /** Country inferred from the client IP / the card BIN (ISO-3166 alpha-2). */
  ipCountry?: string;
  binCountry?: string;
  /** Name on the card/billing vs the travellers on the booking. */
  billingName?: string;
  travellerNames?: string[];
  counts: {
    bookingsByPhoneLastHour: number;
    bookingsByDeviceLastHour: number;
    bookingsByUserLastDay: number;
    distinctUsersOnDeviceLastDay: number;
    failedPaymentsByUserLastDay: number;
  };
}

export type RiskDecision = 'ALLOW' | 'REVIEW' | 'BLOCK';

export interface RiskReason {
  rule: string;
  points: number;
  detail: string;
}

export interface RiskResult {
  score: number;
  decision: RiskDecision;
  reasons: RiskReason[];
}

export interface RiskModel {
  score(signals: RiskSignals): RiskResult;
}

export const RISK_MODEL = Symbol('RISK_MODEL');

export const THRESHOLDS = { review: 50, block: 90 } as const;

const DISPOSABLE = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'trashmail.com',
  'yopmail.com',
  'sharklasers.com',
  'throwawaymail.com',
]);

export const isDisposableEmail = (email?: string): boolean => {
  const domain = email?.split('@')[1]?.toLowerCase();
  return !!domain && DISPOSABLE.has(domain);
};

const tokens = (s: string): string[] =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);

/** Token overlap between billing name and any traveller (0..1). Order-insensitive: "Rao Asha" == "Asha Rao". */
export function nameSimilarity(billing: string, travellers: string[]): number {
  const b = new Set(tokens(billing));
  if (b.size === 0 || travellers.length === 0) return 1; // nothing to compare: no signal
  return Math.max(
    ...travellers.map((t) => {
      const tt = tokens(t);
      if (tt.length === 0) return 0;
      const hits = tt.filter((x) => b.has(x)).length;
      return hits / Math.max(tt.length, b.size);
    }),
  );
}

export class RulesRiskModel implements RiskModel {
  score(s: RiskSignals): RiskResult {
    const reasons: RiskReason[] = [];
    const add = (rule: string, points: number, detail: string) => reasons.push({ rule, points, detail });

    if (s.counts.bookingsByPhoneLastHour >= 3) {
      add('VELOCITY_PHONE', 30, `${s.counts.bookingsByPhoneLastHour} bookings from this phone in the last hour`);
    }
    if (s.counts.bookingsByDeviceLastHour >= 3) {
      add('VELOCITY_DEVICE', 30, `${s.counts.bookingsByDeviceLastHour} bookings from this device in the last hour`);
    }
    if (s.counts.bookingsByUserLastDay >= 6) {
      add('VELOCITY_USER', 20, `${s.counts.bookingsByUserLastDay} bookings by this account today`);
    }
    if (s.counts.distinctUsersOnDeviceLastDay >= 3) {
      add('DEVICE_SHARED', 25, `${s.counts.distinctUsersOnDeviceLastDay} different accounts on one device`);
    }
    if (s.counts.failedPaymentsByUserLastDay >= 3) {
      add('PAYMENT_FAILURES', 20, `${s.counts.failedPaymentsByUserLastDay} failed payments today (card testing?)`);
    }
    if (s.binCountry && s.ipCountry && s.binCountry !== s.ipCountry) {
      add('BIN_IP_MISMATCH', 20, `card issued in ${s.binCountry} but request from ${s.ipCountry}`);
    }
    if (s.billingName && s.travellerNames?.length && nameSimilarity(s.billingName, s.travellerNames) < 0.34) {
      add('NAME_MISMATCH', 15, 'cardholder name matches none of the travellers');
    }
    if (isDisposableEmail(s.email)) add('DISPOSABLE_EMAIL', 15, 'disposable email domain');
    if (s.accountAgeHours !== undefined && s.accountAgeHours < 24 && s.amountPaise >= 50_000_00) {
      add('NEW_ACCOUNT_HIGH_VALUE', 20, 'high-value booking on a day-old account');
    }

    const score = Math.min(100, reasons.reduce((n, r) => n + r.points, 0));
    const decision: RiskDecision = score >= THRESHOLDS.block ? 'BLOCK' : score >= THRESHOLDS.review ? 'REVIEW' : 'ALLOW';
    return { score, decision, reasons };
  }
}
