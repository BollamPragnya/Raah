import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser, hasAnyRole } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { BookingFacade, LinkBooking } from '../../booking';
import { CrmFacade } from '../../crm';
import { IdentityDirectory } from '../../identity';
import { BookingNotifier, MessageDocument } from '../../notifications';
import { TaxRatesService } from '../../pricing';
import { cancellationHtml, confirmationHtml, IssuerBlock, itineraryHtml, membershipHtml, receiptHtml } from '../infrastructure/html-templates';
import { PDF_RENDERER, PdfRenderer } from '../infrastructure/pdf-renderer';
import type { DocumentJob } from './invoice.service';

/** Documents our team uploads; the rest are generated. */
export const UPLOAD_KINDS = ['HOTEL_VOUCHER', 'TRANSFER_VOUCHER', 'ACTIVITY_VOUCHER', 'TICKET', 'OTHER'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];
/** Final travel documents: the customer sees them only once the trip is fully paid (and, for uploads, sent). */
const FINAL = new Set(['ITINERARY', 'VOUCHER', 'HOTEL_VOUCHER', 'TRANSFER_VOUCHER', 'ACTIVITY_VOUCHER', 'TICKET', 'OTHER']);
/** What must be uploaded before "Send documents" for each category. */
const REQUIRED: Record<string, UploadKind[]> = { packages: ['HOTEL_VOUCHER'], experiences: ['ACTIVITY_VOUCHER'], cruises: ['TICKET'] };
const LABEL: Record<string, string> = {
  CONFIRMATION: 'Booking confirmation',
  RECEIPT: 'Payment receipt',
  INVOICE: 'Tax invoice',
  CREDIT_NOTE: 'Credit note',
  CANCELLATION_NOTE: 'Cancellation note',
  ITINERARY: 'Itinerary',
  VOUCHER: 'Travel voucher',
  HOTEL_VOUCHER: 'Hotel voucher',
  TRANSFER_VOUCHER: 'Transfer voucher',
  ACTIVITY_VOUCHER: 'Activity voucher',
  TICKET: 'Ticket',
  OTHER: 'Document',
};
const DAY = 86_400_000;
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

type Doc = { id: string; kind: string; title: string | null; bucket: string; key: string; mime: string; createdAt: Date; uploadedBy: string | null };

/**
 * Everything the customer receives about a booking, and when (Shipping & Delivery Policy):
 *  - advance paid: booking confirmation + receipt;  fully paid: receipt (+ tax invoice);
 *  - staff "Send documents" (fully paid, required vouchers uploaded): itinerary + vouchers/tickets;
 *  - cancelled: cancellation note with the refund and its timeline;
 *  - jobs: staff alert when documents are not sent close to travel, trip reminder one to two days before.
 * Documents are PDFs in private storage, opened only through short-lived signed links. Every message goes through the
 * BookingNotifier (email + WhatsApp, logged, never twice).
 */
@Injectable()
export class BookingDeliveryService implements OnModuleInit {
  private readonly logger = new Logger(BookingDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly notifier: BookingNotifier,
    private readonly directory: IdentityDirectory,
    private readonly crm: CrmFacade,
    private readonly taxRates: TaxRatesService,
    private readonly queues: QueueService,
    private readonly scheduled: ScheduledJobs,
    private readonly audit: AuditService,
    @Inject(PDF_RENDERER) private readonly renderer: PdfRenderer,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('bookings.docs-alert', '30 8 * * *', () => this.alertDocsNotSent());
    this.scheduled.register('bookings.trip-reminder', '30 9 * * *', () => this.tripReminders());
  }

  // -- triggers (queued from events; generated in the PDF worker) ------------------------------------------

  queuePaid(paymentOrderId: string) {
    return this.queues.add(QUEUES.PDF, 'paid', { kind: 'paid', id: paymentOrderId } satisfies DocumentJob, { jobId: `pdf:paid:${paymentOrderId}` });
  }

  queueCancelled(bookingId: string, refundPaise: number, reason: string, eventId: string) {
    return this.queues.add(QUEUES.PDF, 'cancelled', { kind: 'cancelled', id: bookingId, refundPaise, reason } satisfies DocumentJob, { jobId: `pdf:cancelled:${eventId}` });
  }

