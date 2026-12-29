import { SettlementEntry } from './gateway';

export interface OurPayment {
  gatewayPaymentId: string;
  /** What the gateway captured, in minor units of `currency` (INR paise unless the customer paid in another currency). */
  amountPaise: number;
  orderId: string;
  /** Currency the customer was charged in. Missing means INR. */
  currency?: string;
  /** The INR value of a foreign-currency charge at the rate locked when the order opened. */
  basePaise?: number;
}

export interface OurRefund {
  gatewayRefundId?: string | null;
  gatewayPaymentId?: string | null;
  /** Sent to the gateway, in minor units of `currency`. */
  amountPaise: number;
  currency?: string;
  refundId: string;
}

export type MismatchKind =
  | 'UNKNOWN_PAYMENT'
  | 'AMOUNT_DIFFERS'
  | 'CURRENCY_DIFFERS'
  | 'UNKNOWN_REFUND'
  | 'REFUND_AMOUNT_DIFFERS'
  | 'DUPLICATE_IN_REPORT'
  | 'UNREADABLE_ROW';

export interface Mismatch {
  kind: MismatchKind;
  gatewayPaymentId?: string;
  gatewayOrderId?: string;
  currency?: string;
  expectedPaise?: number;
  reportedPaise: number;
  /** Line in the uploaded file, when the report came from a file. */
  row?: number;
  settlementRef?: string;
  note: string;
}

export interface MatchedLine {
  type: 'PAYMENT' | 'REFUND';
  gatewayPaymentId?: string;
  currency: string;
  amountPaise: number;
  feePaise: number;
  row?: number;
  /** Set when a foreign-currency payment was settled in INR: the report's INR figure was within the FX tolerance of our locked-rate value. */
  fxVariancePaise?: number;
}

export interface CurrencyTotals {
  grossPaise: number;
  feesPaise: number;
  netPaise: number;
  matched: number;
}

export interface ReconciliationResult {
  /** INR totals (the money that reaches the bank). Other currencies are in byCurrency. */
  grossPaise: number;
  feesPaise: number;
  netPaise: number;
  matched: number;
  mismatches: Mismatch[];
  matchedLines: MatchedLine[];
  byCurrency: Record<string, CurrencyTotals>;
  /** Foreign-currency payments the gateway settled in INR, matched within the FX tolerance. */
  fxVariances: number;
}

/** INR figures for a foreign-currency payment may differ from our locked-rate value by this much (gateways convert at their own rate). */
export const FX_TOLERANCE_BPS = 300;
const FX_TOLERANCE_MIN_PAISE = 100;

/**
 * Compares the gateway's settlement report with our ledger. Every line in the
 * report must correspond to something we recorded, for the amount we recorded,
 * in the currency we charged. (The reverse - our payments missing from the
 * report - is normal settlement lag, so it is not flagged here.)
 */
