/** Pure payout rules: settlement grouping, batch numbering and the ledger lines for what we owe a partner. */

export interface PayableRow {
  id: string;
  partnerId: string;
  netPaise: number;
}

export interface PartnerPayoutState {
  active: boolean;
  hasBank: boolean;
}

export interface Group {
  partnerId: string;
  payableIds: string[];
  totalPaise: number;
}

/**
 * One settlement per partner. A partner that is not active, or has no bank details, is held back
 * (their payables stay ACCRUED and are picked up by a later batch) rather than paid into the void.
 */
export function groupForSettlement(payables: PayableRow[], partners: Map<string, PartnerPayoutState>): { groups: Group[]; held: Array<{ partnerId: string; reason: string; totalPaise: number }> } {
  const by = new Map<string, PayableRow[]>();
  for (const p of payables) by.set(p.partnerId, [...(by.get(p.partnerId) ?? []), p]);
  const groups: Group[] = [];
  const held: Array<{ partnerId: string; reason: string; totalPaise: number }> = [];
  for (const [partnerId, rows] of by) {
    const total = rows.reduce((a, r) => a + r.netPaise, 0);
    const st = partners.get(partnerId);
    if (!st || !st.active) held.push({ partnerId, reason: 'Partner account is not active', totalPaise: total });
    else if (!st.hasBank) held.push({ partnerId, reason: 'No bank details on file', totalPaise: total });
    else if (total <= 0) held.push({ partnerId, reason: 'Nothing payable', totalPaise: total });
    else groups.push({ partnerId, payableIds: rows.map((r) => r.id), totalPaise: total });
  }
  return { groups, held };
}

export const partnerAccount = (partnerId: string): string => `partner:${partnerId}`;
export const PAYOUT_ACCOUNTS = { PARTNER_COST: 'system:partner_cost', BANK_PAYOUTS: 'system:bank_payouts' } as const;

/** What we owe a partner for a completed item: cost recognised, liability to the partner created. */
export const accrueLines = (partnerId: string, netPaise: number) => [
  { accountCode: PAYOUT_ACCOUNTS.PARTNER_COST, direction: 'DEBIT' as const, amountPaise: netPaise },
  { accountCode: partnerAccount(partnerId), direction: 'CREDIT' as const, amountPaise: netPaise },
];

/** Paying a settlement clears the liability. */
export const payoutLines = (partnerId: string, totalPaise: number) => [
  { accountCode: partnerAccount(partnerId), direction: 'DEBIT' as const, amountPaise: totalPaise },
  { accountCode: PAYOUT_ACCOUNTS.BANK_PAYOUTS, direction: 'CREDIT' as const, amountPaise: totalPaise },
];

/** The Monday-to-Sunday week before `now` (UTC), inclusive. */
export function previousWeek(now: Date): { start: Date; end: Date } {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const sinceMonday = (today.getUTCDay() + 6) % 7;
  const end = new Date(today.getTime() - (sinceMonday + 1) * 86_400_000);
  return { start: new Date(end.getTime() - 6 * 86_400_000), end };
}

export const batchNumber = (end: Date, seq: number): string => `SB-${end.toISOString().slice(0, 10).replace(/-/g, '')}-${String(seq).padStart(2, '0')}`;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const inr = (paise: number): string => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface StatementData {
  number: string;
  partner: { name: string; legalName: string; gstin?: string | null };
  periodStart: string;
  periodEnd: string;
  rows: Array<{ bookingRef: string; item: string; grossPaise: number; commissionPaise: number; netPaise: number }>;
}

/** The statement the partner downloads: every booking item, our commission, and what is paid. */
export function statementHtml(d: StatementData): string {
  const gross = d.rows.reduce((a, r) => a + r.grossPaise, 0);
  const comm = d.rows.reduce((a, r) => a + r.commissionPaise, 0);
  const net = d.rows.reduce((a, r) => a + r.netPaise, 0);
  const body = d.rows.map((r) => `<tr><td>${esc(r.bookingRef)}</td><td>${esc(r.item)}</td><td class="n">${inr(r.grossPaise)}</td><td class="n">${inr(r.commissionPaise)}</td><td class="n">${inr(r.netPaise)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Settlement ${esc(d.number)}</title><style>body{font:14px system-ui,sans-serif;margin:32px;color:#0f2233}table{border-collapse:collapse;width:100%;margin-top:16px}th,td{border-bottom:1px solid #dde7ee;padding:8px;text-align:left}.n{text-align:right}tfoot td{font-weight:700}h1{margin:0}</style></head><body><h1>Settlement statement ${esc(d.number)}</h1><p>${esc(d.partner.legalName)}${d.partner.gstin ? ` · GSTIN ${esc(d.partner.gstin)}` : ''}<br>Period ${esc(d.periodStart)} to ${esc(d.periodEnd)}</p><table><thead><tr><th>Booking</th><th>Item</th><th class="n">Sale</th><th class="n">Commission</th><th class="n">Payable</th></tr></thead><tbody>${body}</tbody><tfoot><tr><td colspan="2">Total</td><td class="n">${inr(gross)}</td><td class="n">${inr(comm)}</td><td class="n">${inr(net)}</td></tr></tfoot></table></body></html>`;
}