  /** A payment was captured: confirmation (first payment) + receipt, then the advance-paid or fully-paid message. */
  async onPaid(paymentOrderId: string): Promise<void> {
    const order = await this.prisma.paymentOrder.findUnique({ where: { id: paymentOrderId }, include: { attempts: { where: { status: 'CAPTURED' }, take: 1 } } });
    if (!order || order.status !== 'CAPTURED') return;
    const b = await this.mustBooking({ id: order.bookingId });
    // Read what has been captured rather than the booking's counter: the booking may not have applied it yet.
    const captured = await this.prisma.paymentOrder.findMany({ where: { bookingId: b.id, status: 'CAPTURED' }, orderBy: { capturedAt: 'asc' } });
    const paid = captured.filter((o) => (o.capturedAt ?? o.createdAt) <= (order.capturedAt ?? order.createdAt)).reduce((s, o) => s + o.amountPaise, 0);
    const first = captured[0]?.id === order.id;
    const fully = paid >= b.totalPaise;
    const customer = await this.customerName(b.userId);
    const issuer = await this.issuer();
    const docs: MessageDocument[] = [];

    const membership = first && b.category === 'club' ? await this.membershipMeta(b.id) : undefined;
    if (membership) {
      docs.push(
        await this.storeOnce(b, 'CONFIRMATION', `docs/memberships/${b.ref}`, 'Membership certificate', () =>
          membershipHtml({ ref: b.ref, issuer, issuedAt: order.capturedAt ?? new Date(), customer, ...membership, pricePaise: b.totalPaise }),
        ),
      );
    } else if (first && b.category !== 'club') {
      const meta = await this.tripMeta(b.id);
      const balanceDueOn = b.tripStartDate ? ymd(new Date(b.tripStartDate.getTime() - this.cfg.BALANCE_DUE_DAYS_BEFORE_TRIP * DAY)) : null;
      docs.push(
        await this.storeOnce(b, 'CONFIRMATION', `docs/confirmations/${b.ref}`, LABEL.CONFIRMATION, () =>
          confirmationHtml({ ref: b.ref, issuer, issuedAt: new Date(), customer, trip: b.title, travelFrom: ymd(b.tripStartDate), travelTo: meta.travelTo, travellers: meta.travellers, tripPricePaise: b.totalPaise - b.tcsPaise, tcsPaise: b.tcsPaise, totalPaise: b.totalPaise, paidPaise: paid, balancePaise: Math.max(0, b.totalPaise - paid), balanceDueOn: fully ? null : balanceDueOn }),
        ),
      );
    }
    const label = order.purpose === 'BALANCE' ? 'Balance' : order.purpose === 'TOKEN' ? 'Advance' : 'Payment';
    docs.push(
      await this.storeOnce(b, 'RECEIPT', `docs/receipts/${b.ref}-${order.id}`, `${LABEL.RECEIPT} (${label.toLowerCase()})`, () =>
        receiptHtml({ ref: b.ref, issuer, receiptNo: `${b.ref}-${captured.findIndex((o) => o.id === order.id) + 1}`, paidAt: order.capturedAt ?? new Date(), customer, trip: b.title, label, amountPaise: order.amountPaise, method: order.method, gatewayPaymentId: order.attempts[0]?.gatewayPaymentId ?? null, totalPaise: b.totalPaise, paidPaise: paid }),
      ),
    );
    if (fully) {
      const invoice = await this.prisma.document.findFirst({ where: { ownerType: 'booking', ownerId: b.id, kind: 'INVOICE' }, orderBy: { createdAt: 'desc' } });
      if (invoice) docs.push(this.asMessageDoc(invoice));
    }
    await this.notifier.notify({
      bookingId: b.id,
      userId: b.userId,
      event: fully ? 'booking.fully_paid' : 'booking.advance_paid',
      occurrence: order.id,
      to: b.contact,
      data: { name: customer, ref: b.ref, title: b.title, amountRupees: Math.round(order.amountPaise / 100).toLocaleString('en-IN'), balanceRupees: Math.round(Math.max(0, b.totalPaise - paid) / 100).toLocaleString('en-IN'), travelFrom: ymd(b.tripStartDate) ?? 'your travel date' },
      documents: docs,
    });
  }

