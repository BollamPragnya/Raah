import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { BookingFacade } from '../../booking';
import { IdentityDirectory } from '../../identity';
import { issueLinkToken, parseLinkToken, verifyLinkToken } from '../domain/link-token';

const ESCALATE_AFTER_MS = 2 * 3600_000;
const LINK_TTL_MS = 7 * 86_400_000;
const PARTNER_PRODUCTS = new Set(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'ROOM_TYPE']);

export interface PartnerContactInput {
  name: string;
  phone?: string;
  email?: string;
  whatsapp?: string;
  productType?: string;
  productId?: string;
  destinationId?: string;
  active?: boolean;
}

export type PartnerResponse = 'CONFIRM' | 'DECLINE' | 'BLOCK_DATES';

/** A partner has 2 hours; this is how close to the deadline counts as "due soon" (the portal turns the timer red). */
export const SLA_WARN_MS = 30 * 60_000;

export type SlaState = 'ON_TRACK' | 'DUE_SOON' | 'OVERDUE' | 'ANSWERED';

/** Where a request stands against its answer-by time. Answered requests no longer count down. */
export function slaState(r: { status: string; escalateAt: Date }, now = new Date()): { slaState: SlaState; slaDueAt: string; slaSecondsLeft: number } {
  const msLeft = r.escalateAt.getTime() - now.getTime();
  const open = r.status === 'PENDING' || r.status === 'ESCALATED';
  const state: SlaState = !open ? 'ANSWERED' : r.status === 'ESCALATED' || msLeft <= 0 ? 'OVERDUE' : msLeft <= SLA_WARN_MS ? 'DUE_SOON' : 'ON_TRACK';
  return { slaState: state, slaDueAt: r.escalateAt.toISOString(), slaSecondsLeft: Math.trunc(msLeft / 1000) };
}

/**
 * Phase 1 partner handling without a portal: each booking item that has a
 * partner contact gets a signed, single-use link by WhatsApp/email. The
 * partner confirms, declines or blocks dates; silence for 2 hours escalates to
 * ops. The data model is the one the Phase 2 partner portal will reuse.
 */
@Injectable()
export class PartnerService implements OnModuleInit {
  private readonly logger = new Logger(PartnerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly directory: IdentityDirectory,
    private readonly queues: QueueService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly scheduled: ScheduledJobs,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('partner.escalate-silent', '*/5 * * * *', () => this.escalateSilent());
  }

  // -- requesting confirmation ----------------------------------------------------

  /** Called when a booking is confirmed: one request per partner-backed item. */
  async requestForBooking(bookingId: string): Promise<number> {
    const source = await this.bookings.invoiceSource(bookingId);
    let created = 0;
    for (const item of source.items.filter((i) => PARTNER_PRODUCTS.has(i.productType) && i.status !== 'CANCELLED')) {
      const partners = await this.partnersFor(item.productType, item.productId, (item.meta as { destinationId?: string }).destinationId, (item.meta as { propertyId?: string }).propertyId);
      for (const partner of partners) {
        const already = await this.prisma.confirmationRequest.findFirst({ where: { bookingId, bookingItemId: item.id, partnerId: partner.id, status: { not: 'DECLINED' } } });
        if (already) continue;
        await this.createAndSend(partner, { bookingId, bookingItemId: item.id, summary: summaryOf(source, item) });
        created++;
      }
    }
    return created;
  }

  /** Staff can re-send (new link, old one stops working). */
  async resend(actor: AuthUser, requestId: string): Promise<void> {
    const req = await this.prisma.confirmationRequest.findUnique({ where: { id: requestId } });
    if (!req) throw new AppError('NOT_FOUND', 'Request not found');
    const partner = await this.prisma.partnerContact.findUniqueOrThrow({ where: { id: req.partnerId } });
    await this.prisma.confirmationRequest.update({ where: { id: requestId }, data: { status: 'PENDING', respondedAt: null, escalateAt: new Date(Date.now() + ESCALATE_AFTER_MS) } });
    await this.send(partner, req.id, req.bookingId, (req.summary ?? {}) as Record<string, unknown>);
    await this.audit.record({ actorId: actor.sub, action: 'partner.resend', entityType: 'confirmation_request', entityId: requestId });
  }

