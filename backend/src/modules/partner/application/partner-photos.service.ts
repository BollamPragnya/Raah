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
import { CatalogueAdminService, CatalogueFacade, MediaService } from '../../catalogue';
import { MediaPipelineService } from '../../media';
import { PHOTO_PRODUCT_TYPES, PhotoItem, PhotoProductType, photoSetIssues } from '../domain/photos';
import { PartnerContentService } from './partner-content.service';

interface LivePhotos {
  heroMediaId: string | null;
  items: PhotoItem[];
}

/**
 * Photos a partner proposes for its hotel, its room types and its other products. They wait for our team, like
 * listings and rates; approving one replaces what the storefront shows for that product.
 */
@Injectable()
export class PartnerPhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: PartnerContentService,
    private readonly catalogue: CatalogueAdminService,
    private readonly facade: CatalogueFacade,
    private readonly media: MediaService,
    private readonly pipeline: MediaPipelineService,
    private readonly audit: AuditService,
    private readonly queues: QueueService,
  ) {}

  /** Every product the partner can photograph (its hotel and that hotel's rooms included), with live and pending photos. */
  async overview(partnerId: string) {
    const products = await this.photographable(partnerId);
    const pending = await this.prisma.partnerPhotoSet.findMany({ where: { partnerId, status: { in: ['PENDING', 'REJECTED'] } }, orderBy: { submittedAt: 'desc' } });
    return Promise.all(
      products.map(async (p) => {
        const live = await this.livePhotos(p.productType, p.productId);
        const latest = pending.find((s) => s.productType === p.productType && s.productId === p.productId);
        return { ...p, live: await this.withUrls(live), latest: latest ? await this.setView(latest) : null };
      }),
    );
  }

  /** One product: what is live and the newest set sent for review. */
  async forProduct(partnerId: string, productType: string, productId: string) {
    const type = this.type(productType);
    await this.assertOwns(partnerId, type, productId);
    const live = await this.livePhotos(type, productId);
    const latest = await this.prisma.partnerPhotoSet.findFirst({ where: { partnerId, productType: type, productId }, orderBy: { submittedAt: 'desc' } });
    return { productType: type, productId, live: await this.withUrls(live), latest: latest ? await this.setView(latest) : null };
  }

  async list(partnerId: string) {
    const sets = await this.prisma.partnerPhotoSet.findMany({ where: { partnerId }, orderBy: { submittedAt: 'desc' }, take: 100 });
    return Promise.all(sets.map((s) => this.setView(s)));
  }

  /**
   * Sends photos for review. A set may use the partner's own uploaded photos and any photo already live on that product
   * (so a partner can reorder or drop what our team put up). A newer set replaces one still waiting.
   */
  async submit(partnerId: string, input: { productType: string; productId: string; heroMediaId?: string | null; items: PhotoItem[] }) {
    const type = this.type(input.productType);
    await this.assertOwns(partnerId, type, input.productId);
    const issues = photoSetIssues(input);
    if (issues.length) throw new AppError('VALIDATION_FAILED', issues.join('; '));
    const live = await this.livePhotos(type, input.productId);
    const liveIds = new Set([...live.items.map((i) => i.mediaId), ...(live.heroMediaId ? [live.heroMediaId] : [])]);
    const proposed = [...input.items.map((i) => i.mediaId), ...(input.heroMediaId ? [input.heroMediaId] : [])].filter((id) => !liveIds.has(id));
    const notOwn = await this.pipeline.notUsableByPartner(partnerId, proposed);
    if (notOwn.length) throw new AppError('FORBIDDEN', 'Some photos are not yours or have not finished uploading. Upload them again.', { mediaIds: notOwn });

    const set = await this.prisma.inTransaction(async (tx) => {
      await tx.partnerPhotoSet.updateMany({ where: { partnerId, productType: type, productId: input.productId, status: 'PENDING' }, data: { status: 'WITHDRAWN' } });
      return tx.partnerPhotoSet.create({
        data: { id: uuid7(), partnerId, productType: type, productId: input.productId, heroMediaId: input.heroMediaId ?? input.items[0]?.mediaId ?? null, items: input.items as unknown as Prisma.InputJsonValue },
      });
    });
    return this.setView(set);
  }

  async withdraw(partnerId: string, id: string) {
    const { count } = await this.prisma.partnerPhotoSet.updateMany({ where: { id, partnerId, status: 'PENDING' }, data: { status: 'WITHDRAWN' } });
    if (count !== 1) throw new AppError('CONFLICT', 'Only photos waiting for review can be withdrawn');
  }

  // -- admin side ----------------------------------------------------------------------------

  async pending() {
    const sets = await this.prisma.partnerPhotoSet.findMany({ where: { status: 'PENDING' }, orderBy: { submittedAt: 'asc' }, take: 100, include: { partner: { select: { displayName: true } } } });
    const titles = await this.facade.titles(sets.map((s) => ({ type: s.productType, id: s.productId })));
    return Promise.all(
      sets.map(async (s) => ({
        ...(await this.setView(s)),
        partner: s.partner,
        productTitle: titles.get(`${s.productType}:${s.productId}`) ?? s.productId,
        live: await this.withUrls(await this.livePhotos(s.productType as PhotoProductType, s.productId)),
      })),
    );
  }

  async approve(actor: AuthUser, id: string) {
    const set = await this.prisma.partnerPhotoSet.findUnique({ where: { id }, include: { partner: true } });
    if (!set) throw new AppError('NOT_FOUND', 'Photo set not found');
    // Claim first so two admins cannot both apply it.
    const { count } = await this.prisma.partnerPhotoSet.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', reviewedAt: new Date(), reviewedBy: actor.sub } });
    if (count !== 1) throw new AppError('CONFLICT', 'These photos were already decided');
    try {
      await this.catalogue.setPhotos(actor, this.type(set.productType), set.productId, { heroMediaId: set.heroMediaId, gallery: set.items as unknown as PhotoItem[] });
    } catch (err) {
      await this.prisma.partnerPhotoSet.update({ where: { id }, data: { status: 'PENDING', reviewedAt: null, reviewedBy: null } });
      throw err;
    }
    await this.audit.record({ actorId: actor.sub, action: 'partner.photos.approve', entityType: 'partner_photo_set', entityId: id, after: { productType: set.productType, productId: set.productId } });
    await this.mail(set.partner.contactEmail, { name: set.partner.displayName, outcome: 'approved', product: await this.title(set.productType, set.productId), note: 'They are live now.' });
    return this.setView(await this.prisma.partnerPhotoSet.findUniqueOrThrow({ where: { id } }));
  }

  async reject(actor: AuthUser, id: string, note: string) {
    const set = await this.prisma.partnerPhotoSet.findUnique({ where: { id }, include: { partner: true } });
    if (!set) throw new AppError('NOT_FOUND', 'Photo set not found');
    const { count } = await this.prisma.partnerPhotoSet.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', reviewedAt: new Date(), reviewedBy: actor.sub, reviewNote: note } });
    if (count !== 1) throw new AppError('CONFLICT', 'These photos were already decided');
    await this.audit.record({ actorId: actor.sub, action: 'partner.photos.reject', entityType: 'partner_photo_set', entityId: id, after: { note } });
    await this.mail(set.partner.contactEmail, { name: set.partner.displayName, outcome: 'sent back', product: await this.title(set.productType, set.productId), note });
    return this.setView(await this.prisma.partnerPhotoSet.findUniqueOrThrow({ where: { id } }));
  }

  /** Photo ids on a new or edited listing must be the partner's own (or already on the product being edited). */
  async assertListingPhotos(partnerId: string, data: Record<string, unknown>, productType?: PhotoProductType, productId?: string): Promise<void> {
    const gallery = Array.isArray(data.gallery) ? (data.gallery as Array<{ mediaId?: unknown }>) : [];
    const ids = [...gallery.map((g) => g.mediaId), data.heroMediaId].filter((v): v is string => typeof v === 'string');
    if (ids.length === 0) return;
    let liveIds = new Set<string>();
    if (productType && productId) {
      const live = await this.livePhotos(productType, productId);
      liveIds = new Set([...live.items.map((i) => i.mediaId), ...(live.heroMediaId ? [live.heroMediaId] : [])]);
    }
    const notOwn = await this.pipeline.notUsableByPartner(partnerId, ids.filter((id) => !liveIds.has(id)));
    if (notOwn.length) throw new AppError('FORBIDDEN', 'Some photos are not yours or have not finished uploading. Upload them again.', { mediaIds: notOwn });
  }

  // -- internals -----------------------------------------------------------------------------

  private type(value: string): PhotoProductType {
    if (!(PHOTO_PRODUCT_TYPES as readonly string[]).includes(value)) throw new AppError('VALIDATION_FAILED', `productType must be one of ${PHOTO_PRODUCT_TYPES.join(', ')}`);
    return value as PhotoProductType;
  }

  private async assertOwns(partnerId: string, type: PhotoProductType, productId: string): Promise<void> {
    if (!(await this.content.owns(partnerId, type, productId))) throw new AppError('FORBIDDEN', 'That product is not one of yours');
  }

  /** The partner's products that can carry photos: linked products, and each room of a linked hotel. */
  private async photographable(partnerId: string): Promise<Array<{ productType: PhotoProductType; productId: string; title: string; parentId: string | null }>> {
    const links = await this.prisma.partnerProduct.findMany({ where: { partnerId }, orderBy: { createdAt: 'asc' } });
    const out: Array<{ productType: PhotoProductType; productId: string; title: string; parentId: string | null }> = [];
    const titles = await this.facade.titles(links.map((l) => ({ type: l.productType, id: l.productId })));
    for (const l of links) {
      if (!(PHOTO_PRODUCT_TYPES as readonly string[]).includes(l.productType)) continue;
      out.push({ productType: l.productType as PhotoProductType, productId: l.productId, title: titles.get(`${l.productType}:${l.productId}`) ?? l.productId, parentId: null });
    }
    return out;
  }

  private async livePhotos(type: PhotoProductType, id: string): Promise<LivePhotos> {
    const select = { gallery: true, heroMediaId: true } as const;
    const row = type === 'PACKAGE'
      ? await this.prisma.package.findUnique({ where: { id }, select })
      : type === 'EXPERIENCE'
        ? await this.prisma.experience.findUnique({ where: { id }, select })
        : null;
    const items = Array.isArray(row?.gallery) ? (row!.gallery as unknown as PhotoItem[]) : [];
    return { heroMediaId: row?.heroMediaId ?? null, items };
  }

  /** Adds preview URLs to photo ids (live photos via the catalogue; unapproved uploads via the pipeline's owner view). */
  private async withUrls(p: LivePhotos) {
    const ids = [...p.items.map((i) => i.mediaId), ...(p.heroMediaId ? [p.heroMediaId] : [])];
    const resolved = await this.media.resolve(ids);
    return {
      heroMediaId: p.heroMediaId,
      items: p.items.map((i) => ({ ...i, url: resolved.get(i.mediaId)?.url ?? null, alt: resolved.get(i.mediaId)?.alt ?? null })),
    };
  }

  private async setView(s: { id: string; productType: string; productId: string; heroMediaId: string | null; items: unknown; status: string; reviewNote: string | null; submittedAt: Date; reviewedAt: Date | null }) {
    const items = Array.isArray(s.items) ? (s.items as PhotoItem[]) : [];
    const resolved = await this.media.resolve(items.map((i) => i.mediaId));
    return {
      id: s.id,
      productType: s.productType,
      productId: s.productId,
      heroMediaId: s.heroMediaId,
      items: items.map((i) => ({ ...i, url: resolved.get(i.mediaId)?.url ?? null, alt: resolved.get(i.mediaId)?.alt ?? null })),
      status: s.status,
      reviewNote: s.reviewNote,
      submittedAt: s.submittedAt,
      reviewedAt: s.reviewedAt,
    };
  }

  private async title(type: string, id: string): Promise<string> {
    return (await this.facade.titles([{ type, id }])).get(`${type}:${id}`) ?? 'your product';
  }

  private async mail(to: string, data: Record<string, unknown>): Promise<void> {
    const job: NotificationJob = { kind: 'direct', channel: 'EMAIL', to, templateKey: 'partner.photos_decision', data, critical: true };
    await this.queues.add(QUEUES.NOTIFICATIONS, 'partner.photos_decision', job);
  }
}
