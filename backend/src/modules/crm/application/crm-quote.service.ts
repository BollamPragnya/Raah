import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { randomToken, sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { BookingFacade, CartItemInput } from '../../booking';
import { IdentityDirectory } from '../../identity';
import { QuoteItemRequest, QuoteService } from '../../pricing';

const CATALOGUE = new Set(['PACKAGE', 'EXPERIENCE']);

/**
 * Consultant quotes: built from catalogue items and the pricing engine (so the
 * numbers are the same ones checkout will charge), versioned, and sent as a
 * payable link that drops the customer into checkout with the cart filled in.
 */
@Injectable()
export class CrmQuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: QuoteService,
    private readonly bookings: BookingFacade,
    private readonly directory: IdentityDirectory,
    private readonly policy: PolicyService,
    private readonly outbox: OutboxService,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async create(actor: AuthUser, input: { leadId: string; items: QuoteItemRequest[]; note?: string }) {
    const lead = await this.mustLead(input.leadId);
    this.policy.assert(actor, 'quote:write', { assigneeId: lead.assigneeId });
    const priced = await this.price(input.items);
    const quote = await this.prisma.inTransaction(async (tx) => {
      const q = await tx.quote.create({ data: { id: uuid7(), leadId: lead.id, createdBy: actor.sub } });
      await tx.quoteVersion.create({ data: this.versionData(q.id, 1, input.items, priced, actor.sub, input.note) });
      await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'QUOTE', note: 'Quote drafted', actorId: actor.sub, data: { quoteId: q.id, totalPaise: priced.totalPaise } } });
      return q;
    });
    return this.get(actor, quote.id);
  }

  /** Editing creates a new version; earlier versions stay readable. */
  async newVersion(actor: AuthUser, quoteId: string, input: { items: QuoteItemRequest[]; note?: string }) {
    const quote = await this.mustQuote(quoteId);
    const lead = quote.leadId ? await this.mustLead(quote.leadId) : null;
    this.policy.assert(actor, 'quote:write', { assigneeId: lead?.assigneeId ?? null });
    if (quote.status === 'ACCEPTED') throw new AppError('CONFLICT', 'An accepted quote cannot be changed');
    const priced = await this.price(input.items);
    const version = quote.currentVersion + 1;
    await this.prisma.inTransaction(async (tx) => {
      await tx.quoteVersion.create({ data: this.versionData(quoteId, version, input.items, priced, actor.sub, input.note) });
      // Re-issuing invalidates the previously sent link: the customer must not pay a superseded price.
      await tx.quote.update({ where: { id: quoteId }, data: { currentVersion: version, status: 'DRAFT', payTokenHash: null, expiresAt: null } });
    });
    return this.get(actor, quoteId);
  }

  /** Mints the payable link, sends it, and moves the lead to QUOTED. The raw token exists only in the message. */
  async publish(actor: AuthUser, quoteId: string, validDays = 7) {
    const quote = await this.mustQuote(quoteId);
    const lead = quote.leadId ? await this.mustLead(quote.leadId) : null;
    this.policy.assert(actor, 'quote:write', { assigneeId: lead?.assigneeId ?? null });
    const version = await this.prisma.quoteVersion.findUniqueOrThrow({ where: { quoteId_version: { quoteId, version: quote.currentVersion } } });

    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + validDays * 86_400_000);
    await this.prisma.inTransaction(async (tx) => {
      await tx.quote.update({ where: { id: quoteId }, data: { status: 'SENT', payTokenHash: sha256(token), expiresAt } });
      if (lead) {
        await tx.lead.update({ where: { id: lead.id }, data: { status: lead.status === 'WON' ? 'WON' : 'QUOTED' } });
        await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'QUOTE', note: 'Quote sent', actorId: actor.sub, data: { quoteId, version: quote.currentVersion } } });
      }
      await this.outbox.publish(tx, { name: 'quote.published', payload: { quoteId, leadId: lead?.id }, aggregateType: 'quote', aggregateId: quoteId });
    });

    const link = `${this.cfg.PUBLIC_WEB_URL.replace(/\/$/, '')}/q/${token}`;
    if (lead) await this.sendLink(lead, link, version.totalPaise, expiresAt);
    // The link is returned once, to the consultant, so they can also paste it into a chat themselves.
    return { quoteId, link, expiresAt, totalPaise: version.totalPaise };
  }

  // -- customer side (public) ----------------------------------------------------------

  async publicView(token: string) {
    const quote = await this.byToken(token);
    const version = await this.prisma.quoteVersion.findUniqueOrThrow({ where: { quoteId_version: { quoteId: quote.id, version: quote.currentVersion } } });
    const lead = quote.leadId ? await this.prisma.lead.findUnique({ where: { id: quote.leadId }, select: { name: true } }) : null;
    return {
      customerName: lead?.name ?? null,
      validUntil: quote.expiresAt,
      totalPaise: version.totalPaise,
      note: version.note,
      items: (version.items as unknown as QuoteItemRequest[]).map((i) => ({ productType: i.productType, productId: i.productId, adults: i.adults, children: i.children ?? 0 })),
      breakdown: version.breakdown,
      status: quote.status,
    };
  }

  /**
   * "One click" from the link: the signed-in customer's cart is filled with the
   * quoted items and a fresh signed pricing quote is returned, so checkout only
   * needs traveller details and payment. The price is re-checked, never assumed.
   */
  async accept(token: string, user: AuthUser) {
    const quote = await this.byToken(token);
    const lead = quote.leadId ? await this.mustLead(quote.leadId) : null;
    const contact = await this.directory.getContact(user.sub);
    if (lead && contact?.phone !== lead.phone) throw new AppError('FORBIDDEN', 'This quote was sent to a different mobile number. Sign in with that number to continue.');

    const version = await this.prisma.quoteVersion.findUniqueOrThrow({ where: { quoteId_version: { quoteId: quote.id, version: quote.currentVersion } } });
    const items = version.items as unknown as QuoteItemRequest[];
    const live = await this.pricing.create({ items }, user.sub);
    if (live.totalPaise !== version.totalPaise) {
      throw new AppError('CONFLICT', 'Prices have changed since this quote was prepared. Your consultant will send an updated one.', { quotedPaise: version.totalPaise, currentPaise: live.totalPaise });
    }
    const cart = await this.bookings.seedCart(user.sub, items.map(toCartItem));
    await this.prisma.inTransaction(async (tx) => {
      await tx.quote.update({ where: { id: quote.id }, data: { status: 'ACCEPTED' } });
      if (lead) {
        await tx.lead.update({ where: { id: lead.id }, data: { userId: user.sub } });
        await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'QUOTE', note: 'Customer opened the pay link', data: { quoteId: quote.id } } });
      }
      await this.outbox.publish(tx, { name: 'quote.accepted', payload: { quoteId: quote.id, leadId: lead?.id, userId: user.sub }, aggregateType: 'quote', aggregateId: quote.id });
    });
    return { pricingQuoteId: live.quoteId, expiresAt: live.expiresAt, totalPaise: live.totalPaise, cart };
  }

  // -- reads -------------------------------------------------------------------------

  async get(actor: AuthUser, quoteId: string) {
    const quote = await this.prisma.quote.findUnique({ where: { id: quoteId }, include: { versions: { orderBy: { version: 'asc' } } } });
    if (!quote) throw new AppError('NOT_FOUND', 'Quote not found');
    const lead = quote.leadId ? await this.prisma.lead.findUnique({ where: { id: quote.leadId } }) : null;
    if (!this.policy.can(actor, 'lead:read', { assigneeId: lead?.assigneeId ?? null })) throw new AppError('NOT_FOUND', 'Quote not found');
    return quote;
  }

  // -- internals ------------------------------------------------------------------------

  private async price(items: QuoteItemRequest[]) {
    if (items.some((i) => !CATALOGUE.has(i.productType))) throw new AppError('VALIDATION_FAILED', 'Consultant quotes support packages and experiences');
    return this.pricing.create({ items });
  }

  private versionData(quoteId: string, version: number, items: QuoteItemRequest[], priced: Awaited<ReturnType<CrmQuoteService['price']>>, by: string, note?: string): Prisma.QuoteVersionUncheckedCreateInput {
    return {
      id: uuid7(),
      quoteId,
      version,
      items: items as unknown as Prisma.InputJsonValue,
      breakdown: { lines: priced.lines, steps: priced.breakdown, appliedOffers: priced.appliedOffers } as unknown as Prisma.InputJsonValue,
      totalPaise: priced.totalPaise,
      note,
      createdBy: by,
    };
  }

  private async byToken(token: string) {
    const quote = await this.prisma.quote.findUnique({ where: { payTokenHash: sha256(token) } });
    if (!quote || !['SENT', 'ACCEPTED'].includes(quote.status) || !quote.expiresAt || quote.expiresAt <= new Date()) throw new AppError('LINK_INVALID');
    return quote;
  }

  private async sendLink(lead: { name: string | null; phone: string; email: string | null; userId: string | null }, link: string, totalPaise: number, expiresAt: Date) {
    const data = { name: lead.name ?? 'there', link, totalPaise, validUntil: expiresAt.toISOString() };
    const jobs: NotificationJob[] = [{ kind: 'direct', channel: 'WHATSAPP', to: lead.phone, templateKey: 'quote.published', data, userId: lead.userId ?? undefined }];
    if (lead.email) jobs.push({ kind: 'direct', channel: 'EMAIL', to: lead.email, templateKey: 'quote.published', data, userId: lead.userId ?? undefined });
    for (const j of jobs) await this.queues.add(QUEUES.NOTIFICATIONS, 'quote.published', j);
  }

  private async mustLead(id: string) {
    const lead = await this.prisma.lead.findUnique({ where: { id } });
    if (!lead) throw new AppError('CRM_LEAD_NOT_FOUND');
    return lead;
  }

  private async mustQuote(id: string) {
    const q = await this.prisma.quote.findUnique({ where: { id } });
    if (!q) throw new AppError('NOT_FOUND', 'Quote not found');
    return q;
  }
}

function toCartItem(i: QuoteItemRequest): CartItemInput {
  return { productType: i.productType, productId: i.productId, departureId: i.departureId, adults: i.adults, children: i.children, rooms: i.rooms, checkIn: i.checkIn, checkOut: i.checkOut, offerRef: i.offerRef, options: i.options };
}