  private async createAndSend(partner: { id: string; name: string; phone: string | null; email: string | null; whatsapp: string | null }, args: { bookingId: string; bookingItemId: string; summary: Record<string, unknown> }) {
    const id = uuid7();
    await this.prisma.confirmationRequest.create({
      data: {
        id,
        bookingId: args.bookingId,
        bookingItemId: args.bookingItemId,
        partnerId: partner.id,
        tokenHash: `pending:${id}`, // replaced by the real hash in send(); unique per row
        summary: args.summary as Prisma.InputJsonValue,
        escalateAt: new Date(Date.now() + ESCALATE_AFTER_MS),
      },
    });
    await this.send(partner, id, args.bookingId, args.summary);
    await this.prisma.inTransaction((tx) =>
      this.outbox.publish(tx, { name: 'partner.confirmation_requested', payload: { requestId: id, bookingId: args.bookingId }, aggregateType: 'booking', aggregateId: args.bookingId }),
    );
  }

  /** Issues a fresh signed token (invalidating any earlier one by replacing the stored hash) and sends it. */
  private async send(partner: { name: string; phone: string | null; email: string | null; whatsapp: string | null }, requestId: string, bookingId: string, summary: Record<string, unknown>): Promise<void> {
    const token = issueLinkToken(this.cfg.LINK_HMAC_SECRET, { requestId, bookingId, expiresAt: Date.now() + LINK_TTL_MS });
    await this.prisma.confirmationRequest.update({ where: { id: requestId }, data: { tokenHash: sha256(token) } });
    const link = `${this.cfg.PARTNER_WEB_URL.replace(/\/$/, '')}/confirm/${token}`;
    const data = { partnerName: partner.name, link, ...flat(summary) };
    const jobs: NotificationJob[] = [];
    const wa = partner.whatsapp ?? partner.phone;
    if (wa) jobs.push({ kind: 'direct', channel: 'WHATSAPP', to: wa, templateKey: 'partner.confirmation_request', data });
    if (partner.email) jobs.push({ kind: 'direct', channel: 'EMAIL', to: partner.email, templateKey: 'partner.confirmation_request', data });
    if (jobs.length === 0) this.logger.warn(`partner ${partner.name} has no reachable contact for request ${requestId}`);
    for (const j of jobs) await this.queues.add(QUEUES.NOTIFICATIONS, 'partner.confirmation_request', j);
  }

  // -- partner side (public, token-authenticated) ----------------------------------------

  async view(token: string) {
    const req = await this.resolve(token);
    return { status: req.status, summary: req.summary, respondedAt: req.respondedAt, ...slaState(req) };
  }

  /** Single use: the status flip is an atomic compare-and-set, so a double-click or replay cannot respond twice. */
  async respond(token: string, input: { action: PartnerResponse; note?: string; blockFrom?: string; blockTo?: string }) {
    return this.applyResponse(await this.resolve(token), input);
  }