export function reconcile(entries: SettlementEntry[], payments: OurPayment[], refunds: OurRefund[]): ReconciliationResult {
  const byPayment = new Map(payments.map((p) => [p.gatewayPaymentId, p]));
  const refundByPayment = new Map<string, OurRefund[]>();
  for (const r of refunds) {
    if (!r.gatewayPaymentId) continue;
    refundByPayment.set(r.gatewayPaymentId, [...(refundByPayment.get(r.gatewayPaymentId) ?? []), r]);
  }

  const mismatches: Mismatch[] = [];
  const matchedLines: MatchedLine[] = [];
  const byCurrency: Record<string, CurrencyTotals> = {};
  const seen = new Set<string>();
  let fxVariances = 0;

  const totals = (c: string) => (byCurrency[c] ??= { grossPaise: 0, feesPaise: 0, netPaise: 0, matched: 0 });
  const book = (line: MatchedLine, sign: 1 | -1) => {
    const t = totals(line.currency);
    t.matched++;
    t.grossPaise += sign * line.amountPaise;
    t.feesPaise += line.feePaise;
    t.netPaise = t.grossPaise - t.feesPaise;
    matchedLines.push(line);
  };
  const flag = (m: Mismatch, e: SettlementEntry) => mismatches.push({ gatewayOrderId: e.gatewayOrderId, settlementRef: e.settlementRef, row: e.row, ...m });

  for (const e of entries) {
    const currency = (e.currency ?? 'INR').toUpperCase();
    const key = `${e.type}:${e.gatewayPaymentId ?? e.gatewayOrderId}:${currency}:${e.amountPaise}`;
    if (seen.has(key)) {
      flag({ kind: 'DUPLICATE_IN_REPORT', gatewayPaymentId: e.gatewayPaymentId, currency, reportedPaise: e.amountPaise, note: 'Same line appears twice in the settlement report' }, e);
      continue;
    }
    seen.add(key);

    if (e.type === 'PAYMENT') {
      const ours = e.gatewayPaymentId ? byPayment.get(e.gatewayPaymentId) : undefined;
      const charged = (ours?.currency ?? 'INR').toUpperCase();
      if (!ours) {
        flag({ kind: 'UNKNOWN_PAYMENT', gatewayPaymentId: e.gatewayPaymentId, currency, reportedPaise: e.amountPaise, note: 'Gateway settled a payment we have no record of' }, e);
      } else if (currency === charged) {
        if (ours.amountPaise !== e.amountPaise) {
          flag({ kind: 'AMOUNT_DIFFERS', gatewayPaymentId: e.gatewayPaymentId, currency, expectedPaise: ours.amountPaise, reportedPaise: e.amountPaise, note: 'Settled amount differs from the amount we captured' }, e);
        } else book({ type: 'PAYMENT', gatewayPaymentId: e.gatewayPaymentId, currency, amountPaise: e.amountPaise, feePaise: e.feePaise, row: e.row }, 1);
      } else if (currency === 'INR' && ours.basePaise) {
        // The customer paid in a foreign currency and the gateway settled it in rupees at its own rate.
        const variance = e.amountPaise - ours.basePaise;
        if (Math.abs(variance) <= Math.max(FX_TOLERANCE_MIN_PAISE, Math.floor((ours.basePaise * FX_TOLERANCE_BPS) / 10_000))) {
          fxVariances++;
          book({ type: 'PAYMENT', gatewayPaymentId: e.gatewayPaymentId, currency: 'INR', amountPaise: e.amountPaise, feePaise: e.feePaise, row: e.row, fxVariancePaise: variance }, 1);
        } else {
          flag({ kind: 'AMOUNT_DIFFERS', gatewayPaymentId: e.gatewayPaymentId, currency, expectedPaise: ours.basePaise, reportedPaise: e.amountPaise, note: `Settled in INR ${(variance / 100).toFixed(2)} away from the ${charged} charge at the rate locked for the order` }, e);
        }
      } else {
        flag({ kind: 'CURRENCY_DIFFERS', gatewayPaymentId: e.gatewayPaymentId, currency, expectedPaise: ours.amountPaise, reportedPaise: e.amountPaise, note: `Settled in ${currency} but the customer was charged in ${charged}` }, e);
      }
    } else {
      const candidates = e.gatewayPaymentId ? (refundByPayment.get(e.gatewayPaymentId) ?? []) : [];
      const sameCurrency = candidates.filter((r) => (r.currency ?? 'INR').toUpperCase() === currency);
      const exact = sameCurrency.find((r) => r.amountPaise === e.amountPaise);
      if (exact) book({ type: 'REFUND', gatewayPaymentId: e.gatewayPaymentId, currency, amountPaise: e.amountPaise, feePaise: e.feePaise, row: e.row }, -1);
      else if (sameCurrency.length) {
        flag({ kind: 'REFUND_AMOUNT_DIFFERS', gatewayPaymentId: e.gatewayPaymentId, currency, expectedPaise: sameCurrency[0]!.amountPaise, reportedPaise: e.amountPaise, note: 'Refund amount differs from what we sent' }, e);
      } else if (candidates.length) {
        flag({ kind: 'CURRENCY_DIFFERS', gatewayPaymentId: e.gatewayPaymentId, currency, expectedPaise: candidates[0]!.amountPaise, reportedPaise: e.amountPaise, note: `Refund reported in ${currency} but we refunded in ${(candidates[0]!.currency ?? 'INR').toUpperCase()}` }, e);
      } else {
        flag({ kind: 'UNKNOWN_REFUND', gatewayPaymentId: e.gatewayPaymentId, currency, reportedPaise: e.amountPaise, note: 'Gateway reports a refund we did not issue' }, e);
      }
    }
  }
  const inr = byCurrency.INR ?? { grossPaise: 0, feesPaise: 0, netPaise: 0, matched: 0 };
  return {
    grossPaise: inr.grossPaise,
    feesPaise: inr.feesPaise,
    netPaise: inr.netPaise,
    matched: matchedLines.length,
    mismatches,
    matchedLines,
    byCurrency,
    fxVariances,
  };
}
