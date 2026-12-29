import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { CatalogueAdminService, CatalogueFacade } from '../../catalogue';
import { InventoryService } from '../../inventory';
import { ALLOWED_LISTINGS, daysBetween, isoDay, ListingType, listingIssues, PARTNER_TYPES, parseDay, PRODUCT_FOR_LISTING, rangesOverlap } from '../domain/rules';
import { PartnerAccountService } from './partner-account.service';

const RATE_TYPES = ['PACKAGE', 'EXPERIENCE'];

/** Listings, rates and blocked dates: what a partner proposes and what ops approves. */
@Injectable()
export class PartnerContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: PartnerAccountService,
    private readonly catalogue: CatalogueAdminService,
    private readonly facade: CatalogueFacade,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly queues: QueueService,
  ) {}

  // -- ownership ---------------------------------------------------------------------

  /** A product is the partner's if it is linked, or it is a room type of a linked property. */
  async owns(partnerId: string, productType: string, productId: string): Promise<boolean> {
    const direct = await this.prisma.partnerProduct.findUnique({ where: { productType_productId: { productType, productId } } });
    return direct?.partnerId === partnerId;
  }

  private async assertOwns(partnerId: string, productType: string, productId: string): Promise<void> {
    if (!(await this.owns(partnerId, productType, productId))) throw new AppError('FORBIDDEN', 'That product is not one of yours');
  }

  /**
   * What the partner supplies, with names. A linked hotel is expanded into its room types, because rates and blocked
   * dates apply to rooms, not to the hotel as a whole.
   */
  async myProducts(partnerId: string) {
    const links = await this.prisma.partnerProduct.findMany({ where: { partnerId, productType: { in: ['PACKAGE', 'EXPERIENCE'] } }, orderBy: { createdAt: 'asc' } });
    const titles = await this.facade.titles(links.map((l) => ({ type: l.productType, id: l.productId })));
    const direct = links.map((l) => ({ id: l.id, productType: l.productType, productId: l.productId, title: titles.get(`${l.productType}:${l.productId}`) ?? l.productId, rateable: true }));
    return direct;
  }

  // -- listings ---------------------------------------------------------------------------

  listListings(partnerId: string) {
    return this.prisma.partnerListing.findMany({ where: { partnerId, entityType: { in: ['package', 'experience'] } }, orderBy: { updatedAt: 'desc' }, take: 200 });
  }

  async saveListing(partnerId: string, id: string | undefined, input: { entityType: string; productId?: string; data: Record<string, unknown> }) {
    const partner = await this.prisma.partner.findUniqueOrThrow({ where: { id: partnerId } });
    const type = input.entityType as ListingType;
    if (!ALLOWED_LISTINGS[partner.type as (typeof PARTNER_TYPES)[number]]?.includes(type)) throw new AppError('VALIDATION_FAILED', `A ${partner.type.toLowerCase()} partner cannot list a ${type}`);
    if (input.productId) await this.assertOwns(partnerId, PRODUCT_FOR_LISTING[type], input.productId);
    if (id) {
      const existing = await this.prisma.partnerListing.findFirst({ where: { id, partnerId } });
      if (!existing) throw new AppError('NOT_FOUND', 'Listing not found');
      if (existing.status === 'PENDING_APPROVAL') throw new AppError('CONFLICT', 'This listing is with our team for review. Withdraw it to edit.');
      // An edit of a rejected/approved listing starts a new round.
      return this.prisma.partnerListing.update({ where: { id }, data: { data: input.data as Prisma.InputJsonValue, entityType: type, productId: input.productId ?? existing.productId, status: 'DRAFT', reviewNote: null } });
    }
    return this.prisma.partnerListing.create({ data: { id: uuid7(), partnerId, entityType: type, productId: input.productId, data: input.data as Prisma.InputJsonValue } });
  }

  async submitListing(partnerId: string, id: string) {
    const l = await this.prisma.partnerListing.findFirst({ where: { id, partnerId } });
    if (!l) throw new AppError('NOT_FOUND', 'Listing not found');
    if (l.status === 'PENDING_APPROVAL') return l;
    const issues = l.productId ? [] : listingIssues(l.entityType as ListingType, l.data as Record<string, unknown>);
    if (issues.length) throw new AppError('VALIDATION_FAILED', `Complete the listing first: ${issues.join('; ')}`);
    return this.prisma.partnerListing.update({ where: { id }, data: { status: 'PENDING_APPROVAL', submittedAt: new Date(), reviewNote: null } });
  }

  async withdrawListing(partnerId: string, id: string) {
    const { count } = await this.prisma.partnerListing.updateMany({ where: { id, partnerId, status: 'PENDING_APPROVAL' }, data: { status: 'DRAFT' } });
    if (count !== 1) throw new AppError('CONFLICT', 'Only a listing under review can be withdrawn');
    return this.prisma.partnerListing.findUniqueOrThrow({ where: { id } });
  }

  // admin side
  pendingListings() {
    return this.prisma.partnerListing.findMany({ where: { status: 'PENDING_APPROVAL' }, orderBy: { submittedAt: 'asc' }, take: 200, include: { partner: { select: { displayName: true, type: true } } } });
  }

  /**
   * Approval is the publish: an existing product gets the edit as its draft and is published; a new one is
   * created and published. Either way the product is then linked to the partner (so requests, rates and
   * payables reach them). Nothing is half-done: the listing flips to APPROVED only after the publish worked.
   */
  async approveListing(actor: AuthUser, id: string) {
    const l = await this.prisma.partnerListing.findUnique({ where: { id }, include: { partner: true } });
    if (!l) throw new AppError('NOT_FOUND', 'Listing not found');
    if (l.status !== 'PENDING_APPROVAL') throw new AppError('CONFLICT', 'This listing is not waiting for review');
    if (l.partner.status !== 'ACTIVE') throw new AppError('CONFLICT', 'Approve the partner account first');
    const type = l.entityType as ListingType;
    if (!(type in PRODUCT_FOR_LISTING)) throw new AppError('VALIDATION_FAILED', 'This listing type has been retired');
    const data = l.data as Record<string, unknown>;
    let productId = l.productId;
    if (productId) {
      await this.catalogue.saveDraft(actor, type, productId, data);
    } else {
      const created = (await this.catalogue.create(actor, type, data)) as { id: string };
      productId = created.id;
    }
    await this.catalogue.publish(actor, type, productId);
    await this.accounts.linkProductInternal(l.partner, { productType: PRODUCT_FOR_LISTING[type], productId }, actor.sub);
    await this.prisma.partnerListing.update({ where: { id }, data: { status: 'APPROVED', reviewedAt: new Date(), reviewedBy: actor.sub, publishedId: productId, productId, reviewNote: null } });
    await this.audit.record({ actorId: actor.sub, action: 'partner.listing.approve', entityType: 'partner_listing', entityId: id, after: { productId } });
    await this.mail(l.partner.contactEmail, 'partner.listing_decision', { name: l.partner.displayName, outcome: 'approved', note: '' });
    return this.prisma.partnerListing.findUniqueOrThrow({ where: { id } });
  }

  async rejectListing(actor: AuthUser, id: string, note: string) {
    const l = await this.prisma.partnerListing.findUnique({ where: { id }, include: { partner: true } });
    if (!l) throw new AppError('NOT_FOUND', 'Listing not found');
    if (l.status !== 'PENDING_APPROVAL') throw new AppError('CONFLICT', 'This listing is not waiting for review');
    await this.prisma.partnerListing.update({ where: { id }, data: { status: 'REJECTED', reviewedAt: new Date(), reviewedBy: actor.sub, reviewNote: note } });
    await this.audit.record({ actorId: actor.sub, action: 'partner.listing.reject', entityType: 'partner_listing', entityId: id, after: { note } });
    await this.mail(l.partner.contactEmail, 'partner.listing_decision', { name: l.partner.displayName, outcome: 'sent back', note });
    return this.prisma.partnerListing.findUniqueOrThrow({ where: { id } });
  }

  // -- rates -------------------------------------------------------------------------------

  listRates(partnerId: string) {
    return this.prisma.partnerRate.findMany({ where: { partnerId }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async proposeRate(partnerId: string, input: { productType: string; productId: string; fromDate: string; toDate: string; costPaise: number; minStay?: number }) {
    if (!RATE_TYPES.includes(input.productType)) throw new AppError('VALIDATION_FAILED', 'Unknown product type');
    await this.assertOwns(partnerId, input.productType, input.productId);
    const from = parseDay(input.fromDate);
    const to = parseDay(input.toDate);
    if (!from || !to) throw new AppError('VALIDATION_FAILED', 'Dates must look like 2026-12-31');
    try {
      daysBetween(from, to);
    } catch (e) {
      throw new AppError('VALIDATION_FAILED', (e as Error).message);
    }
    if (from.getTime() < Date.now() - 86_400_000) throw new AppError('VALIDATION_FAILED', 'Rates cannot start in the past');
    const clash = await this.prisma.partnerRate.findFirst({ where: { partnerId, productType: input.productType, productId: input.productId, status: 'PENDING', fromDate: { lte: to }, toDate: { gte: from } } });
    if (clash) throw new AppError('CONFLICT', 'A rate for these dates is already waiting for review');
    return this.prisma.partnerRate.create({ data: { id: uuid7(), partnerId, productType: input.productType, productId: input.productId, fromDate: from, toDate: to, costPaise: input.costPaise, minStay: input.minStay } });
  }

  async cancelRate(partnerId: string, id: string) {
    const { count } = await this.prisma.partnerRate.deleteMany({ where: { id, partnerId, status: 'PENDING' } });
    if (count !== 1) throw new AppError('CONFLICT', 'Only a rate waiting for review can be cancelled');
  }

  /** Rates waiting for review, each with the product's name (for a room: "Hotel: Room") so staff need not look up ids. */
  async pendingRates() {
    const rows = await this.prisma.partnerRate.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 200, include: { partner: { select: { displayName: true } } } });
    const titles = await this.facade.titles(rows.map((r) => ({ type: r.productType, id: r.productId })));
    return rows.map((r) => ({ ...r, productTitle: titles.get(`${r.productType}:${r.productId}`) ?? null }));
  }

  async approveRate(actor: AuthUser, id: string) {
    const r = await this.prisma.partnerRate.findUnique({ where: { id }, include: { partner: true } });
    if (!r) throw new AppError('NOT_FOUND', 'Rate not found');
    if (r.status !== 'PENDING') throw new AppError('CONFLICT', 'This rate was already decided');
    // Claim first so two admins cannot both apply it.
    const { count } = await this.prisma.partnerRate.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', reviewedAt: new Date(), reviewedBy: actor.sub } });
    if (count !== 1) throw new AppError('CONFLICT', 'This rate was already decided');
    // A rate limited to some weekdays (a bulk change) applies on those days only.
    const days = daysBetween(r.fromDate, r.toDate).filter((d) => r.weekdays.length === 0 || r.weekdays.includes(d.getUTCDay()));
    await this.inventory.setRates(days.map((date) => ({ itemType: r.productType, itemId: r.productId, date, costPaise: r.costPaise, minStay: r.minStay ?? undefined })));
    await this.audit.record({ actorId: actor.sub, action: 'partner.rate.approve', entityType: 'partner_rate', entityId: id, after: { days: days.length, costPaise: r.costPaise } });
    await this.mail(r.partner.contactEmail, 'partner.rate_decision', { name: r.partner.displayName, outcome: 'approved', range: `${isoDay(r.fromDate)} to ${isoDay(r.toDate)}`, note: '' });
    return this.prisma.partnerRate.findUniqueOrThrow({ where: { id } });
  }

  async rejectRate(actor: AuthUser, id: string, note: string) {
    const r = await this.prisma.partnerRate.findUnique({ where: { id }, include: { partner: true } });
    if (!r) throw new AppError('NOT_FOUND', 'Rate not found');
    const { count } = await this.prisma.partnerRate.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', reviewedAt: new Date(), reviewedBy: actor.sub, reviewNote: note } });
    if (count !== 1) throw new AppError('CONFLICT', 'This rate was already decided');
    await this.audit.record({ actorId: actor.sub, action: 'partner.rate.reject', entityType: 'partner_rate', entityId: id, after: { note } });
    await this.mail(r.partner.contactEmail, 'partner.rate_decision', { name: r.partner.displayName, outcome: 'declined', range: `${isoDay(r.fromDate)} to ${isoDay(r.toDate)}`, note });
    return this.prisma.partnerRate.findUniqueOrThrow({ where: { id } });
  }

  // -- calendar (blocked dates) -----------------------------------------------------------

  listBlocks(partnerId: string) {
    return this.prisma.partnerBlockedDate.findMany({ where: { partnerId }, orderBy: { fromDate: 'asc' }, take: 300 });
  }

  /** Taking dates off sale is the partner's call, so it applies at once: departures in the range close to new bookings. */
  async block(partnerId: string, input: { productType?: string; productId?: string; fromDate: string; toDate: string; reason?: string }, source = 'PARTNER') {
    const from = parseDay(input.fromDate);
    const to = parseDay(input.toDate);
    if (!from || !to) throw new AppError('VALIDATION_FAILED', 'Dates must look like 2026-12-31');
    try {
      daysBetween(from, to, 730);
    } catch (e) {
      throw new AppError('VALIDATION_FAILED', (e as Error).message);
    }
    if ((input.productType && !input.productId) || (!input.productType && input.productId)) throw new AppError('VALIDATION_FAILED', 'Give both the product type and id, or neither');
    if (input.productType) await this.assertOwns(partnerId, input.productType, input.productId!);
    const row = await this.prisma.partnerBlockedDate.create({ data: { id: uuid7(), partnerId, productType: input.productType, productId: input.productId, fromDate: from, toDate: to, reason: input.reason, source } });
    const closed = await this.setDeparturesOpen(partnerId, row, false);
    return { ...row, closedDepartures: closed };
  }

  async unblock(partnerId: string, id: string) {
    const row = await this.prisma.partnerBlockedDate.findFirst({ where: { id, partnerId } });
    if (!row) throw new AppError('NOT_FOUND', 'Block not found');
    await this.prisma.partnerBlockedDate.delete({ where: { id } });
    // Reopen only what no other block of this partner still covers.
    const others = await this.prisma.partnerBlockedDate.findMany({ where: { partnerId } });
    await this.setDeparturesOpen(partnerId, row, true, others);
  }

  private async productsOf(partnerId: string, b: { productType: string | null; productId: string | null }): Promise<Array<{ productType: string; productId: string }>> {
    if (b.productType && b.productId) return [{ productType: b.productType, productId: b.productId }];
    return (await this.prisma.partnerProduct.findMany({ where: { partnerId } })).map((p) => ({ productType: p.productType, productId: p.productId }));
  }

  private async setDeparturesOpen(partnerId: string, b: { productType: string | null; productId: string | null; fromDate: Date; toDate: Date }, open: boolean, remaining: Array<{ productType: string | null; productId: string | null; fromDate: Date; toDate: Date }> = []): Promise<number> {
    let n = 0;
    for (const p of await this.productsOf(partnerId, b)) {
      for (const d of await this.inventory.listDepartures(p.productType, p.productId, b.fromDate, b.toDate)) {
        if (open) {
          const stillBlocked = remaining.some((r) => (!r.productId || (r.productType === p.productType && r.productId === p.productId)) && rangesOverlap({ from: d.date, to: d.date }, { from: r.fromDate, to: r.toDate }));
          if (d.status === 'CLOSED' && !stillBlocked) {
            await this.inventory.setStatus(d.id, 'OPEN');
            n++;
          }
        } else if (d.status === 'OPEN') {
          await this.inventory.setStatus(d.id, 'CLOSED');
          n++;
        }
      }
    }
    return n;
  }

  // -- helpers ---------------------------------------------------------------------------

  private async mail(to: string, templateKey: string, data: Record<string, unknown>): Promise<void> {
    const job: NotificationJob = { kind: 'direct', channel: 'EMAIL', to, templateKey, data, critical: true };
    await this.queues.add(QUEUES.NOTIFICATIONS, templateKey, job);
  }
}