  private async applyResponse(req: { id: string; bookingId: string }, input: { action: PartnerResponse; note?: string; blockFrom?: string; blockTo?: string }) {
    const status = input.action === 'CONFIRM' ? 'CONFIRMED' : input.action === 'DECLINE' ? 'DECLINED' : 'DATES_BLOCKED';
    if (input.action === 'BLOCK_DATES' && (!input.blockFrom || !input.blockTo)) throw new AppError('VALIDATION_FAILED', 'Give the dates you cannot host');
    // Declining leaves a guest without a host: ops need to know why to fix it.
    if (input.action === 'DECLINE' && (input.note ?? '').trim().length < 3) throw new AppError('VALIDATION_FAILED', 'Tell us why you are declining');

    const { count } = await this.prisma.confirmationRequest.updateMany({
      where: { id: req.id, status: { in: ['PENDING', 'ESCALATED'] } },
      data: { status, respondedAt: new Date(), response: { note: input.note?.trim() || null, blockFrom: input.blockFrom ?? null, blockTo: input.blockTo ?? null } as Prisma.InputJsonValue },
    });
    if (count !== 1) throw new AppError('LINK_INVALID', 'This link has already been used');

    await this.prisma.inTransaction((tx) =>
      this.outbox.publish(tx, { name: 'partner.confirmation_responded', payload: { requestId: req.id, bookingId: req.bookingId, response: status, reason: status === 'CONFIRMED' ? undefined : input.note?.trim() }, aggregateType: 'booking', aggregateId: req.bookingId }),
    );
    if (status !== 'CONFIRMED') await this.alertOps(req.bookingId, `Partner ${status === 'DECLINED' ? 'declined' : 'blocked dates for'} a booking${input.note?.trim() ? `: ${input.note.trim()}` : ''}`, req.id);
    return { status };
  }

  // -- partner portal (authenticated; the partner id comes from the login, never the request) ----

  async contactIdsFor(partnerId: string): Promise<string[]> {
    return (await this.prisma.partnerContact.findMany({ where: { partnerId }, select: { id: true } })).map((c) => c.id);
  }

