import { Inject, Injectable } from '@nestjs/common';
import { AppConfig, APP_CONFIG } from '../../../config/app.config';
import { CacheService } from '../../../common/cache/cache.service';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { blockCollectionIds, blockMediaIds, PageBlock } from '../domain/page-blocks';
import { MediaService, MediaView } from './media.service';

const TTL = 300; // 5 min; publish also invalidates by tag

/** "5 min read" on the article, from 200 words a minute. Image lines are markup, not prose, so they do not count. */
function readingMinutes(body: unknown): number {
  const text = typeof body === 'string' ? body : ((body as { text?: unknown })?.text ?? '');
  if (typeof text !== 'string' || !text.trim()) return 0;
  const words = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').trim().split(/\s+/).length;
  return Math.max(1, Math.round(words / 200));
}
const today = () => new Date(new Date().toISOString().slice(0, 10));

export interface CardView {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  basePricePaise: number;
  currency: string;
  ratingAvg: number | null;
  ratingCount: number;
  image: MediaView | null;
}

export interface CollectionCard {
  type: 'package' | 'experience' | 'cruise' | 'property';
  id: string;
  slug: string;
  href: string;
  title: string;
  summary: string | null;
  basePricePaise: number | null;
  ratingAvg: number | null;
  ratingCount: number;
  image: MediaView | null;
}

export interface CollectionCards {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  items: CollectionCard[];
}

