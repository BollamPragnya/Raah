import { escapeHtml as esc, formatInr } from '../../../common/format/text';
import { GST_STATES } from '../domain/gst';
import { InvoiceLine } from '../domain/invoice-builder';

const CSS = `
  *{box-sizing:border-box} body{font:13px/1.45 Helvetica,Arial,sans-serif;color:#1c1b19;margin:32px}
  h1{font-size:20px;margin:0 0 4px} h2{font-size:14px;margin:18px 0 6px}
  table{width:100%;border-collapse:collapse} th,td{padding:6px 8px;border-bottom:1px solid #e3dfd6;text-align:left;vertical-align:top}
  th{background:#f4f1ea;font-size:11px;text-transform:uppercase;letter-spacing:.04em} td.n,th.n{text-align:right}
  .meta{display:flex;justify-content:space-between;gap:24px;margin:12px 0} .muted{color:#6b665c} .tot td{font-weight:700;border-top:2px solid #1c1b19}
  .box{border:1px solid #e3dfd6;border-radius:6px;padding:10px 12px}
`;

const page = (title: string, body: string): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
const money = (p: number): string => esc(formatInr(p));

export interface InvoiceHtmlInput {
  kind: 'TAX INVOICE' | 'CREDIT NOTE' | 'SUPPLEMENTARY INVOICE';
  number: string;
  issuedAt: Date;
  bookingRef: string;
  originalInvoiceNumber?: string;
  supplier: { name: string; gstin: string; address: string; stateCode: string };
  customer: { name: string; gstin?: string | null; address?: string | null };
  placeOfSupply: string;
  lines: InvoiceLine[];
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  tcsPaise: number;
  roundingPaise: number;
  totalPaise: number;
}

export function invoiceHtml(i: InvoiceHtmlInput): string {
  const rows = i.lines
    .map(
      (l) => `<tr><td>${esc(l.description)}<div class="muted">SAC ${esc(l.sac)}</div></td>
      <td class="n">${money(l.taxablePaise)}</td><td class="n">${l.gstRateBps / 100}%</td>
      <td class="n">${money(l.cgstPaise + l.sgstPaise + l.igstPaise)}</td><td class="n">${money(l.totalPaise)}</td></tr>`,
    )
    .join('');
  const taxRows = [
    i.cgstPaise ? `<tr><td colspan="4">CGST</td><td class="n">${money(i.cgstPaise)}</td></tr>` : '',
    i.sgstPaise ? `<tr><td colspan="4">SGST</td><td class="n">${money(i.sgstPaise)}</td></tr>` : '',
    i.igstPaise ? `<tr><td colspan="4">IGST</td><td class="n">${money(i.igstPaise)}</td></tr>` : '',
    i.tcsPaise ? `<tr><td colspan="4">Tax collected at source (TCS)</td><td class="n">${money(i.tcsPaise)}</td></tr>` : '',
    i.roundingPaise ? `<tr><td colspan="4">Rounding</td><td class="n">${money(i.roundingPaise)}</td></tr>` : '',
  ].join('');

  return page(
    `${i.kind} ${i.number}`,
    `<h1>${esc(i.kind)}</h1>
    <div class="muted">No. ${esc(i.number)} &middot; ${esc(i.issuedAt.toISOString().slice(0, 10))} &middot; Booking ${esc(i.bookingRef)}${i.originalInvoiceNumber ? ` &middot; Against invoice ${esc(i.originalInvoiceNumber)}` : ''}</div>
    <div class="meta">
      <div class="box"><strong>${esc(i.supplier.name)}</strong><br>GSTIN ${esc(i.supplier.gstin)}<br>${esc(i.supplier.address)}</div>
      <div class="box"><strong>Billed to: ${esc(i.customer.name)}</strong><br>${i.customer.gstin ? `GSTIN ${esc(i.customer.gstin)}<br>` : ''}${i.customer.address ? `${esc(i.customer.address)}<br>` : ''}Place of supply: ${esc(i.placeOfSupply)} - ${esc(GST_STATES[i.placeOfSupply] ?? '')}</div>
    </div>
    <table><thead><tr><th>Description</th><th class="n">Taxable value</th><th class="n">GST</th><th class="n">GST amount</th><th class="n">Amount</th></tr></thead>
    <tbody>${rows}${taxRows}<tr class="tot"><td colspan="4">Total</td><td class="n">${money(i.totalPaise)}</td></tr></tbody></table>
    <p class="muted">This is a computer generated document and does not require a signature.</p>`,
  );
}