  async listForPartner(partnerId: string, status?: string) {
    const ids = await this.contactIdsFor(partnerId);
    if (ids.length === 0) return [];
    const rows = await this.prisma.confirmationRequest.findMany({
      where: { partnerId: { in: ids }, ...(status ? { status } : {}) },
      select: { id: true, bookingId: true, status: true, summary: true, escalateAt: true, respondedAt: true, response: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const now = new Date();
    return rows.map((r) => ({ ...r, ...slaState(r, now) }));
  }

  async respondAsPartner(partnerId: string, requestId: string, input: { action: PartnerResponse; note?: string; blockFrom?: string; blockTo?: string }) {
    const req = await this.prisma.confirmationRequest.findUnique({ where: { id: requestId } });
    const ids = await this.contactIdsFor(partnerId);
    if (!req || !ids.includes(req.partnerId)) throw new AppError('NOT_FOUND', 'Request not found');
    return this.applyResponse(req, input);
  }

  /** Keeps the Phase 1 contact rows (who gets the WhatsApp/email link) in step with a partner account. */
  async syncPartnerContact(p: { id: string; displayName: string; contactEmail: string; contactPhone: string | null; whatsapp: string | null; active: boolean }, product: { productType: string; productId: string }): Promise<void> {
    const existing = await this.prisma.partnerContact.findFirst({ where: { partnerId: p.id, productType: product.productType, productId: product.productId } });
    const data = { name: p.displayName, email: p.contactEmail, phone: p.contactPhone, whatsapp: p.whatsapp, active: p.active };
    if (existing) await this.prisma.partnerContact.update({ where: { id: existing.id }, data });
    else await this.prisma.partnerContact.create({ data: { id: uuid7(), partnerId: p.id, productType: product.productType, productId: product.productId, ...data } });
  }

  async setPartnerContactsActive(partnerId: string, active: boolean): Promise<void> {
    await this.prisma.partnerContact.updateMany({ where: { partnerId }, data: { active } });
  }

  /** Name/contact edits on the account reach every contact row. */
  async updatePartnerContacts(partnerId: string, data: { name: string; email: string; phone: string | null; whatsapp: string | null }): Promise<void> {
    await this.prisma.partnerContact.updateMany({ where: { partnerId }, data });
  }

  // -- escalation ------------------------------------------------------------------

  async escalateSilent(now = new Date()): Promise<number> {
    const due = await this.prisma.confirmationRequest.findMany({ where: { status: 'PENDING', escalateAt: { lte: now } }, take: 100 });
    let n = 0;
    for (const r of due) {
      const { count } = await this.prisma.confirmationRequest.updateMany({ where: { id: r.id, status: 'PENDING' }, data: { status: 'ESCALATED' } });
      if (count !== 1) continue;
      n++;
      await this.prisma.inTransaction((tx) =>
        this.outbox.publish(tx, { name: 'partner.confirmation_escalated', payload: { requestId: r.id, bookingId: r.bookingId }, aggregateType: 'booking', aggregateId: r.bookingId }),
      );
      await this.alertOps(r.bookingId, 'Partner has not confirmed within 2 hours', r.id);
    }
    return n;
  }

  // -- admin -----------------------------------------------------------------------

  async upsertContact(actor: AuthUser, id: string | undefined, input: PartnerContactInput) {
    const data = { ...input };
    const row = id ? await this.prisma.partnerContact.update({ where: { id }, data }) : await this.prisma.partnerContact.create({ data: { id: uuid7(), ...data } });
    await this.audit.record({ actorId: actor.sub, action: id ? 'partner.contact.update' : 'partner.contact.create', entityType: 'partner_contact', entityId: row.id, after: row });
    return row;
  }

  listContacts(q: { productType?: string; productId?: string }) {
    return this.prisma.partnerContact.findMany({ where: { productType: q.productType, productId: q.productId }, orderBy: { name: 'asc' }, take: 200 });
  }

  async requestsForBooking(bookingId: string) {
    const rows = await this.prisma.confirmationRequest.findMany({ where: { bookingId }, select: { id: true, partnerId: true, bookingItemId: true, status: true, escalateAt: true, respondedAt: true, response: true, createdAt: true }, orderBy: { createdAt: 'asc' } });
    const now = new Date();
    return rows.map((r) => ({ ...r, ...slaState(r, now) }));
  }

  // -- internals ---------------------------------------------------------------------

  private async resolve(token: string) {
    const parsed = parseLinkToken(token);
    if (!parsed) throw new AppError('LINK_INVALID');
    const req = await this.prisma.confirmationRequest.findUnique({ where: { id: parsed.requestId } });
    if (!req) throw new AppError('LINK_INVALID');
    const verdict = verifyLinkToken(this.cfg.LINK_HMAC_SECRET, token, req.bookingId);
    // A re-sent request has a new token: the stored hash pins the link to the latest one.
    if (!verdict.ok || req.tokenHash !== sha256(token)) throw new AppError('LINK_INVALID');
    return req;
  }

  private async partnersFor(productType: string, productId: string, destinationId?: string, propertyId?: string) {
    const exact = await this.prisma.partnerContact.findMany({ where: { active: true, productType, productId } });
    if (exact.length) return exact;
    // A room is hosted by the partner of its property.
    if (propertyId) {
      const byProperty = await this.prisma.partnerContact.findMany({ where: { active: true, productType: 'PROPERTY', productId: propertyId } });
      if (byProperty.length) return byProperty;
    }
    return destinationId ? this.prisma.partnerContact.findMany({ where: { active: true, destinationId, productId: null } }) : [];
  }

  private async alertOps(bookingId: string, headline: string, requestId: string): Promise<void> {
    const ops = await this.directory.listStaffByRole('OPS_MANAGER', 'ADMIN');
    const contact = await this.bookings.contactFor(bookingId);
    for (const m of ops) {
      const job: NotificationJob = { kind: 'event', event: 'partner.alert', userId: m.userId, data: { headline, ref: contact?.ref ?? bookingId, requestId } };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'partner.alert', job);
    }
  }
}

function summaryOf(source: Awaited<ReturnType<BookingFacade['invoiceSource']>>, item: { title: string; productType: string; qty: number; meta: Record<string, unknown> }): Record<string, unknown> {
  return {
    bookingRef: source.ref,
    item: item.title,
    guests: item.qty,
    startDate: (item.meta.departureDate ?? item.meta.checkIn ?? null) as string | null,
    endDate: (item.meta.checkOut ?? null) as string | null,
    leadGuest: source.travellerNames[0]?.split(' ')[0] ?? 'Guest', // first name only: the partner does not need more to confirm
  };
}

const flat = (o: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ?? '']));
