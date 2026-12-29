import { SettlementEntry } from './gateway';

/**
 * Settlement reports are what finance downloads from the Razorpay / Cashfree dashboards. Both are CSV, both put
 * amounts in major units (rupees, dollars) with decimals, and both name their columns a little differently between
 * report versions. This reads the columns by name (case and punctuation ignored, a few aliases each) and turns every
 * line into a SettlementEntry in minor units; lines it cannot read are returned as errors, never silently dropped.
 */

export type ReportGateway = 'razorpay' | 'cashfree';

export interface ReportParseError {
  /** 1-based line in the file (the header is line 1). */
  row: number;
  message: string;
}

export interface ParsedReport {
  entries: SettlementEntry[];
  /** Lines that are not payments or refunds (settlement totals, adjustments, transfers). */
  skipped: number;
  errors: ReportParseError[];
}

const ZERO_DECIMAL = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX']);
const THREE_DECIMAL = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND']);

const digitsOf = (currency: string): number => (ZERO_DECIMAL.has(currency) ? 0 : THREE_DECIMAL.has(currency) ? 3 : 2);

/** "1,234.50" -> 123450 (minor units for a 2-digit currency). Exact decimal arithmetic, no floating point. */
export function toMinor(raw: string, currency = 'INR'): number | undefined {
  const text = raw.trim().replace(/[₹$€£]/g, '').replace(/,/g, '');
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return undefined;
  const digits = digitsOf(currency);
  const frac = (m[3] ?? '').padEnd(digits, '0');
  if (frac.length > digits && /[1-9]/.test(frac.slice(digits))) return undefined; // more precision than the currency has
  const value = Number(m[2]) * 10 ** digits + (digits ? Number(frac.slice(0, digits)) : 0);
  return m[1] ? -value : value;
}

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes, BOM, CRLF. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (h: string): string => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function table(csv: string): { header: string[]; lines: Array<{ row: number; cells: Map<string, string> }> } {
  const rows = parseCsv(csv);
  if (rows.length === 0) return { header: [], lines: [] };
  const header = rows[0]!.map(norm);
  return {
    header,
    lines: rows.slice(1).map((r, i) => ({ row: i + 2, cells: new Map(header.map((h, c) => [h, (r[c] ?? '').trim()])) })),
  };
}

const pick = (cells: Map<string, string>, names: string[]): string | undefined => {
  for (const n of names) {
    const v = cells.get(n);
    if (v !== undefined && v !== '') return v;
  }
  return undefined;
};

const need = (header: string[], names: string[], what: string): string | undefined => (names.some((n) => header.includes(n)) ? undefined : `Missing a "${what}" column`);

const iso = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  const asNumber = /^\d{10}$/.test(raw) ? new Date(Number(raw) * 1000) : new Date(raw.includes('T') || !raw.includes(' ') ? raw : raw.replace(' ', 'T'));
  return Number.isNaN(asNumber.getTime()) ? undefined : asNumber.toISOString();
};

