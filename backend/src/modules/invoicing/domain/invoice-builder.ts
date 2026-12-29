import { SAC, splitGst } from './gst';

export interface BreakdownLineLike {
  lineId: string;
  title: string;
  taxablePaise: number;
  gstPaise: number;
  gstRateBps: number;
}

export interface BreakdownLike {
  lines: BreakdownLineLike[];
  tcsPaise: number;
  roundingPaise: number;
  totalPaise: number;
}

export interface InvoiceLine {
  description: string;
  sac: string;
  taxablePaise: number;
  gstRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

export interface InvoiceDraft {
  lines: InvoiceLine[];
  subtotalPaise: number;
  gstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  tcsPaise: number;
  roundingPaise: number;
  totalPaise: number;
}

export class InvoiceBuildError extends Error {}

/**
 * Turns the pricing breakdown a booking was sold on into invoice lines. The
 * figures are taken as-is (an invoice never re-prices), only split into
 * CGST/SGST/IGST. The result always adds up to the booking total.
 */
export function buildInvoice(
  breakdown: BreakdownLike,
  productTypes: string[],
  supplierStateCode: string,
  placeOfSupplyCode: string,
  /** SAC per product type confirmed by finance; anything missing falls back to the built-in codes. */
  sacOverrides: Record<string, string> = {},
): InvoiceDraft {
  if (breakdown.lines.length !== productTypes.length) throw new InvoiceBuildError('breakdown and items are out of step');

  const lines: InvoiceLine[] = breakdown.lines.map((l, i) => {
    const split = splitGst(l.gstPaise, supplierStateCode, placeOfSupplyCode);
    return {
      description: l.title,
      sac: sacOverrides[productTypes[i]!] ?? SAC[productTypes[i]!] ?? '998555',
      taxablePaise: l.taxablePaise,
      gstRateBps: l.gstRateBps,
      ...split,
      totalPaise: l.taxablePaise + l.gstPaise,
    };
  });

  const sum = <K extends keyof InvoiceLine>(k: K) => lines.reduce((s, l) => s + (l[k] as number), 0);
  const subtotalPaise = sum('taxablePaise');
  const cgstPaise = sum('cgstPaise');
  const sgstPaise = sum('sgstPaise');
  const igstPaise = sum('igstPaise');
  const gstPaise = cgstPaise + sgstPaise + igstPaise;
  const totalPaise = subtotalPaise + gstPaise + breakdown.tcsPaise + breakdown.roundingPaise;

  if (totalPaise !== breakdown.totalPaise) {
    throw new InvoiceBuildError(`invoice total ${totalPaise} does not match booking total ${breakdown.totalPaise}`);
  }
  return { lines, subtotalPaise, gstPaise, cgstPaise, sgstPaise, igstPaise, tcsPaise: breakdown.tcsPaise, roundingPaise: breakdown.roundingPaise, totalPaise };
}

/**
 * Credit note for a cancellation/refund of `amountPaise` (tax inclusive).
 * GST is carved out of it at the invoice's effective ratio, so a partial
 * credit reverses a proportional slice of every tax head.
 */
export function buildCreditNote(invoice: Pick<InvoiceDraft, 'gstPaise' | 'cgstPaise' | 'sgstPaise' | 'igstPaise' | 'totalPaise' | 'tcsPaise'>, amountPaise: number) {
  const base = invoice.totalPaise - invoice.tcsPaise; // TCS is refunded through the customer's PAN, not as GST
  const gstPaise = base <= 0 ? 0 : Math.min(invoice.gstPaise, Math.round((invoice.gstPaise * Math.min(amountPaise, base)) / base));
  if (invoice.igstPaise > 0) return { gstPaise, cgstPaise: 0, sgstPaise: 0, igstPaise: gstPaise, taxablePaise: amountPaise - gstPaise };
  const sgstPaise = Math.floor(gstPaise / 2);
  return { gstPaise, cgstPaise: gstPaise - sgstPaise, sgstPaise, igstPaise: 0, taxablePaise: amountPaise - gstPaise };
}