  async onCancelled(bookingId: string, refundPaise: number, reason: string): Promise<void> {
    const b = await this.mustBooking({ id: bookingId });
    const customer = await this.customerName(b.userId);
    const paid = b.paidPaise;
    const doc = await this.storeOnce(b, 'CANCELLATION_NOTE', `docs/cancellations/${b.ref}`, LABEL.CANCELLATION_NOTE, async () =>
      cancellationHtml({ ref: b.ref, issuer: await this.issuer(), issuedAt: new Date(), customer, trip: b.title, reason, paidPaise: paid, chargesPaise: Math.max(0, paid - refundPaise), refundPaise, refundDays: '10' }),
    );
    await this.notifier.notify({ bookingId: b.id, userId: b.userId, event: 'booking.cancellation_note', to: b.contact, data: { name: customer, ref: b.ref, title: b.title, refundRupees: Math.round(refundPaise / 100).toLocaleString('en-IN') }, documents: [doc] });
  }

  // -- staff: documents, checklist, send ---------------------------------------------------------------------

  private canManage(actor: AuthUser, b: LinkBooking): boolean {
    return hasAnyRole(actor, ['ADMIN', 'OPS_MANAGER']) || (hasAnyRole(actor, ['CONSULTANT']) && b.createdBy === actor.sub);
  }

  private canRead(actor: AuthUser, b: LinkBooking): boolean {
    return this.canManage(actor, b) || hasAnyRole(actor, ['FINANCE', 'SUPPORT_AGENT']);
  }

  /** Documents, the upload checklist and every message sent, for the staff booking page. */
  async staffView(actor: AuthUser, ref: string) {
    const b = await this.mustBooking({ ref });
    if (!this.canRead(actor, b)) throw new AppError('NOT_FOUND', 'Booking not found');
    const docs = await this.docsOf(b.id);
    const required = REQUIRED[b.category ?? ''] ?? [];
    const fullyPaid = b.paidPaise >= b.totalPaise && b.totalPaise > 0;
    const checklist = [
      { kind: 'ITINERARY', label: 'Itinerary', required: true, done: true, auto: true },
      ...UPLOAD_KINDS.filter((k) => k !== 'OTHER').map((k) => ({ kind: k, label: LABEL[k]!, required: required.includes(k), done: docs.some((d) => d.kind === k), auto: false })),
    ];
    const missing = checklist.filter((c) => c.required && !c.done).map((c) => c.label);
    const log = await this.notifier.log(b.id);
    return {
      ref: b.ref,
      fullyPaid,
      docsSentAt: b.docsSentAt,
      canManage: this.canManage(actor, b),
      canSend: fullyPaid && missing.length === 0,
      blockers: [...(fullyPaid ? [] : ['The trip is not fully paid yet']), ...missing.map((m) => `${m} not uploaded`)],
      checklist,
      documents: docs.map((d) => ({ id: d.id, kind: d.kind, title: d.title ?? LABEL[d.kind] ?? d.kind, mime: d.mime, createdAt: d.createdAt, uploaded: !!d.uploadedBy })),
      messages: log.map((l) => ({ id: l.id, event: l.event, channel: l.channel, to: l.toAddress, status: l.status, providerMessageId: l.providerMessageId, attempts: l.attempts, error: l.error, at: l.createdAt, updatedAt: l.updatedAt, documents: ((l.payload as { documents?: MessageDocument[] } | null)?.documents ?? []).map((d) => d.filename) })),
    };
  }

