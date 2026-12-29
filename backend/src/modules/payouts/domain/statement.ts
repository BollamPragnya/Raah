import { fit, PAGE, PdfLine, renderPdf } from './simple-pdf';

/** Partner statements are monthly, by the Indian calendar month the payable accrued in. */
const IST_OFFSET_MS = 330 * 60_000;

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const monthOf = (d: Date): string => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7);

/** The instants a month starts and ends (end is exclusive), in IST. */
export function monthRange(month: string): { start: Date; end: Date } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const start = new Date(Date.UTC(y, m - 1, 1) - IST_OFFSET_MS);
  const end = new Date(Date.UTC(y, m, 1) - IST_OFFSET_MS);
  return { start, end };
}

export interface StatementRow {
  bookingRef: string;
  item: string;
  accruedAt: Date;
  grossPaise: number;
  commissionPaise: number;
  netPaise: number;
  /** ACCRUED (owed), BATCHED (in a payout run) or PAID. */
  status: string;
}

export interface StatementTotals {
  items: number;
  grossPaise: number;
  commissionPaise: number;
  netPaise: number;
  /** Of the net, what has already been paid out. */
  paidPaise: number;
  /** Of the net, what is still owed. */
  owedPaise: number;
}

export function totalsOf(rows: Array<Pick<StatementRow, 'grossPaise' | 'commissionPaise' | 'netPaise' | 'status'>>): StatementTotals {
  const t: StatementTotals = { items: rows.length, grossPaise: 0, commissionPaise: 0, netPaise: 0, paidPaise: 0, owedPaise: 0 };
  for (const r of rows) {
    t.grossPaise += r.grossPaise;
    t.commissionPaise += r.commissionPaise;
    t.netPaise += r.netPaise;
    if (r.status === 'PAID') t.paidPaise += r.netPaise;
    else t.owedPaise += r.netPaise;
  }
  return t;
}

/** "INR 12,34,567.89" with Indian digit grouping. Plain ASCII so the built-in PDF fonts can print it. */
export function inr(paise: number): string {
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const s = String(rupees);
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${neg ? '-' : ''}INR ${grouped}.${frac}`;
}

export interface StatementDoc {
  partner: { name: string; legalName: string; gstin?: string | null };
  month: string;
  rows: StatementRow[];
  totals: StatementTotals;
  /** Shown in the footer; the caller passes it so the same statement renders to the same bytes. */
  generatedOn: string;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthLabel = (month: string): string => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

const COL = { ref: PAGE.margin, item: PAGE.margin + 78, gross: 380, comm: 450, net: PAGE.width - PAGE.margin };

/** The statement as a PDF: who, which month, every booking item with what we took and what is payable, and the totals. */
export function statementPdf(doc: StatementDoc): Buffer {
  const right = PAGE.width - PAGE.margin;
  const lines: PdfLine[] = [
    { runs: [{ text: 'Raah', x: PAGE.margin, size: 18, bold: true }], height: 24 },
    { runs: [{ text: `Partner statement - ${monthLabel(doc.month)}`, x: PAGE.margin, size: 13, bold: true }], height: 20 },
    { runs: [{ text: doc.partner.legalName || doc.partner.name, x: PAGE.margin, size: 11, bold: true }], height: 15 },
    ...(doc.partner.gstin ? [{ runs: [{ text: `GSTIN ${doc.partner.gstin}`, x: PAGE.margin, size: 10 }] }] : []),
    { runs: [{ text: `Items accrued between ${monthLabel(doc.month)} 1st and the last day of the month (India time). All amounts in rupees.`, x: PAGE.margin, size: 8 }], height: 20 },
    {
      runs: [
        { text: 'Booking', x: COL.ref, size: 9, bold: true },
        { text: 'Item', x: COL.item, size: 9, bold: true },
        { text: 'Sales', x: COL.gross, size: 9, bold: true, align: 'right' },
        { text: 'Commission', x: COL.comm, size: 9, bold: true, align: 'right' },
        { text: 'Payable', x: COL.net, size: 9, bold: true, align: 'right' },
      ],
      rule: true,
      height: 16,
    },
    ...doc.rows.map<PdfLine>((r) => ({
      runs: [
        { text: r.bookingRef, x: COL.ref, size: 9 },
        { text: fit(`${r.item}${r.status === 'PAID' ? '' : ''}`, 9, COL.gross - COL.item - 62), x: COL.item, size: 9 },
        { text: inr(r.grossPaise).replace('INR ', ''), x: COL.gross, size: 9, align: 'right' },
        { text: inr(r.commissionPaise).replace('INR ', ''), x: COL.comm, size: 9, align: 'right' },
        { text: inr(r.netPaise).replace('INR ', ''), x: COL.net, size: 9, align: 'right' },
      ],
      height: 14,
    })),
    {
      runs: [
        { text: `Total (${doc.totals.items} item${doc.totals.items === 1 ? '' : 's'})`, x: COL.ref, size: 10, bold: true },
        { text: inr(doc.totals.grossPaise).replace('INR ', ''), x: COL.gross, size: 10, bold: true, align: 'right' },
        { text: inr(doc.totals.commissionPaise).replace('INR ', ''), x: COL.comm, size: 10, bold: true, align: 'right' },
        { text: inr(doc.totals.netPaise).replace('INR ', ''), x: COL.net, size: 10, bold: true, align: 'right' },
      ],
      height: 22,
    },
    { runs: [{ text: `Paid out so far: ${inr(doc.totals.paidPaise)}`, x: right, size: 10, align: 'right' }], height: 14 },
    { runs: [{ text: `Still owed: ${inr(doc.totals.owedPaise)}`, x: right, size: 10, bold: true, align: 'right' }], height: 22 },
    { runs: [{ text: 'Commission is our share of each sale at the rate in your agreement. Payable is what we pay you after it. Payouts are made in weekly runs; "still owed" is paid in the next one.', x: PAGE.margin, size: 8 }], height: 12 },
  ];
  return renderPdf(lines, { title: `Partner statement ${doc.month}`, footer: `Generated ${doc.generatedOn}` });
}