export interface VoucherHtmlInput {
  ref: string;
  contact: { phone: string | null; email: string | null };
  travellers: string[];
  items: Array<{ title: string; productType: string; qty: number; details: Array<[string, string]> }>;
  reservations: Array<{ kind: string; supplier: string; ref: string | null }>;
}

export function voucherHtml(v: VoucherHtmlInput): string {
  const items = v.items
    .map((i) => `<h2>${esc(i.title)}</h2><table><tbody>${i.details.map(([k, val]) => `<tr><th style="width:30%">${esc(k)}</th><td>${esc(val)}</td></tr>`).join('')}</tbody></table>`)
    .join('');
  const res = v.reservations.length
    ? `<h2>Supplier confirmations</h2><table><thead><tr><th>Type</th><th>Supplier</th><th>Reference</th></tr></thead><tbody>${v.reservations
        .map((r) => `<tr><td>${esc(r.kind)}</td><td>${esc(r.supplier)}</td><td>${esc(r.ref ?? 'pending')}</td></tr>`)
        .join('')}</tbody></table>`
    : '';
  return page(
    `Voucher ${v.ref}`,
    `<h1>Travel voucher</h1><div class="muted">Booking ${esc(v.ref)}</div>
    <h2>Travellers</h2><div class="box">${v.travellers.map(esc).join('<br>')}</div>
    <div class="muted" style="margin-top:8px">Contact: ${esc(v.contact.phone ?? '-')} ${v.contact.email ? `&middot; ${esc(v.contact.email)}` : ''}</div>
    ${items}${res}
    <p class="muted">Carry a government photo ID. For help, contact Raah support with your booking reference.</p>`,
  );
}

/** The company block printed at the top of every booking document. */
export interface IssuerBlock {
  name: string;
  address: string;
  gstin: string;
  phone: string;
}

const header = (title: string, ref: string, issuer: IssuerBlock, issuedAt: Date): string =>
  `<h1>${esc(title)}</h1><div class="muted">Booking ${esc(ref)} &middot; ${esc(issuedAt.toISOString().slice(0, 10))}</div>
  <div class="meta"><div class="box"><strong>${esc(issuer.name)}</strong><br>${esc(issuer.address)}<br>GSTIN ${esc(issuer.gstin)}</div><div class="box">Questions or help on your trip:<br><strong>${esc(issuer.phone)}</strong></div></div>`;

export interface ConfirmationHtmlInput {
  ref: string;
  issuer: IssuerBlock;
  issuedAt: Date;
  customer: string;
  trip: string;
  travelFrom: string | null;
  travelTo: string | null;
  travellers: string;
  tripPricePaise: number;
  tcsPaise: number;
  totalPaise: number;
  paidPaise: number;
  balancePaise: number;
  balanceDueOn: string | null;
}