  /** Attaches a file uploaded through media/presign (purpose BOOKING_DOCUMENT) to the booking. */
  async attach(actor: AuthUser, ref: string, input: { assetId: string; kind: UploadKind; title?: string }) {
    const b = await this.mustBooking({ ref });
    if (!this.canManage(actor, b)) throw new AppError('FORBIDDEN', 'Only the consultant who booked this trip or a manager can add its documents');
    const media = await this.prisma.media.findUnique({ where: { id: input.assetId } });
    if (!media || media.purpose !== 'BOOKING_DOCUMENT' || media.status !== 'READY') throw new AppError('VALIDATION_FAILED', 'Upload the file first (PDF, JPG or PNG up to 10 MB)');
    if (media.uploadedBy && media.uploadedBy !== actor.sub && !hasAnyRole(actor, ['ADMIN', 'OPS_MANAGER'])) throw new AppError('FORBIDDEN', 'That file was uploaded by someone else');
    const id = uuid7();
    await this.prisma.document.create({ data: { id, ownerType: 'booking', ownerId: b.id, kind: input.kind, title: input.title?.trim() || LABEL[input.kind], bucket: media.bucket, key: media.key, mime: media.mime, sizeBytes: media.sizeBytes, uploadedBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: 'booking.document.attach', entityType: 'booking', entityId: b.id, after: { documentId: id, kind: input.kind } });
    return { id };
  }

  async remove(actor: AuthUser, ref: string, documentId: string): Promise<void> {
    const b = await this.mustBooking({ ref });
    if (!this.canManage(actor, b)) throw new AppError('FORBIDDEN', 'Not allowed');
    const doc = await this.prisma.document.findFirst({ where: { id: documentId, ownerType: 'booking', ownerId: b.id } });
    if (!doc || !doc.uploadedBy) throw new AppError('NOT_FOUND', 'Only uploaded documents can be removed');
    await this.prisma.document.delete({ where: { id: doc.id } });
    await this.audit.record({ actorId: actor.sub, action: 'booking.document.remove', entityType: 'booking', entityId: b.id, before: { documentId, kind: doc.kind } });
  }

  /** "Send documents to customer": itinerary (generated now) + every uploaded voucher and ticket. Fully paid only. */
  async send(actor: AuthUser, ref: string) {
    const view = await this.staffView(actor, ref);
    if (!view.canManage) throw new AppError('FORBIDDEN', 'Only the consultant who booked this trip or a manager can send its documents');
    if (!view.canSend) throw new AppError('CONFLICT', view.blockers.join('; '));
    const b = await this.mustBooking({ ref });
    const itinerary = await this.storeItinerary(b);
    const uploads = (await this.docsOf(b.id)).filter((d) => d.uploadedBy);
    const customer = await this.customerName(b.userId);
    const results = await this.notifier.notify({
      bookingId: b.id,
      userId: b.userId,
      event: 'booking.documents',
      occurrence: `send-${Date.now()}`,
      to: b.contact,
      data: { name: customer, ref: b.ref, title: b.title, travelFrom: ymd(b.tripStartDate) ?? 'your travel date', count: String(uploads.length + 1) },
      documents: [itinerary, ...uploads.map((d) => this.asMessageDoc(d))],
    });
    await this.bookings.markDocsSent(b.id, actor.sub);
    await this.audit.record({ actorId: actor.sub, action: 'booking.documents.send', entityType: 'booking', entityId: b.id, after: { documents: uploads.length + 1, resend: !!b.docsSentAt } });
    return { results };
  }

  async staffDownload(actor: AuthUser, ref: string, documentId: string) {
    const b = await this.mustBooking({ ref });
    if (!this.canRead(actor, b)) throw new AppError('NOT_FOUND', 'Booking not found');
    return this.download(b.id, documentId);
  }

  // -- customer: My Bookings ------------------------------------------------------------------------------------

  /** The customer's documents: payment papers always; final travel documents once fully paid (and, if uploaded, sent). */
  async customerDocuments(userId: string, ref: string) {
    const b = await this.mustBooking({ ref });
    if (b.userId !== userId) throw new AppError('NOT_FOUND', 'Booking not found');
    const fullyPaid = b.paidPaise >= b.totalPaise && b.totalPaise > 0;
    const docs = (await this.docsOf(b.id)).filter((d) => !FINAL.has(d.kind) || (fullyPaid && (d.kind === 'VOUCHER' || !!b.docsSentAt)));
    return { fullyPaid, docsSentAt: b.docsSentAt, documents: docs.map((d) => ({ id: d.id, kind: d.kind, title: d.title ?? LABEL[d.kind] ?? d.kind, createdAt: d.createdAt })) };
  }

  async customerDownload(userId: string, ref: string, documentId: string) {
    const visible = await this.customerDocuments(userId, ref);
    if (!visible.documents.some((d) => d.id === documentId)) throw new AppError('NOT_FOUND', 'Document not found');
    const b = await this.mustBooking({ ref });
    return this.download(b.id, documentId);
  }

  // -- jobs ------------------------------------------------------------------------------------------------------

  /** Consultant trips this close with no documents sent: one operations task each. */
  async alertDocsNotSent(now = new Date()): Promise<number> {
    const until = new Date(now.getTime() + this.cfg.DOCS_ALERT_DAYS * DAY);
    const due = await this.prisma.booking.findMany({ where: { status: { in: ['CONFIRMED', 'FULFILLED'] }, docsSentAt: null, createdBy: { not: null }, NOT: { category: 'club' }, tripStartDate: { gte: new Date(now.toISOString().slice(0, 10)), lte: until } }, select: { id: true, ref: true, userId: true, contactPhone: true, tripStartDate: true } });
    let n = 0;
    for (const b of due) {
      if (await this.prisma.opsTask.findFirst({ where: { bookingId: b.id, kind: 'DOCS_NOT_SENT' } })) continue;
      await this.crm.createOpsTask({ kind: 'DOCS_NOT_SENT', title: `Send the travel documents for ${b.ref}`, notes: `Trip starts ${ymd(b.tripStartDate)} and the documents have not been sent.`, bookingId: b.id, bookingRef: b.ref, userId: b.userId, phone: b.contactPhone ?? undefined, dueAt: new Date(now.getTime() + DAY) });
      n++;
    }
    return n;
  }

  /** One to two days before departure: the trip reminder with our emergency number. Once per booking. */
  async tripReminders(now = new Date()): Promise<number> {
    const today = new Date(now.toISOString().slice(0, 10));
    const due = await this.prisma.booking.findMany({ where: { status: { in: ['CONFIRMED', 'FULFILLED'] }, NOT: { category: 'club' }, tripStartDate: { gte: new Date(today.getTime() + DAY), lte: new Date(today.getTime() + 2 * DAY) } }, select: { id: true } });
    let n = 0;
    for (const { id } of due) {
      const b = await this.mustBooking({ id });
      const res = await this.notifier.notify({ bookingId: b.id, userId: b.userId, event: 'booking.trip_reminder', to: b.contact, data: { name: await this.customerName(b.userId), ref: b.ref, title: b.title, travelFrom: ymd(b.tripStartDate) ?? '', emergency: this.cfg.SUPPORT_PHONE } });
      if (res.some((r) => r.status === 'QUEUED' || r.status === 'SKIPPED')) n++;
    }
    return n;
  }

  // -- internals -------------------------------------------------------------------------------------------------

  private async mustBooking(by: { ref?: string; id?: string }): Promise<LinkBooking> {
    const b = await this.bookings.linkBooking(by.ref ? { ref: by.ref.trim().toUpperCase() } : by);
    if (!b) throw new AppError('NOT_FOUND', 'Booking not found');
    return b;
  }

  /** What the certificate shows, from the membership item (VIP years run from the day of payment). */
  private async membershipMeta(bookingId: string) {
    const item = await this.prisma.bookingItem.findFirst({ where: { bookingId }, orderBy: { id: 'asc' } });
    const m = ((item?.meta ?? {}) as { membership?: { number: string; plan: string; tenureYears?: number; lifetime?: boolean; seats?: number; seatType?: string | null; companyName?: string | null } }).membership;
    if (!m || item?.productType !== 'CLUB_PLAN') return undefined;
    return { number: m.number, plan: m.plan, tenureYears: m.tenureYears ?? 0, lifetime: !!m.lifetime, seats: m.seats ?? 1, seatType: m.seatType ?? null, companyName: m.companyName ?? null };
  }

  private async customerName(userId: string): Promise<string> {
    return (await this.directory.getContact(userId))?.name ?? 'Traveller';
  }

  private async issuer(): Promise<IssuerBlock> {
    return { name: this.cfg.SUPPLIER_LEGAL_NAME, address: this.cfg.SUPPLIER_ADDRESS, gstin: await this.taxRates.supplierGstin(), phone: this.cfg.SUPPORT_PHONE };
  }

  private async tripMeta(bookingId: string): Promise<{ travellers: string; travelTo: string | null; productType: string; productId: string }> {
    const src = await this.bookings.invoiceSource(bookingId);
    const item = src.items[0];
    const m = (item?.meta ?? {}) as { adults?: number; children?: number; travelTo?: string | null };
    const people = src.travellerNames.length ? src.travellerNames.join(', ') : `${m.adults ?? item?.qty ?? 1} adult(s)${m.children ? `, ${m.children} child(ren)` : ''}`;
    return { travellers: people, travelTo: m.travelTo ?? null, productType: item?.productType ?? '', productId: item?.productId ?? '' };
  }

  /** The itinerary from the package's day plan (or a short summary for tailor-made trips), regenerated on every send. */
  private async storeItinerary(b: LinkBooking): Promise<MessageDocument> {
    const meta = await this.tripMeta(b.id);
    const pkg = meta.productType === 'PACKAGE' ? await this.prisma.package.findUnique({ where: { id: meta.productId }, include: { days: { orderBy: { dayNumber: 'asc' } } } }) : null;
    const start = b.tripStartDate;
    const html = itineraryHtml({
      ref: b.ref,
      issuer: await this.issuer(),
      issuedAt: new Date(),
      trip: b.title,
      travelFrom: ymd(start),
      travelTo: meta.travelTo,
      travellers: meta.travellers,
      days: (pkg?.days ?? []).map((d) => ({ day: d.dayNumber, date: start ? ymd(new Date(start.getTime() + (d.dayNumber - 1) * DAY)) : null, title: d.title, description: d.description, activities: ((d.activities as Array<{ title?: string } | string> | null) ?? []).map((a) => (typeof a === 'string' ? a : (a.title ?? ''))).filter(Boolean) })),
      inclusions: pkg?.inclusions ?? [],
      exclusions: pkg?.exclusions ?? [],
    });
    const existing = await this.prisma.document.findFirst({ where: { ownerType: 'booking', ownerId: b.id, kind: 'ITINERARY' } });
    return this.store(b, 'ITINERARY', `docs/itineraries/${b.ref}`, LABEL.ITINERARY!, html, existing?.id);
  }

  /** Generates a document once (a redelivered event reuses it). */
  private async storeOnce(b: LinkBooking, kind: string, keyBase: string, title: string, html: () => string | Promise<string>): Promise<MessageDocument> {
    const existing = await this.prisma.document.findFirst({ where: { ownerType: 'booking', ownerId: b.id, kind, key: { startsWith: keyBase } } });
    if (existing) return this.asMessageDoc(existing);
    return this.store(b, kind, keyBase, title, await html());
  }

  private async store(b: LinkBooking, kind: string, keyBase: string, title: string, html: string, replaceId?: string): Promise<MessageDocument> {
    const rendered = await this.renderer.render(html);
    const key = `${keyBase}.${rendered.extension}`;
    await this.storage.put({ bucket: 'private', key, body: rendered.body, contentType: rendered.mime });
    const data = { key, mime: rendered.mime, sizeBytes: rendered.body.length, title };
    const doc = replaceId
      ? await this.prisma.document.update({ where: { id: replaceId }, data })
      : await this.prisma.document.create({ data: { id: uuid7(), ownerType: 'booking', ownerId: b.id, kind, bucket: 'private', ...data } });
    return this.asMessageDoc(doc);
  }

  private asMessageDoc(d: { kind: string; title: string | null; bucket: string; key: string; mime: string }): MessageDocument {
    const ext = d.key.split('.').pop() ?? 'pdf';
    const name = (d.title ?? LABEL[d.kind] ?? d.kind).replace(/[^\w\s()-]/g, '').trim().replace(/\s+/g, '-');
    return { bucket: d.bucket, key: d.key, mime: d.mime, filename: `${name}.${ext}` };
  }

  private docsOf(bookingId: string): Promise<Doc[]> {
    return this.prisma.document.findMany({ where: { ownerType: 'booking', ownerId: bookingId }, orderBy: { createdAt: 'asc' }, select: { id: true, kind: true, title: true, bucket: true, key: true, mime: true, createdAt: true, uploadedBy: true } });
  }

  private async download(bookingId: string, documentId: string) {
    const d = await this.prisma.document.findFirst({ where: { id: documentId, ownerType: 'booking', ownerId: bookingId } });
    if (!d) throw new AppError('NOT_FOUND', 'Document not found');
    const m = this.asMessageDoc(d);
    return { url: await this.storage.presignGet({ bucket: d.bucket as 'public' | 'private', key: d.key, expiresSeconds: 300, downloadName: m.filename }), expiresInSeconds: 300 };
  }
}