function parseWith(
  csv: string,
  cfg: {
    required: Array<[string[], string]>;
    type: string[];
    isRefund: (t: string) => boolean;
    isPayment: (t: string) => boolean;
    paymentId: string[];
    refundPaymentId: string[];
    orderId: string[];
    amount: string[];
    fee: string[][];
    settlement: string[];
    settledAt: string[];
    createdAt: string[];
    currency: string[];
  },
): ParsedReport {
  const { header, lines } = table(csv);
  const out: ParsedReport = { entries: [], skipped: 0, errors: [] };
  if (header.length === 0) {
    out.errors.push({ row: 1, message: 'The file is empty' });
    return out;
  }
  for (const [names, what] of cfg.required) {
    const missing = need(header, names, what);
    if (missing) {
      out.errors.push({ row: 1, message: missing });
    }
  }
  if (out.errors.length) return out;

  for (const { row, cells } of lines) {
    const type = (pick(cells, cfg.type) ?? '').toLowerCase();
    const refund = cfg.isRefund(type);
    if (!refund && !cfg.isPayment(type)) {
      out.skipped++;
      continue;
    }
    const currency = (pick(cells, cfg.currency) ?? 'INR').toUpperCase();
    const amountRaw = pick(cells, cfg.amount);
    const amount = amountRaw === undefined ? undefined : toMinor(amountRaw, currency);
    if (amount === undefined) {
      out.errors.push({ row, message: amountRaw === undefined ? 'No amount on this line' : `Cannot read the amount "${amountRaw}"` });
      continue;
    }
    let fee = 0;
    for (const group of cfg.fee) {
      const v = pick(cells, group);
      if (v !== undefined) fee += toMinor(v, currency) ?? 0;
    }
    const paymentId = refund ? (pick(cells, cfg.refundPaymentId) ?? undefined) : pick(cells, cfg.paymentId);
    const orderId = pick(cells, cfg.orderId);
    if (!paymentId && !orderId) {
      out.errors.push({ row, message: 'No payment id or order id on this line' });
      continue;
    }
    out.entries.push({
      gatewayPaymentId: paymentId,
      gatewayOrderId: orderId,
      type: refund ? 'REFUND' : 'PAYMENT',
      amountPaise: Math.abs(amount),
      feePaise: Math.abs(fee),
      currency,
      settlementRef: pick(cells, cfg.settlement) ?? 'unsettled',
      settledAt: iso(pick(cells, cfg.settledAt)),
      createdAt: iso(pick(cells, cfg.createdAt)),
      row,
    });
  }
  return out;
}

/** Razorpay "Settlement reconciliation" / "Combined settlement" report. */
export function parseRazorpayReport(csv: string): ParsedReport {
  return parseWith(csv, {
    required: [
      [['entity_id', 'payment_id'], 'entity_id'],
      [['type'], 'type'],
      [['amount', 'credit', 'debit'], 'amount'],
    ],
    type: ['type'],
    isRefund: (t) => t === 'refund',
    isPayment: (t) => t === 'payment',
    paymentId: ['entity_id', 'payment_id'],
    // On a refund line entity_id is the refund; the payment it belongs to is in payment_id.
    refundPaymentId: ['payment_id'],
    orderId: ['order_id'],
    amount: ['amount', 'credit', 'debit'],
    fee: [['fee'], ['tax']],
    settlement: ['settlement_id', 'utr', 'settlement_utr'],
    settledAt: ['settled_at'],
    createdAt: ['created_at'],
    currency: ['currency', 'payment_currency'],
  });
}

/** Cashfree PG "Settlement reconciliation" report. */
export function parseCashfreeReport(csv: string): ParsedReport {
  return parseWith(csv, {
    required: [
      [['cf_payment_id', 'payment_id', 'transaction_id', 'reference_id', 'cf_reference_id', 'order_id'], 'payment or order id'],
      [['event_type', 'type', 'transaction_type'], 'event type'],
      [['event_amount', 'amount', 'payment_amount', 'order_amount'], 'amount'],
    ],
    type: ['event_type', 'type', 'transaction_type'],
    isRefund: (t) => /refund/.test(t),
    isPayment: (t) => /payment|sale|capture|collection/.test(t) && !/refund/.test(t),
    paymentId: ['cf_payment_id', 'payment_id', 'transaction_id', 'reference_id', 'cf_reference_id'],
    refundPaymentId: ['cf_payment_id', 'payment_id', 'transaction_id', 'reference_id', 'cf_reference_id'],
    orderId: ['order_id'],
    amount: ['event_amount', 'amount', 'payment_amount', 'order_amount'],
    fee: [['service_charge', 'total_fee', 'fee'], ['service_tax', 'tax']],
    settlement: ['settlement_utr', 'utr', 'cf_settlement_id', 'settlement_id'],
    settledAt: ['settlement_date', 'settled_at', 'event_settlement_date'],
    createdAt: ['event_time', 'payment_time', 'created_at', 'transaction_date'],
    currency: ['order_currency', 'payment_currency', 'currency'],
  });
}

export function parseReport(gateway: ReportGateway, csv: string): ParsedReport {
  return gateway === 'razorpay' ? parseRazorpayReport(csv) : parseCashfreeReport(csv);
}
