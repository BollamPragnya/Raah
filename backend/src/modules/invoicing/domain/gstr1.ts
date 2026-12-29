import { GST_STATES } from './gst';

export interface Gstr1Invoice {
  number: string;
  issuedAt: Date;
  customerName: string;
  customerGstin?: string | null;
  placeOfSupply: string;
  taxablePaise: number;
  rateBps: number; // single effective rate per row; invoices with mixed rates contribute one row per rate
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  invoiceValuePaise: number;
}

export interface Gstr1CreditNote extends Gstr1Invoice {
  originalInvoiceNumber: string;
}

const rupees = (paise: number): string => (paise / 100).toFixed(2);
const date = (d: Date): string => d.toISOString().slice(0, 10).split('-').reverse().join('-'); // dd-mm-yyyy
const csv = (cells: Array<string | number>): string => cells.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',');
const stateLabel = (code: string): string => `${code}-${GST_STATES[code] ?? 'Unknown'}`;

/**
 * GSTR-1 style export for a month, in the shape accountants paste into the
 * offline utility: B2B (customer has a GSTIN), B2C small (summarised by state
 * and rate) and credit/debit notes. Amounts are rupees with 2 decimals.
 */
export function gstr1Csv(invoices: Gstr1Invoice[], creditNotes: Gstr1CreditNote[]): { b2b: string; b2cs: string; cdnr: string } {
  const b2bRows = invoices.filter((i) => i.customerGstin);
  const b2b = [
    csv(['GSTIN/UIN of Recipient', 'Receiver Name', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Rate', 'Taxable Value', 'IGST', 'CGST', 'SGST']),
    ...b2bRows.map((i) => csv([i.customerGstin!, i.customerName, i.number, date(i.issuedAt), rupees(i.invoiceValuePaise), stateLabel(i.placeOfSupply), i.rateBps / 100, rupees(i.taxablePaise), rupees(i.igstPaise), rupees(i.cgstPaise), rupees(i.sgstPaise)])),
  ].join('\n');

  const groups = new Map<string, { pos: string; rate: number; taxable: number; igst: number; cgst: number; sgst: number }>();
  for (const i of invoices.filter((x) => !x.customerGstin)) {
    const key = `${i.placeOfSupply}|${i.rateBps}`;
    const g = groups.get(key) ?? { pos: i.placeOfSupply, rate: i.rateBps, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    g.taxable += i.taxablePaise;
    g.igst += i.igstPaise;
    g.cgst += i.cgstPaise;
    g.sgst += i.sgstPaise;
    groups.set(key, g);
  }
  const b2cs = [
    csv(['Type', 'Place Of Supply', 'Rate', 'Taxable Value', 'IGST', 'CGST', 'SGST']),
    ...[...groups.values()].sort((a, b) => a.pos.localeCompare(b.pos) || a.rate - b.rate).map((g) => csv(['OE', stateLabel(g.pos), g.rate / 100, rupees(g.taxable), rupees(g.igst), rupees(g.cgst), rupees(g.sgst)])),
  ].join('\n');

  const cdnr = [
    csv(['GSTIN/UIN of Recipient', 'Receiver Name', 'Note Number', 'Note Date', 'Original Invoice', 'Note Value', 'Place Of Supply', 'Rate', 'Taxable Value', 'IGST', 'CGST', 'SGST']),
    ...creditNotes.map((n) => csv([n.customerGstin ?? '', n.customerName, n.number, date(n.issuedAt), n.originalInvoiceNumber, rupees(n.invoiceValuePaise), stateLabel(n.placeOfSupply), n.rateBps / 100, rupees(n.taxablePaise), rupees(n.igstPaise), rupees(n.cgstPaise), rupees(n.sgstPaise)])),
  ].join('\n');

  return { b2b, b2cs, cdnr };
}
