import { BookingDeliveryService } from './booking-delivery.service';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { BookingFacade } from '../../booking';
import { TaxRatesService } from '../../pricing';
import { financialYear, GST_STATES, invoiceNumber, isValidGstinFormat, placeOfSupply } from '../domain/gst';
import { buildCreditNote, buildInvoice, BreakdownLike, InvoiceDraft, InvoiceLine } from '../domain/invoice-builder';
import { invoiceHtml, voucherHtml } from '../infrastructure/html-templates';
import { PDF_RENDERER, PdfRenderer } from '../infrastructure/pdf-renderer';

export type DocumentJob =
  | { kind: 'invoice' | 'credit_note' | 'voucher'; id: string }
  /** A payment was captured (id = PaymentOrder): confirmation, receipt and the customer message. */
  | { kind: 'paid'; id: string }
  /** A booking was cancelled (id = booking): cancellation note and message. */
  | { kind: 'cancelled'; id: string; refundPaise: number; reason: string };

@Injectable()
export class InvoiceService {
  private readonly logger = new Logger(InvoiceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly taxRates: TaxRatesService,
    private readonly queues: QueueService,
    @Inject(PDF_RENDERER) private readonly renderer: PdfRenderer,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly delivery: BookingDeliveryService,
  ) {}

  // -- numbering ----------------------------------------------------------------

