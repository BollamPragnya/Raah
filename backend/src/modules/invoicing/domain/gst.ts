/**
 * GST invoicing rules (pure). Tax rates are NOT decided here: they come from
 * the pricing breakdown that priced the booking. This module only decides
 * how that tax is *presented*: CGST+SGST (same state) or IGST (other state).
 */

/** Indian financial year runs April-March. 2026-10-06 -> "2026-27". */
export function financialYear(d: Date): string {
  // IST calendar date: a 1 AM IST invoice on 1 April belongs to the new year even though UTC is still 31 March.
  const ist = new Date(d.getTime() + 330 * 60_000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Gap-free, human-readable: AF/2026-27/000123. */
export function invoiceNumber(prefix: string, fy: string, seq: number, kind: 'INV' | 'CN' = 'INV'): string {
  return `${prefix}/${kind === 'CN' ? 'CN/' : ''}${fy}/${String(seq).padStart(6, '0')}`;
}

export const GST_STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana',
  '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam',
  '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep',
  '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
};

const GSTIN = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function isValidGstinFormat(gstin: string): boolean {
  const m = GSTIN.exec(gstin.toUpperCase());
  return !!m && m[1]! in GST_STATES;
}

/** Place of supply: the customer's GSTIN state wins, else their saved state, else the supplier's own state. */
export function placeOfSupply(args: { gstin?: string | null; stateCode?: string | null; supplierStateCode: string }): string {
  if (args.gstin && isValidGstinFormat(args.gstin)) return args.gstin.slice(0, 2);
  if (args.stateCode && args.stateCode in GST_STATES) return args.stateCode;
  return args.supplierStateCode;
}

export interface TaxSplit {
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

/** Same state -> CGST + SGST (half each, odd paisa to CGST so the halves always add up); else IGST. */
export function splitGst(gstPaise: number, supplierStateCode: string, placeOfSupplyCode: string): TaxSplit {
  if (supplierStateCode === placeOfSupplyCode) {
    const sgst = Math.floor(gstPaise / 2);
    return { cgstPaise: gstPaise - sgst, sgstPaise: sgst, igstPaise: 0 };
  }
  return { cgstPaise: 0, sgstPaise: 0, igstPaise: gstPaise };
}

/** Service Accounting Codes printed on the invoice, by what was sold. */
export const SAC: Record<string, string> = {
  PACKAGE: '998555', // tour operator services
  CUSTOM_PACKAGE: '998555',
  EXPERIENCE: '998555',
  CRUISE: '996422', // passenger transport by sea (confirm the code and rate with your tax adviser)
  ROOM_TYPE: '996311', // room or unit accommodation
  HOTEL: '996311',
  FLIGHT: '996425', // air transport (passenger) - as facilitated
};