/** Public storefront reads: read-through Redis cache, published content only. */
@Injectable()
export class CatalogueReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly media: MediaService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Gallery (photos and videos) and "places covered" with their media resolved to URLs. */
  private async extras(row: { gallery?: unknown; highlights?: unknown }) {
    const gallery = Array.isArray(row.gallery) ? (row.gallery as Array<{ mediaId: string; caption?: string }>) : [];
    const highlights = Array.isArray(row.highlights) ? (row.highlights as Array<{ name: string; description?: string; mediaId?: string }>) : [];
    const media = await this.media.resolve([...gallery.map((g) => g.mediaId), ...highlights.map((h) => h.mediaId)]);
    return {
      gallery: gallery.flatMap((g) => {
        const m = media.get(g.mediaId);
        return m ? [{ ...m, caption: g.caption ?? null }] : [];
      }),
      highlights: highlights.map((h) => ({ name: h.name, description: h.description ?? null, image: h.mediaId ? (media.get(h.mediaId) ?? null) : null })),
    };
  }

  listDestinations() {
    return this.cache.wrap('cat:destinations', { ttlSeconds: TTL, tags: ['catalogue:list:destination'] }, async () => {
      const rows = await this.prisma.destination.findMany({
        where: { status: 'PUBLISHED', deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      const media = await this.media.resolve(rows.map((r) => r.heroMediaId));
      return rows.map((d) => ({
        id: d.id,
        slug: d.slug,
        name: d.name,
        country: d.country,
        region: d.region,
        summary: d.summary,
        image: d.heroMediaId ? (media.get(d.heroMediaId) ?? null) : null,
      }));
    });
  }

  getDestination(slug: string) {
    return this.cache.wrap(
      `cat:destination:${slug}`,
      { ttlSeconds: TTL, tags: [`catalogue:destination:${slug}`, 'catalogue:list:package', 'catalogue:list:experience', 'catalogue:list:cruise', 'catalogue:list:property'] },
      async () => {
        const d = await this.prisma.destination.findFirst({ where: { slug, status: 'PUBLISHED', deletedAt: null } });
        if (!d) throw new AppError('NOT_FOUND', 'Destination not found');
        const [packages, experiences] = await Promise.all([
          this.prisma.package.findMany({ where: { destinationId: d.id, status: 'PUBLISHED', deletedAt: null }, orderBy: { ratingCount: 'desc' }, take: 24 }),
          this.prisma.experience.findMany({ where: { destinationId: d.id, status: 'PUBLISHED', deletedAt: null }, orderBy: { ratingCount: 'desc' }, take: 24 }),
        ]);
        const media = await this.media.resolve([
          d.heroMediaId,
          ...packages.map((p) => p.heroMediaId),
          ...experiences.map((p) => p.heroMediaId),
        ]);
        const card = (r: { id: string; slug: string; summary?: string | null; heroMediaId: string | null; basePricePaise?: number; currency?: string; ratingAvg: number | null; ratingCount: number }, title: string): CardView => ({
          id: r.id,
          slug: r.slug,
          title,
          summary: r.summary ?? null,
          basePricePaise: r.basePricePaise ?? 0,
          currency: r.currency ?? 'INR',
          ratingAvg: r.ratingAvg,
          ratingCount: r.ratingCount,
          image: r.heroMediaId ? (media.get(r.heroMediaId) ?? null) : null,
        });
        return {
          id: d.id,
          slug: d.slug,
          name: d.name,
          country: d.country,
          region: d.region,
          lat: d.lat,
          lng: d.lng,
          summary: d.summary,
          description: d.description,
          image: d.heroMediaId ? (media.get(d.heroMediaId) ?? null) : null,
          ...(await this.extras(d)),
          packages: packages.map((p) => card(p, p.title)),
          experiences: experiences.map((p) => card(p, p.title)),
        };
      },
    );
  }

  getPackage(slug: string) {
    return this.cache.wrap(`cat:package:${slug}`, { ttlSeconds: TTL, tags: [`catalogue:package:${slug}`] }, async () => {
      const p = await this.prisma.package.findFirst({
        where: { slug, status: 'PUBLISHED', deletedAt: null },
        include: { days: { orderBy: { dayNumber: 'asc' } }, destination: true },
      });
      if (!p) throw new AppError('NOT_FOUND', 'Package not found');
      const batches = await this.prisma.batch.findMany({
        where: { packageId: p.id, status: 'PUBLISHED', deletedAt: null, startDate: { gte: today() } },
        orderBy: { startDate: 'asc' },
        include: { pickupPoints: true },
        take: 50,
      });
      const media = await this.media.resolve([p.heroMediaId]);
      return {
        id: p.id,
        slug: p.slug,
        title: p.title,
        summary: p.summary,
        description: p.description,
        durationDays: p.durationDays,
        durationNights: p.durationNights,
        basePricePaise: p.basePricePaise,
        currency: p.currency,
        isInternational: p.isInternational,
        tags: p.tags,
        inclusions: p.inclusions,
        exclusions: p.exclusions,
        ratingAvg: p.ratingAvg,
        ratingCount: p.ratingCount,
        customisable: !!p.customisationGraph,
        destination: { id: p.destination.id, slug: p.destination.slug, name: p.destination.name },
        image: p.heroMediaId ? (media.get(p.heroMediaId) ?? null) : null,
        ...(await this.extras(p)),
        days: p.days.map((d) => ({ dayNumber: d.dayNumber, title: d.title, description: d.description, activities: d.activities })),
        batches: batches.map((b) => ({
          id: b.id,
          label: b.label,
          startDate: b.startDate.toISOString().slice(0, 10),
          endDate: b.endDate?.toISOString().slice(0, 10) ?? null,
          pickupPoints: b.pickupPoints.map((pp) => ({ id: pp.id, name: pp.name, address: pp.address, pickupTime: pp.pickupTime })),
        })),
      };
    });
  }

  /**
   * Places left on an event, and whether it can be booked right now. An event with no places set sells without a
   * limit, so `seatsLeft` stays null and only the booking window can close it.
   */
  private async eventSale(e: { id: string; startDate: Date; endDate: Date; salesOpenAt: Date | null; salesCloseAt: Date | null }, now = new Date()) {
    const departure = await this.prisma.departure.findFirst({ where: { itemType: 'EVENT', itemId: e.id }, include: { capacity: true } });
    const seatsLeft = departure?.capacity ? Math.max(0, departure.capacity.total - departure.capacity.sold - departure.capacity.held) : null;
    // A departure that is not OPEN (closed or cancelled by ops) stops sales just as a full one does.
    const soldOut = seatsLeft === 0 || (!!departure && departure.status !== 'OPEN');
    const notOpenYet = !!e.salesOpenAt && now < e.salesOpenAt;
    const closed = (!!e.salesCloseAt && now > e.salesCloseAt) || now > e.endDate;
    return {
      seatsLeft,
      soldOut,
      salesOpenAt: e.salesOpenAt ? e.salesOpenAt.toISOString() : null,
      salesCloseAt: e.salesCloseAt ? e.salesCloseAt.toISOString() : null,
      /** The only flag the page needs: false means the Book button must not be offered. */
      bookable: !soldOut && !notOpenYet && !closed,
      /** Why it cannot be booked, for the line shown in place of the button. */
      reason: soldOut ? 'SOLD_OUT' : notOpenYet ? 'NOT_OPEN' : closed ? 'CLOSED' : null,
    };
  }

  /**
   * Published events that have not finished yet, soonest first. `featured` narrows it to the ones the admin
   * chose for the home page.
   */
  listEvents(opts: { featured?: boolean; limit?: number } = {}) {
    const key = `cat:events:${opts.featured ? 'featured' : 'all'}:${opts.limit ?? 0}`;
    return this.cache.wrap(key, { ttlSeconds: TTL, tags: ['catalogue:list:event'] }, async () => {
      const rows = await this.prisma.event.findMany({
        where: { status: 'PUBLISHED', deletedAt: null, endDate: { gte: today() }, ...(opts.featured ? { featured: true } : {}) },
        orderBy: [{ sortOrder: 'asc' }, { startDate: 'asc' }],
        include: { destination: true },
        take: opts.limit && opts.limit > 0 ? opts.limit : 60,
      });
      const media = await this.media.resolve(rows.map((r) => r.heroMediaId));
      const sale = new Map(await Promise.all(rows.map(async (e) => [e.id, await this.eventSale(e)] as const)));
      return rows.map((e) => ({
        id: e.id,
        slug: e.slug,
        title: e.title,
        tagline: e.tagline,
        ...sale.get(e.id)!,
        summary: e.summary,
        venue: e.venue,
        startDate: e.startDate.toISOString().slice(0, 10),
        endDate: e.endDate.toISOString().slice(0, 10),
        durationDays: e.durationDays,
        durationNights: e.durationNights,
        basePricePaise: e.basePricePaise,
        originalPricePaise: e.originalPricePaise,
        currency: e.currency,
        priceNote: e.priceNote,
        isInternational: e.isInternational,
        seatsNote: e.seatsNote,
        tags: e.tags,
        destination: { slug: e.destination.slug, name: e.destination.name },
        image: e.heroMediaId ? (media.get(e.heroMediaId) ?? null) : null,
      }));
    });
  }

  getEvent(slug: string) {
    return this.cache.wrap(`cat:event:${slug}`, { ttlSeconds: TTL, tags: [`catalogue:event:${slug}`] }, async () => {
      const e = await this.prisma.event.findFirst({
        where: { slug, status: 'PUBLISHED', deletedAt: null },
        include: { days: { orderBy: { dayNumber: 'asc' } }, destination: true },
      });
      if (!e) throw new AppError('NOT_FOUND', 'Event not found');
      const media = await this.media.resolve([e.heroMediaId]);
      return {
        id: e.id,
        slug: e.slug,
        title: e.title,
        tagline: e.tagline,
        summary: e.summary,
        description: e.description,
        venue: e.venue,
        startDate: e.startDate.toISOString().slice(0, 10),
        endDate: e.endDate.toISOString().slice(0, 10),
        durationDays: e.durationDays,
        durationNights: e.durationNights,
        basePricePaise: e.basePricePaise,
        originalPricePaise: e.originalPricePaise,
        currency: e.currency,
        priceNote: e.priceNote,
        isInternational: e.isInternational,
        seatsNote: e.seatsNote,
        tags: e.tags,
        inclusions: e.inclusions,
        exclusions: e.exclusions,
        destination: { id: e.destination.id, slug: e.destination.slug, name: e.destination.name },
        image: e.heroMediaId ? (media.get(e.heroMediaId) ?? null) : null,
        ...(await this.eventSale(e)),
        // Null means that room is not sold; the page only offers the ones priced.
        singleSupplementPaise: e.singleSupplementPaise,
        tripleSharingPaise: e.tripleSharingPaise,
        childPricePaise: e.childPricePaise,
        ...(await this.extras(e)),
        days: e.days.map((d) => ({ dayNumber: d.dayNumber, title: d.title, description: d.description })),
      };
    });
  }

  getExperience(slug: string) {
    return this.cache.wrap(`cat:experience:${slug}`, { ttlSeconds: TTL, tags: [`catalogue:experience:${slug}`] }, async () => {
      const e = await this.prisma.experience.findFirst({ where: { slug, status: 'PUBLISHED', deletedAt: null }, include: { destination: true } });
      if (!e) throw new AppError('NOT_FOUND', 'Experience not found');
      const batches = await this.prisma.batch.findMany({
        where: { experienceId: e.id, status: 'PUBLISHED', deletedAt: null, startDate: { gte: today() } },
        orderBy: { startDate: 'asc' },
        include: { pickupPoints: true },
        take: 50,
      });
      const media = await this.media.resolve([e.heroMediaId]);
      return {
        id: e.id,
        slug: e.slug,
        title: e.title,
        summary: e.summary,
        description: e.description,
        durationHours: e.durationHours,
        basePricePaise: e.basePricePaise,
        currency: e.currency,
        tags: e.tags,
        ratingAvg: e.ratingAvg,
        ratingCount: e.ratingCount,
        destination: { id: e.destination.id, slug: e.destination.slug, name: e.destination.name },
        image: e.heroMediaId ? (media.get(e.heroMediaId) ?? null) : null,
        ...(await this.extras(e)),
        batches: batches.map((b) => ({
          id: b.id,
          label: b.label,
          startDate: b.startDate.toISOString().slice(0, 10),
          pickupPoints: b.pickupPoints.map((pp) => ({ id: pp.id, name: pp.name, pickupTime: pp.pickupTime })),
        })),
      };
    });
  }

  getPage(slug: string) {
    return this.cache.wrap(`cat:page:${slug}`, { ttlSeconds: TTL, tags: [`catalogue:page:${slug}`, 'catalogue:list:collection'] }, async () => {
      const p = await this.prisma.page.findFirst({ where: { slug, status: 'PUBLISHED', deletedAt: null } });
      if (!p) throw new AppError('NOT_FOUND', 'Page not found');
      return { slug: p.slug, title: p.title, blocks: p.blocks, seo: p.seo, publishedAt: p.publishedAt, ...(await this.pageAssets(p.blocks, p.seo)) };
    });
  }

  /** Images and collection cards used by a list of blocks (also used by the admin editor's preview). */
  async pageAssets(blocks: unknown, seo?: unknown): Promise<{ media: Record<string, MediaView>; collections: Record<string, CollectionCards> }> {
    const list = Array.isArray(blocks) ? (blocks as PageBlock[]) : [];
    const seoImage = seo && typeof seo === 'object' && typeof (seo as { image?: unknown }).image === 'string' ? [(seo as { image: string }).image] : [];
    const media = Object.fromEntries((await this.media.resolve([...blockMediaIds(list), ...seoImage])).entries());
    const collections: Record<string, CollectionCards> = {};
    for (const id of blockCollectionIds(list)) {
      const c = await this.collectionCards(id);
      if (c) collections[id] = c;
    }
    return { media, collections };
  }

  /** A published collection as cards in its own order (unpublished items are skipped). */
  private async collectionCards(id: string): Promise<CollectionCards | undefined> {
    const c = await this.prisma.collection.findFirst({ where: { id, status: 'PUBLISHED', deletedAt: null } });
    if (!c) return undefined;
    const items = ((c.items as Array<{ itemType: string; itemId: string; sortOrder?: number }>) ?? []).slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const ids = (t: string) => items.filter((i) => i.itemType === t).map((i) => i.itemId);
    const live = { status: 'PUBLISHED' as const, deletedAt: null };
    const [packages, experiences] = await Promise.all([
      this.prisma.package.findMany({ where: { id: { in: ids('package') }, ...live } }),
      this.prisma.experience.findMany({ where: { id: { in: ids('experience') }, ...live } }),
    ]);
    const media = await this.media.resolve([...packages, ...experiences].map((r) => r.heroMediaId));
    const byKey = new Map<string, CollectionCard>();
    const add = (type: CollectionCard['type'], path: string, r: { id: string; slug: string; summary?: string | null; heroMediaId: string | null; ratingAvg: number | null; ratingCount: number }, title: string, basePricePaise: number | null) =>
      byKey.set(`${type}:${r.id}`, { type, id: r.id, slug: r.slug, href: `/${path}/${r.slug}`, title, summary: r.summary ?? null, basePricePaise, ratingAvg: r.ratingAvg, ratingCount: r.ratingCount, image: r.heroMediaId ? (media.get(r.heroMediaId) ?? null) : null });
    packages.forEach((r) => add('package', 'packages', r, r.title, r.basePricePaise));
    experiences.forEach((r) => add('experience', 'experiences', r, r.title, r.basePricePaise));
    const cards = items.flatMap((i) => byKey.get(`${i.itemType}:${i.itemId}`) ?? []);
    return { id: c.id, slug: c.slug, name: c.name, description: c.description, items: cards };
  }

  /** Published articles, newest first, optionally one category. */
  getCollection(slug: string) {
    return this.cache.wrap(`cat:collection:${slug}`, { ttlSeconds: TTL, tags: [`catalogue:collection:${slug}`, 'catalogue:list:package'] }, async () => {
      const c = await this.prisma.collection.findFirst({ where: { slug, status: 'PUBLISHED', deletedAt: null } });
      if (!c) throw new AppError('NOT_FOUND', 'Collection not found');
      const items = ((c.items as Array<{ itemType: string; itemId: string; sortOrder?: number }>) ?? []).sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
      );
      const ids = (t: string) => items.filter((i) => i.itemType === t).map((i) => i.itemId);
      const [packages, experiences] = await Promise.all([
        this.prisma.package.findMany({ where: { id: { in: ids('package') }, status: 'PUBLISHED', deletedAt: null } }),
        this.prisma.experience.findMany({ where: { id: { in: ids('experience') }, status: 'PUBLISHED', deletedAt: null } }),
      ]);
      // Display-ready cards in the editor's order (photo, summary, rating, link), for the collection page.
      const media = await this.media.resolve([...packages, ...experiences].map((r) => r.heroMediaId));
      const card = (type: string, r: { id: string; slug: string; summary?: string | null; ratingAvg: number | null; ratingCount: number; heroMediaId: string | null }, title: string, href: string, basePricePaise: number | null) => ({
        type, id: r.id, slug: r.slug, href, title, summary: r.summary ?? null, basePricePaise, ratingAvg: r.ratingAvg, ratingCount: r.ratingCount, image: r.heroMediaId ? (media.get(r.heroMediaId) ?? null) : null,
      });
      const byKey = new Map<string, ReturnType<typeof card>>([
        ...packages.map((p) => [`package:${p.id}`, card('package', p, p.title, `/packages/${p.slug}`, p.basePricePaise)] as const),
        ...experiences.map((p) => [`experience:${p.id}`, card('experience', p, p.title, `/experiences/${p.slug}`, p.basePricePaise)] as const),
      ]);
      return {
        slug: c.slug,
        name: c.name,
        description: c.description,
        items: items.map((i) => byKey.get(`${i.itemType}:${i.itemId}`)).filter((x): x is NonNullable<typeof x> => !!x),
        packages: packages.map((p) => ({ id: p.id, slug: p.slug, title: p.title, basePricePaise: p.basePricePaise })),
        experiences: experiences.map((p) => ({ id: p.id, slug: p.slug, title: p.title, basePricePaise: p.basePricePaise })),
      };
    });
  }

  async resolveRedirect(path: string): Promise<{ toPath: string; status: number } | undefined> {
    const r = await this.prisma.redirect.findUnique({ where: { fromPath: path } });
    return r ? { toPath: r.toPath, status: r.status } : undefined;
  }

  /** Flat URL list for the sitemap generator (web app builds the XML). */
  sitemap() {
    return this.cache.wrap('cat:sitemap', { ttlSeconds: 3600, tags: ['catalogue:sitemap'] }, async () => {
      const base = this.cfg.PUBLIC_WEB_URL.replace(/\/$/, '');
      const pick = { where: { status: 'PUBLISHED' as const, deletedAt: null }, select: { slug: true, updatedAt: true } };
      const [d, p, e, pg] = await Promise.all([
        this.prisma.destination.findMany(pick),
        this.prisma.package.findMany(pick),
        this.prisma.experience.findMany(pick),
        this.prisma.page.findMany(pick),
      ]);
      const entry = (path: string, r: { updatedAt: Date }) => ({ loc: `${base}${path}`, lastmod: r.updatedAt.toISOString() });
      return [
        ...d.map((r) => entry(`/destinations/${r.slug}`, r)),
        ...p.map((r) => entry(`/packages/${r.slug}`, r)),
        ...e.map((r) => entry(`/experiences/${r.slug}`, r)),
        ...pg.map((r) => entry(`/${r.slug}`, r)),
      ];
    });
  }
}