  /**
   * Gap-free sequence per financial year. The upsert takes a row lock held
   * until the surrounding transaction ends, so numbers are issued strictly in
   * commit order and a rolled-back invoice releases its number.
   */
  async nextNumber(tx: Tx, scope: 'INVOICE' | 'CREDIT_NOTE', fy: string): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ last: number }>>(Prisma.sql`
      INSERT INTO invoice_sequences (scope, "financialYear", last, "updatedAt")
      VALUES (${scope}, ${fy}, 1, now())
      ON CONFLICT (scope, "financialYear") DO UPDATE SET last = invoice_sequences.last + 1, "updatedAt" = now()
      RETURNING last`);
    return rows[0]!.last;
  }

  // -- issuing ------------------------------------------------------------------

  /** Tax invoice for a confirmed booking. Idempotent: a booking gets exactly one. */
  async issueForBooking(bookingId: string): Promise<{ id: string; number: string } | undefined> {
    const source = await this.bookings.invoiceSource(bookingId);
    if (!source.breakdown) {
      this.logger.warn(`booking ${source.ref} has no pricing breakdown; cannot invoice`);
      return undefined;
    }
    const billing = await this.prisma.billingProfile.findUnique({ where: { userId: source.userId } });
    const pos = placeOfSupply({ gstin: billing?.gstin, stateCode: billing?.stateCode, supplierStateCode: this.cfg.SUPPLIER_STATE_CODE });
    const breakdown = source.breakdown as BreakdownLike;
    const issuedAt = new Date();
    const draft = buildInvoice(breakdown, source.items.map((i) => i.productType), this.cfg.SUPPLIER_STATE_CODE, pos, await this.taxRates.sacMap(issuedAt));
    const fy = financialYear(issuedAt);

    const invoice = await this.prisma.inTransaction(async (tx) => {
      // Serialise concurrent issuers for the same booking (event redelivery, parallel handlers).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invoice:${bookingId}`}, 0))`;
      const existing = await tx.invoice.findFirst({ where: { bookingId, kind: 'TAX_INVOICE' } });
      if (existing) return { row: existing, created: false };

      const seq = await this.nextNumber(tx, 'INVOICE', fy);
      const row = await tx.invoice.create({
        data: {
          id: uuid7(),
          number: invoiceNumber(this.cfg.INVOICE_PREFIX, fy, seq),
          financialYear: fy,
          bookingId,
          bookingRef: source.ref,
          userId: source.userId,
          kind: 'TAX_INVOICE',
          customerName: billing?.name ?? source.travellerNames[0] ?? 'Customer',
          customerAddress: billing?.address,
          customerGstin: billing?.gstin,
          placeOfSupply: pos,
          supplierState: this.cfg.SUPPLIER_STATE_CODE,
          lines: draft.lines as unknown as Prisma.InputJsonValue,
          subtotalPaise: draft.subtotalPaise,
          gstPaise: draft.gstPaise,
          cgstPaise: draft.cgstPaise,
          sgstPaise: draft.sgstPaise,
          igstPaise: draft.igstPaise,
          tcsPaise: draft.tcsPaise,
          totalPaise: draft.totalPaise,
          issuedAt,
        },
      });
      return { row, created: true };
    });

    if (invoice.created) await this.queues.add(QUEUES.PDF, 'invoice', { kind: 'invoice', id: invoice.row.id } satisfies DocumentJob, { jobId: `pdf:invoice:${invoice.row.id}` });
    return { id: invoice.row.id, number: invoice.row.number };
  }

  /** Credit note for a refunded/cancelled amount, carved out of the original invoice's tax. Idempotent per request key. */
  async issueCreditNote(bookingId: string, amountPaise: number, reason: string, requestKey: string) {
    if (amountPaise <= 0) return undefined;
    const invoice = await this.prisma.invoice.findFirst({ where: { bookingId, kind: 'TAX_INVOICE' } });
    if (!invoice) {
      this.logger.warn(`credit note for booking ${bookingId}: no invoice yet`);
      return undefined;
    }
    const issuedAt = new Date();
    const fy = financialYear(issuedAt);
    const split = buildCreditNote(
      { gstPaise: invoice.gstPaise, cgstPaise: invoice.cgstPaise, sgstPaise: invoice.sgstPaise, igstPaise: invoice.igstPaise, totalPaise: invoice.totalPaise, tcsPaise: invoice.tcsPaise },
      amountPaise,
    );

    const cn = await this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`creditnote:${bookingId}`}, 0))`;
      // The reason carries the idempotency key; a replay of the same cancellation finds its note.
      const dup = await tx.creditNote.findFirst({ where: { invoiceId: invoice.id, reason: { contains: `[${requestKey}]` } } });
      if (dup) return { row: dup, created: false };
      // Never credit more than the invoice value overall.
      const prior = await tx.creditNote.aggregate({ where: { invoiceId: invoice.id }, _sum: { amountPaise: true } });
      const room = invoice.totalPaise - (prior._sum.amountPaise ?? 0);
      if (room <= 0) return { row: undefined, created: false };
      const amount = Math.min(amountPaise, room);

      const seq = await this.nextNumber(tx, 'CREDIT_NOTE', fy);
      const row = await tx.creditNote.create({
        data: {
          id: uuid7(),
          number: invoiceNumber(this.cfg.INVOICE_PREFIX, fy, seq, 'CN'),
          invoiceId: invoice.id,
          amountPaise: amount,
          gstPaise: amount === amountPaise ? split.gstPaise : buildCreditNote({ gstPaise: invoice.gstPaise, cgstPaise: invoice.cgstPaise, sgstPaise: invoice.sgstPaise, igstPaise: invoice.igstPaise, totalPaise: invoice.totalPaise, tcsPaise: invoice.tcsPaise }, amount).gstPaise,
          reason: `${reason} [${requestKey}]`,
          issuedAt,
        },
      });
      return { row, created: true };
    });
    if (cn.row && cn.created) await this.queues.add(QUEUES.PDF, 'credit_note', { kind: 'credit_note', id: cn.row.id } satisfies DocumentJob, { jobId: `pdf:cn:${cn.row.id}` });
    return cn.row;
  }

  /** Price went up after a modification: a supplementary invoice for the difference. */
  async issueSupplementary(bookingId: string, deltaPaise: number): Promise<void> {
    if (deltaPaise <= 0) return;
    const source = await this.bookings.invoiceSource(bookingId);
    const base = await this.prisma.invoice.findFirst({ where: { bookingId, kind: 'TAX_INVOICE' } });
    if (!base) return;
    const issuedAt = new Date();
    const fy = financialYear(issuedAt);
    // Apply the base invoice's effective tax ratio to the extra amount.
    const gst = base.subtotalPaise === 0 ? 0 : Math.round((base.gstPaise * deltaPaise) / base.totalPaise);
    const taxable = deltaPaise - gst;
    const line: InvoiceLine = { description: `Change to booking ${source.ref}`, sac: '998555', taxablePaise: taxable, gstRateBps: taxable ? Math.round((gst * 10_000) / taxable) : 0, cgstPaise: base.igstPaise ? 0 : gst - Math.floor(gst / 2), sgstPaise: base.igstPaise ? 0 : Math.floor(gst / 2), igstPaise: base.igstPaise ? gst : 0, totalPaise: deltaPaise };
    await this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`supp:${bookingId}:${deltaPaise}:${source.paidPaise}`}, 0))`;
      const seq = await this.nextNumber(tx, 'INVOICE', fy);
      const row = await tx.invoice.create({
        data: {
          id: uuid7(),
          number: invoiceNumber(this.cfg.INVOICE_PREFIX, fy, seq),
          financialYear: fy,
          bookingId,
          bookingRef: source.ref,
          userId: source.userId,
          kind: 'SUPPLEMENTARY',
          customerName: base.customerName,
          customerAddress: base.customerAddress,
          customerGstin: base.customerGstin,
          placeOfSupply: base.placeOfSupply,
          supplierState: base.supplierState,
          lines: [line] as unknown as Prisma.InputJsonValue,
          subtotalPaise: taxable,
          gstPaise: gst,
          cgstPaise: line.cgstPaise,
          sgstPaise: line.sgstPaise,
          igstPaise: line.igstPaise,
          totalPaise: deltaPaise,
          issuedAt,
        },
      });
      await this.queues.add(QUEUES.PDF, 'invoice', { kind: 'invoice', id: row.id } satisfies DocumentJob, { jobId: `pdf:invoice:${row.id}` });
    });
  }

  /** Voucher (itinerary + supplier confirmations) once the booking is fulfilled. */
  async queueVoucher(bookingId: string): Promise<void> {
    await this.queues.add(QUEUES.PDF, 'voucher', { kind: 'voucher', id: bookingId } satisfies DocumentJob, { jobId: `pdf:voucher:${bookingId}` });
  }

  // -- document generation (worker) ---------------------------------------------------

  async generate(job: DocumentJob): Promise<void> {
    if (job.kind === 'paid') return this.delivery.onPaid(job.id);
    if (job.kind === 'cancelled') return this.delivery.onCancelled(job.id, job.refundPaise, job.reason);
    if (job.kind === 'invoice') return this.generateInvoice(job.id);
    if (job.kind === 'credit_note') return this.generateCreditNote(job.id);
    return this.generateVoucher(job.id);
  }

  private async generateInvoice(id: string): Promise<void> {
    const inv = await this.prisma.invoice.findUniqueOrThrow({ where: { id } });
    if (inv.documentId) return;
    const lines = inv.lines as unknown as InvoiceLine[];
    const html = invoiceHtml({
      kind: inv.kind === 'SUPPLEMENTARY' ? 'SUPPLEMENTARY INVOICE' : 'TAX INVOICE',
      number: inv.number,
      issuedAt: inv.issuedAt,
      bookingRef: inv.bookingRef,
      supplier: { name: this.cfg.SUPPLIER_LEGAL_NAME, gstin: await this.taxRates.supplierGstin(inv.issuedAt), address: this.cfg.SUPPLIER_ADDRESS, stateCode: this.cfg.SUPPLIER_STATE_CODE },
      customer: { name: inv.customerName, gstin: inv.customerGstin, address: inv.customerAddress },
      placeOfSupply: inv.placeOfSupply,
      lines,
      cgstPaise: inv.cgstPaise,
      sgstPaise: inv.sgstPaise,
      igstPaise: inv.igstPaise,
      tcsPaise: inv.tcsPaise,
      roundingPaise: inv.totalPaise - (inv.subtotalPaise + inv.gstPaise + inv.tcsPaise),
      totalPaise: inv.totalPaise,
    });
    const doc = await this.store(`docs/invoices/${inv.financialYear}/${inv.number.replace(/\//g, '-')}`, 'INVOICE', 'booking', inv.bookingId, html);
    await this.prisma.invoice.update({ where: { id }, data: { documentId: doc } });
  }

  private async generateCreditNote(id: string): Promise<void> {
    const cn = await this.prisma.creditNote.findUniqueOrThrow({ where: { id }, include: { invoice: true } });
    if (cn.documentId) return;
    const inv = cn.invoice;
    const split = buildCreditNote({ gstPaise: inv.gstPaise, cgstPaise: inv.cgstPaise, sgstPaise: inv.sgstPaise, igstPaise: inv.igstPaise, totalPaise: inv.totalPaise, tcsPaise: inv.tcsPaise }, cn.amountPaise);
    const html = invoiceHtml({
      kind: 'CREDIT NOTE',
      number: cn.number,
      issuedAt: cn.issuedAt,
      bookingRef: inv.bookingRef,
      originalInvoiceNumber: inv.number,
      supplier: { name: this.cfg.SUPPLIER_LEGAL_NAME, gstin: await this.taxRates.supplierGstin(cn.issuedAt), address: this.cfg.SUPPLIER_ADDRESS, stateCode: this.cfg.SUPPLIER_STATE_CODE },
      customer: { name: inv.customerName, gstin: inv.customerGstin, address: inv.customerAddress },
      placeOfSupply: inv.placeOfSupply,
      lines: [{ description: cn.reason.replace(/\s*\[[^\]]+\]$/, ''), sac: '998555', taxablePaise: split.taxablePaise, gstRateBps: split.taxablePaise ? Math.round((split.gstPaise * 10_000) / split.taxablePaise) : 0, cgstPaise: split.cgstPaise, sgstPaise: split.sgstPaise, igstPaise: split.igstPaise, totalPaise: cn.amountPaise }],
      cgstPaise: split.cgstPaise,
      sgstPaise: split.sgstPaise,
      igstPaise: split.igstPaise,
      tcsPaise: 0,
      roundingPaise: 0,
      totalPaise: cn.amountPaise,
    });
    const doc = await this.store(`docs/credit-notes/${inv.financialYear}/${cn.number.replace(/\//g, '-')}`, 'CREDIT_NOTE', 'booking', inv.bookingId, html);
    await this.prisma.creditNote.update({ where: { id }, data: { documentId: doc } });
  }

  private async generateVoucher(bookingId: string): Promise<void> {
    const source = await this.bookings.invoiceSource(bookingId);
    if (source.category === 'club') return; // memberships get a certificate, never a travel voucher
    const reservations = await this.prisma.pnr.findMany({ where: { bookingId }, include: { tickets: true }, orderBy: { createdAt: 'asc' } });
    const html = voucherHtml({
      ref: source.ref,
      contact: source.contact,
      travellers: source.travellerNames,
      items: source.items
        .filter((i) => i.status !== 'CANCELLED')
        .map((i) => ({
          title: i.title,
          productType: i.productType,
          qty: i.qty,
          details: Object.entries(i.meta)
            .filter(([k, v]) => ['departureDate', 'checkIn', 'checkOut', 'nights', 'adults', 'children', 'rooms', 'cabin'].includes(k) && v !== null && v !== undefined)
            .map(([k, v]): [string, string] => [k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), String(v)]),
        })),
      reservations: reservations.filter((r) => r.status !== 'CANCELLED').map((r) => ({ kind: r.kind, supplier: r.supplier, ref: r.pnr })),
    });
    const existing = await this.prisma.document.findFirst({ where: { ownerType: 'booking', ownerId: bookingId, kind: 'VOUCHER' } });
    // A re-issued voucher (after a change) replaces the old one in place.
    await this.store(`docs/vouchers/${source.ref}`, 'VOUCHER', 'booking', bookingId, html, existing?.id);
  }

  private async store(keyBase: string, kind: string, ownerType: string, ownerId: string, html: string, replaceId?: string): Promise<string> {
    const rendered = await this.renderer.render(html);
    const key = `${keyBase}.${rendered.extension}`;
    await this.storage.put({ bucket: 'private', key, body: rendered.body, contentType: rendered.mime });
    if (replaceId) {
      await this.prisma.document.update({ where: { id: replaceId }, data: { key, mime: rendered.mime, sizeBytes: rendered.body.length } });
      return replaceId;
    }
    const id = uuid7();
    await this.prisma.document.create({ data: { id, ownerType, ownerId, kind, bucket: 'private', key, mime: rendered.mime, sizeBytes: rendered.body.length } });
    return id;
  }

  // -- reading ------------------------------------------------------------------

  async listForUser(userId: string) {
    const invoices = await this.prisma.invoice.findMany({ where: { userId }, orderBy: { issuedAt: 'desc' }, take: 100, include: { creditNotes: true } });
    // Self-heal: retry documents still missing after a minute (a failed job is otherwise never re-run).
    const stale = Date.now() - 60_000;
    for (const i of invoices.filter((x) => !x.documentId && x.issuedAt.getTime() < stale)) {
      await this.queues.add(QUEUES.PDF, 'invoice', { kind: 'invoice', id: i.id } satisfies DocumentJob, { jobId: `pdf:invoice:${i.id}:${Math.floor(Date.now() / 60_000)}` });
    }
    return invoices.map((i) => ({
      id: i.id,
      number: i.number,
      kind: i.kind,
      bookingRef: i.bookingRef,
      totalPaise: i.totalPaise,
      issuedAt: i.issuedAt,
      ready: !!i.documentId,
      creditNotes: i.creditNotes.map((c) => ({ id: c.id, number: c.number, amountPaise: c.amountPaise, ready: !!c.documentId })),
    }));
  }

  /** Short-lived signed URL to the PDF. Owner or finance/ops staff only (enforced by the controller). */
  async downloadUrl(kind: 'invoice' | 'credit-note', id: string, requester: { userId: string; staff: boolean }): Promise<{ url: string; expiresInSeconds: number }> {
    let documentId: string | null;
    let owner: string;
    if (kind === 'invoice') {
      const i = await this.prisma.invoice.findUnique({ where: { id } });
      if (!i) throw new AppError('NOT_FOUND', 'Invoice not found');
      documentId = i.documentId;
      owner = i.userId;
    } else {
      const c = await this.prisma.creditNote.findUnique({ where: { id }, include: { invoice: true } });
      if (!c) throw new AppError('NOT_FOUND', 'Credit note not found');
      documentId = c.documentId;
      owner = c.invoice.userId;
    }
    if (owner !== requester.userId && !requester.staff) throw new AppError('NOT_FOUND', 'Not found');
    if (!documentId) {
      // Self-heal (see voucherUrl). Generation is idempotent: it returns early once the document exists.
      const job: DocumentJob = kind === 'invoice' ? { kind: 'invoice', id } : { kind: 'credit_note', id };
      await this.queues.add(QUEUES.PDF, job.kind, job, { jobId: `pdf:${kind}:${id}:${Math.floor(Date.now() / 60_000)}` });
      throw new AppError('CONFLICT', 'The document is still being prepared. Try again shortly.');
    }
    const doc = await this.prisma.document.findUniqueOrThrow({ where: { id: documentId } });
    return { url: await this.signedUrl(doc.key, doc.key.split('/').pop()), expiresInSeconds: 300 };
  }

  /** Signs a download link; a storage outage (or missing credentials) must read as "try later", not as a server crash. */
  private async signedUrl(key: string, downloadName?: string): Promise<string> {
    try {
      return await this.storage.presignGet({ bucket: 'private', key, expiresSeconds: 300, downloadName });
    } catch (err) {
      this.logger.error(`could not sign a download link for ${key}: ${(err as Error).message}`);
      throw new AppError('SERVICE_UNAVAILABLE', 'Document downloads are temporarily unavailable. Please try again later or contact support.');
    }
  }

  async voucherUrl(bookingRef: string, requester: { userId: string; staff: boolean }) {
    const b = await this.bookings.findByRef(bookingRef);
    if (!b || (b.userId !== requester.userId && !requester.staff)) throw new AppError('NOT_FOUND', 'Booking not found');
    if (b.category === 'club') throw new AppError('CONFLICT', 'A membership has no travel voucher: your membership certificate is in Documents');
    // A final travel document: customers get it once the trip is fully paid.
    if (!requester.staff && b.paidPaise < b.totalPaise) throw new AppError('CONFLICT', 'Your voucher is shared once the trip is fully paid.');
    const doc = await this.prisma.document.findFirst({ where: { ownerType: 'booking', ownerId: b.id, kind: 'VOUCHER' } });
    if (!doc) {
      // Self-heal: a job that failed earlier (storage down, renderer crash) is retried when the customer asks again.
      await this.queues.add(QUEUES.PDF, 'voucher', { kind: 'voucher', id: b.id } satisfies DocumentJob, { jobId: `pdf:voucher:${b.id}:${Math.floor(Date.now() / 60_000)}` });
      throw new AppError('CONFLICT', 'Your voucher is being prepared. Try again shortly.');
    }
    return { url: await this.signedUrl(doc.key), expiresInSeconds: 300 };
  }

  // -- billing profile & exports ---------------------------------------------------

  getBillingProfile(userId: string) {
    return this.prisma.billingProfile.findUnique({ where: { userId } });
  }

  async saveBillingProfile(userId: string, input: { name: string; gstin?: string; stateCode: string; address?: string }) {
    const name = input.name.trim().replace(/\s+/gu, ' ');
    const gstin = input.gstin?.trim().toUpperCase();
    const address = input.address?.trim();
    if (!name) throw new AppError('VALIDATION_FAILED', 'Invoice name is required');
    if (!(input.stateCode in GST_STATES)) throw new AppError('VALIDATION_FAILED', 'Unknown GST state code');
    if (gstin && !isValidGstinFormat(gstin)) throw new AppError('VALIDATION_FAILED', 'GSTIN is not valid');
    if (gstin && gstin.slice(0, 2) !== input.stateCode) throw new AppError('VALIDATION_FAILED', 'GSTIN does not belong to the selected state');
    const data = { name, gstin: gstin ?? null, stateCode: input.stateCode, address: address || null };
    return this.prisma.billingProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }

  /** Rows for GSTR-1: one row per invoice-rate combination for the month (IST). */
  async gstr1Rows(month: string) {
    const [y, m] = month.split('-').map(Number);
    if (!y || !m || m < 1 || m > 12) throw new AppError('VALIDATION_FAILED', 'month must be YYYY-MM');
    const from = new Date(Date.UTC(y, m - 1, 1) - 330 * 60_000);
    const to = new Date(Date.UTC(y, m, 1) - 330 * 60_000);
    const [invoices, notes] = await Promise.all([
      this.prisma.invoice.findMany({ where: { issuedAt: { gte: from, lt: to }, status: 'ISSUED' } }),
      this.prisma.creditNote.findMany({ where: { issuedAt: { gte: from, lt: to } }, include: { invoice: true } }),
    ]);
    const rows = invoices.flatMap((i) => {
      const lines = i.lines as unknown as InvoiceLine[];
      const byRate = new Map<number, { taxable: number; cgst: number; sgst: number; igst: number }>();
      for (const l of lines) {
        const g = byRate.get(l.gstRateBps) ?? { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
        g.taxable += l.taxablePaise;
        g.cgst += l.cgstPaise;
        g.sgst += l.sgstPaise;
        g.igst += l.igstPaise;
        byRate.set(l.gstRateBps, g);
      }
      return [...byRate.entries()].map(([rateBps, g]) => ({
        number: i.number,
        issuedAt: i.issuedAt,
        customerName: i.customerName,
        customerGstin: i.customerGstin,
        placeOfSupply: i.placeOfSupply,
        taxablePaise: g.taxable,
        rateBps,
        cgstPaise: g.cgst,
        sgstPaise: g.sgst,
        igstPaise: g.igst,
        invoiceValuePaise: i.totalPaise,
      }));
    });
    const creditNotes = notes.map((n) => {
      const split = buildCreditNote({ gstPaise: n.invoice.gstPaise, cgstPaise: n.invoice.cgstPaise, sgstPaise: n.invoice.sgstPaise, igstPaise: n.invoice.igstPaise, totalPaise: n.invoice.totalPaise, tcsPaise: n.invoice.tcsPaise }, n.amountPaise);
      return {
        number: n.number,
        originalInvoiceNumber: n.invoice.number,
        issuedAt: n.issuedAt,
        customerName: n.invoice.customerName,
        customerGstin: n.invoice.customerGstin,
        placeOfSupply: n.invoice.placeOfSupply,
        taxablePaise: split.taxablePaise,
        rateBps: split.taxablePaise ? Math.round((split.gstPaise * 10_000) / split.taxablePaise) : 0,
        cgstPaise: split.cgstPaise,
        sgstPaise: split.sgstPaise,
        igstPaise: split.igstPaise,
        invoiceValuePaise: n.amountPaise,
      };
    });
    return { rows, creditNotes };
  }
}

export type { InvoiceDraft };