/** Sent when the advance (or the full amount) is paid: the booking is confirmed. */
export function confirmationHtml(c: ConfirmationHtmlInput): string {
  const rows: Array<[string, string]> = [
    ['Trip', c.trip],
    ['Travel dates', c.travelFrom ? `${c.travelFrom}${c.travelTo ? ` to ${c.travelTo}` : ''}` : 'As agreed with your consultant'],
    ['Travellers', c.travellers],
  ];
  return page(
    `Booking confirmation ${c.ref}`,
    `${header('Booking confirmation', c.ref, c.issuer, c.issuedAt)}
    <p>Dear ${esc(c.customer)}, your booking is confirmed. Thank you for travelling with us.</p>
    <table><tbody>${rows.map(([k, v]) => `<tr><th style="width:30%">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    <h2>Payment</h2>
    <table><tbody>
      <tr><td>Trip price (GST included)</td><td class="n">${money(c.tripPricePaise)}</td></tr>
      ${c.tcsPaise ? `<tr><td>Tax collected at source (TCS)</td><td class="n">${money(c.tcsPaise)}</td></tr>` : ''}
      <tr class="tot"><td>Total</td><td class="n">${money(c.totalPaise)}</td></tr>
      <tr><td>Paid so far</td><td class="n">${money(c.paidPaise)}</td></tr>
      <tr><td><strong>Balance</strong>${c.balancePaise && c.balanceDueOn ? ` (due by ${esc(c.balanceDueOn)})` : ''}</td><td class="n"><strong>${money(c.balancePaise)}</strong></td></tr>
    </tbody></table>
    ${c.balancePaise ? '<p>We will send you a secure payment link for the balance before it is due.</p>' : ''}
    <p class="muted">Your final itinerary and vouchers follow once the trip is fully paid. Everything is also in My Bookings. Cancellations are covered by our Cancellation &amp; Refund Policy.</p>`,
  );
}

export interface ReceiptHtmlInput {
  ref: string;
  issuer: IssuerBlock;
  receiptNo: string;
  paidAt: Date;
  customer: string;
  trip: string;
  label: string;
  amountPaise: number;
  method: string | null;
  gatewayPaymentId: string | null;
  totalPaise: number;
  paidPaise: number;
}

export interface MembershipHtmlInput {
  ref: string;
  issuer: IssuerBlock;
  issuedAt: Date;
  customer: string;
  number: string;
  plan: string;
  tenureYears: number;
  lifetime: boolean;
  seats: number;
  seatType?: string | null;
  companyName: string | null;
  pricePaise: number;
}

/** The membership certificate, sent when the fee is paid (in place of a trip confirmation). */
export function membershipHtml(m: MembershipHtmlInput): string {
  const until = new Date(m.issuedAt);
  until.setUTCFullYear(until.getUTCFullYear() + m.tenureYears);
  const rows: Array<[string, string]> = [
    ['Member number', m.number],
    ['Plan', m.plan],
    ['Member', m.companyName ? `${m.companyName} (${m.seats} families)` : m.customer],
    ['VIP benefits', `${m.issuedAt.toISOString().slice(0, 10)} to ${until.toISOString().slice(0, 10)}`],
    ['After the VIP years', m.lifetime ? 'Life Time Club status' : 'The membership ends'],
    ['Fee paid (GST included)', formatInr(m.pricePaise)],
  ];
  // Looks like a certificate, not a receipt: a framed page with the member and their number front and centre.
  const cover = m.seatType === 'EMPLOYEE' ? 'employee only' : 'employee + family';
  const holder = m.companyName ? `${m.companyName} (${m.seats} employee${m.seats === 1 ? '' : 's'} covered, ${cover})` : m.customer;
  return page(
    `Membership certificate ${m.number}`,
    `<div style="border:3px double #a8752a;border-radius:10px;padding:36px 40px;text-align:center">
      <p style="letter-spacing:.3em;font-size:11px;color:#a8752a;margin:0">ANYTYMFLY CLUB</p>
      <h1 style="font-size:28px;margin:10px 0 4px">Certificate of Membership</h1>
      <p class="muted" style="margin:0 0 22px">This certifies that</p>
      <p style="font-size:22px;font-weight:700;margin:0">${esc(holder)}</p>
      <p style="margin:8px 0 22px">is a member of the Raah Club on the plan</p>
      <p style="font-size:18px;font-weight:700;margin:0">${esc(m.plan)}</p>
      <p style="margin:18px 0 0">Member number</p>
      <p style="font:700 20px/1.3 'Courier New',monospace;letter-spacing:.12em;margin:2px 0 0">${esc(m.number)}</p>
    </div>
    <table style="margin-top:22px"><tbody>${rows.slice(3).map(([k, v]) => `<tr><th style="width:30%">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    ${m.companyName ? `<p><strong>The number is employees, not trips.</strong> Each covered employee${m.seatType === 'EMPLOYEE' ? '' : ', and up to 4 family members on the same booking,'} can book any number of trips during the VIP years, and each trip gets the member benefits. The company adds employees by mobile number. When someone leaves, a new joiner can take their spot 30 days later, up to 4 times a year per spot.</p>` : ''}
    <p>The fee is for membership benefits over the period above. It does not include any trip, hotel stay or flight, which are quoted and paid for separately, and it is not a deposit or an investment.</p>
    <p class="muted">You can cancel within 7 days of joining for a full refund, as long as you have not used any member benefit. The full membership terms are on our website under Club Membership, Membership Terms.</p>
    <p class="muted">Issued ${esc(m.issuedAt.toISOString().slice(0, 10))} by ${esc(m.issuer.name)}, GSTIN ${esc(m.issuer.gstin)}. Booking ${esc(m.ref)}.</p>`,
  );
}

/** One receipt per payment received. */
export function receiptHtml(r: ReceiptHtmlInput): string {
  return page(
    `Payment receipt ${r.receiptNo}`,
    `${header('Payment receipt', r.ref, r.issuer, r.paidAt)}
    <p>Received with thanks from ${esc(r.customer)}.</p>
    <table><tbody>
      <tr><th style="width:30%">Receipt</th><td>${esc(r.receiptNo)}</td></tr>
      <tr><th>For</th><td>${esc(r.label)}: ${esc(r.trip)}</td></tr>
      <tr><th>Amount</th><td><strong>${money(r.amountPaise)}</strong></td></tr>
      <tr><th>Paid on</th><td>${esc(r.paidAt.toISOString().slice(0, 16).replace('T', ' '))} UTC</td></tr>
      <tr><th>Method</th><td>${esc(r.method ?? 'Online')}${r.gatewayPaymentId ? ` (${esc(r.gatewayPaymentId)})` : ''}</td></tr>
      <tr><th>Booking total</th><td>${money(r.totalPaise)}</td></tr>
      <tr><th>Paid so far</th><td>${money(r.paidPaise)}</td></tr>
      <tr><th>Still due</th><td>${money(Math.max(0, r.totalPaise - r.paidPaise))}</td></tr>
    </tbody></table>
    <p class="muted">This receipt acknowledges payment; your tax invoice is issued separately. This is a computer generated document and does not require a signature.</p>`,
  );
}

export interface ItineraryHtmlInput {
  ref: string;
  issuer: IssuerBlock;
  issuedAt: Date;
  trip: string;
  travelFrom: string | null;
  travelTo: string | null;
  travellers: string;
  days: Array<{ day: number; date: string | null; title: string; description: string | null; activities: string[] }>;
  inclusions: string[];
  exclusions: string[];
}

/** The final day-by-day itinerary sent with the vouchers. */
export function itineraryHtml(i: ItineraryHtmlInput): string {
  const days = i.days.length
    ? i.days
        .map((d) => `<h2>Day ${d.day}${d.date ? ` &middot; ${esc(d.date)}` : ''}: ${esc(d.title)}</h2>${d.description ? `<p>${esc(d.description)}</p>` : ''}${d.activities.length ? `<ul>${d.activities.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}`)
        .join('')
    : '<p>Your day-by-day plan is as agreed with your consultant.</p>';
  const list = (title: string, items: string[]) => (items.length ? `<h2>${esc(title)}</h2><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  return page(
    `Itinerary ${i.ref}`,
    `${header('Your itinerary', i.ref, i.issuer, i.issuedAt)}
    <table><tbody><tr><th style="width:30%">Trip</th><td>${esc(i.trip)}</td></tr><tr><th>Dates</th><td>${esc(i.travelFrom ?? '-')}${i.travelTo ? ` to ${esc(i.travelTo)}` : ''}</td></tr><tr><th>Travellers</th><td>${esc(i.travellers)}</td></tr></tbody></table>
    ${days}${list("What's included", i.inclusions)}${list('Not included', i.exclusions)}
    <p class="muted">Carry a government photo ID (and passport and visa for international trips). Hotel check-in and check-out follow each hotel's times.</p>`,
  );
}

export interface CancellationHtmlInput {
  ref: string;
  issuer: IssuerBlock;
  issuedAt: Date;
  customer: string;
  trip: string;
  reason: string;
  paidPaise: number;
  chargesPaise: number;
  refundPaise: number;
  refundDays: string;
}

/** Sent when a booking is cancelled: what was charged, what is refunded and when. */
export function cancellationHtml(c: CancellationHtmlInput): string {
  return page(
    `Cancellation ${c.ref}`,
    `${header('Cancellation note', c.ref, c.issuer, c.issuedAt)}
    <p>Dear ${esc(c.customer)}, your booking for ${esc(c.trip)} has been cancelled.</p>
    <table><tbody>
      <tr><th style="width:30%">Reason</th><td>${esc(c.reason)}</td></tr>
      <tr><th>Amount paid</th><td>${money(c.paidPaise)}</td></tr>
      <tr><th>Cancellation charges</th><td>${money(c.chargesPaise)}</td></tr>
      <tr class="tot"><td>Refund</td><td>${money(c.refundPaise)}</td></tr>
    </tbody></table>
    <p>${c.refundPaise ? `The refund goes back to your original payment method within ${esc(c.refundDays)} working days. Your bank may take a few more days to show it.` : 'No refund is due under the cancellation policy.'}</p>
    <p class="muted">This note is not a tax document; a credit note is issued separately where applicable.</p>`,
  );
}
