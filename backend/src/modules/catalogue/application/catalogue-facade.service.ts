import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';

export type CatalogueProductType = 'PACKAGE' | 'EXPERIENCE' | 'EVENT' | 'CRUISE' | 'ROOM_TYPE';

export interface ProductInfo {
  type: CatalogueProductType;
  id: string;
  slug: string;
  title: string;
  basePricePaise: number;
  /** Price before an offer; above basePricePaise while the product is on offer. */
  originalPricePaise?: number | null;
  currency: string;
  destinationId: string;
  isInternational: boolean;
  /** Room types belong to a property. */
  parentId?: string;
}

/** What the quote needs to price and gate an event. */
export interface EventSale {
  startDate: Date;
  endDate: Date;
  salesOpenAt: Date | null;
  salesCloseAt: Date | null;
  singleSupplementPaise: number | null;
  tripleSharingPaise: number | null;
  childPricePaise: number | null;
}

export interface SearchSource {
  id: string;
  type: 'package' | 'experience' | 'cruise' | 'stay' | 'destination';
  slug: string;
  title: string;
  summary?: string;
  tags: string[];
  priceFromPaise?: number;
  durationDays?: number;
  durationHours?: number;
  durationNights?: number;
  /** Holidays: the inclusion lines, which the storefront filters by kind (meals, transfers ...). */
  inclusions?: string[];
  /** Cruises: the line, ship and ports, and the most guests one of its cabins takes. */
  cruiseLine?: string;
  shipName?: string;
  embarkPort?: string;
  disembarkPort?: string;
  maxCabinOccupancy?: number;
  rating?: number;
  ratingCount: number;
  /** The inventory/pricing product type this entity is sold as. */
  productType: string;
  destinationId?: string;
  destinationSlug?: string;
  destinationName?: string;
  lat?: number;
  lon?: number;
  /** The cover photo shown on search result cards. */
  imageId?: string;
}

export interface BatchInfo {
  id: string;
  packageId: string | null;
  experienceId: string | null;
  startDate: Date;
  endDate: Date | null;
  published: boolean;
}

export interface CustomisablePackage {
  product: ProductInfo;
  durationDays: number;
  days: Array<{ dayNumber: number; title: string }>;
  graph: {
    slots: Array<{
      id: string;
      dayNumber: number;
      kind: 'STAY' | 'ACTIVITY' | 'TRANSFER';
      defaultOptionId: string;
      options: Array<{ id: string; label: string; refType?: string; refId?: string; costPaise: number }>;
    }>;
  };
}

export interface HomePlace {
  name: string;
  description?: string;
  imageId?: string;
}

/** What the storefront home page is built from: everything published, newest first. */
export interface HomeCatalogue {
  counts: { destinations: number; indiaDestinations: number; packages: number; experiences: number; ratingCount: number; ratingAvg: number | null };
  destinations: Array<{ id: string; slug: string; name: string; country: string; region: string | null; summary: string | null; imageId?: string; places: HomePlace[]; fromPaise?: number; tripCount: number }>;
  packages: Array<{ id: string; slug: string; title: string; summary: string | null; destinationSlug: string; destinationName: string; country: string; durationDays: number; durationNights: number; pricePaise: number; tags: string[]; isInternational: boolean; rating: number | null; ratingCount: number; imageId?: string; route: string[]; places: HomePlace[]; leader: boolean }>;
  experiences: Array<{ id: string; slug: string; title: string; summary: string | null; destinationSlug: string; destinationName: string; durationHours: number | null; pricePaise: number; tags: string[]; rating: number | null; ratingCount: number; imageId?: string }>;
  collections: Array<{ slug: string; name: string; description: string | null; imageId?: string; itemCount: number }>;
  /** Published CMS pages (the footer's About and Policies links). */
  pages: Array<{ slug: string; title: string }>;
}

const placesOf = (json: unknown): HomePlace[] =>
  (Array.isArray(json) ? json : [])
    .filter((h): h is { name: string; description?: string; mediaId?: string } => !!h && typeof (h as { name?: unknown }).name === 'string')
    .map((h) => ({ name: h.name, description: h.description || undefined, imageId: h.mediaId || undefined }));

/** Read contract other modules (pricing, booking, search, customiser) use instead of touching catalogue tables. */
@Injectable()
export class CatalogueFacade {
  constructor(private readonly prisma: PrismaService) {}

  async getProduct(type: CatalogueProductType, id: string): Promise<ProductInfo | undefined> {
    switch (type) {
      case 'PACKAGE': {
        const p = await this.prisma.package.findFirst({ where: { id, status: 'PUBLISHED', deletedAt: null } });
        return p
          ? { type, id: p.id, slug: p.slug, title: p.title, basePricePaise: p.basePricePaise, originalPricePaise: p.originalPricePaise, currency: p.currency, destinationId: p.destinationId, isInternational: p.isInternational }
          : undefined;
      }
      case 'EXPERIENCE': {
        const e = await this.prisma.experience.findFirst({ where: { id, status: 'PUBLISHED', deletedAt: null } });
        return e
          ? { type, id: e.id, slug: e.slug, title: e.title, basePricePaise: e.basePricePaise, originalPricePaise: e.originalPricePaise, currency: e.currency, destinationId: e.destinationId, isInternational: false }
          : undefined;
      }
      case 'EVENT': {
        // An event only sells while it is still to come, so a finished festival cannot be added to a cart.
        const e = await this.prisma.event.findFirst({ where: { id, status: 'PUBLISHED', deletedAt: null, endDate: { gte: new Date(new Date().toISOString().slice(0, 10)) } } });
        return e
          ? { type, id: e.id, slug: e.slug, title: e.title, basePricePaise: e.basePricePaise, originalPricePaise: e.originalPricePaise, currency: e.currency, destinationId: e.destinationId, isInternational: e.isInternational }
          : undefined;
      }
    }
  }

  async requireProduct(type: CatalogueProductType, id: string): Promise<ProductInfo> {
    const p = await this.getProduct(type, id);
    if (!p) throw new AppError('NOT_FOUND', `${type.toLowerCase()} ${id} is not available`);
    return p;
  }

  /** Dates, booking window and room pricing for an event, for the quote. */
  async getEventSale(eventId: string): Promise<EventSale | undefined> {
    const e = await this.prisma.event.findFirst({ where: { id: eventId, status: 'PUBLISHED', deletedAt: null } });
    if (!e) return undefined;
    return {
      startDate: e.startDate,
      endDate: e.endDate,
      salesOpenAt: e.salesOpenAt,
      salesCloseAt: e.salesCloseAt,
      singleSupplementPaise: e.singleSupplementPaise,
      tripleSharingPaise: e.tripleSharingPaise,
      childPricePaise: e.childPricePaise,
    };
  }

  /** A cabin category of a live cruise (undefined when it was retired or belongs to another cruise). */

  async getBatch(batchId: string): Promise<BatchInfo | undefined> {
    const b = await this.prisma.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    return b && (b.packageId || b.experienceId)
      ? {
          id: b.id,
          packageId: b.packageId,
          experienceId: b.experienceId,
          startDate: b.startDate,
          endDate: b.endDate,
          published: b.status === 'PUBLISHED',
        }
      : undefined;
  }

  async getCustomisablePackage(packageId: string): Promise<CustomisablePackage | undefined> {
    const p = await this.prisma.package.findFirst({
      where: { id: packageId, status: 'PUBLISHED', deletedAt: null },
      include: { days: { orderBy: { dayNumber: 'asc' } } },
    });
    if (!p || !p.customisationGraph) return undefined;
    return {
      product: {
        type: 'PACKAGE',
        id: p.id,
        slug: p.slug,
        title: p.title,
        basePricePaise: p.basePricePaise,
        currency: p.currency,
        destinationId: p.destinationId,
        isInternational: p.isInternational,
      },
      durationDays: p.durationDays,
      days: p.days.map((d) => ({ dayNumber: d.dayNumber, title: d.title })),
      graph: p.customisationGraph as unknown as CustomisablePackage['graph'],
    };
  }

  /** Everything the search index needs about one published entity (undefined if it is not live). */
  async getSearchDocument(type: 'package' | 'experience' | 'cruise' | 'stay' | 'destination', id: string): Promise<SearchSource | undefined> {
    const dest = (d: { id: string; slug: string; name: string; lat: number | null; lng: number | null } | null) =>
      d ? { destinationId: d.id, destinationSlug: d.slug, destinationName: d.name, lat: d.lat ?? undefined, lon: d.lng ?? undefined } : {};
    switch (type) {
      case 'package': {
        const p = await this.prisma.package.findFirst({ where: { id, status: 'PUBLISHED', deletedAt: null }, include: { destination: true } });
        return p ? { id: p.id, type, slug: p.slug, title: p.title, summary: p.summary ?? undefined, tags: p.tags, priceFromPaise: p.basePricePaise, durationDays: p.durationDays, durationNights: p.durationNights, inclusions: p.inclusions, rating: p.ratingAvg ?? undefined, ratingCount: p.ratingCount, productType: 'PACKAGE', imageId: p.heroMediaId ?? undefined, ...dest(p.destination) } : undefined;
      }
      case 'experience': {
        const e = await this.prisma.experience.findFirst({ where: { id, status: 'PUBLISHED', deletedAt: null }, include: { destination: true } });
        return e ? { id: e.id, type, slug: e.slug, title: e.title, summary: e.summary ?? undefined, tags: e.tags, priceFromPaise: e.basePricePaise, durationHours: e.durationHours ?? undefined, rating: e.ratingAvg ?? undefined, ratingCount: e.ratingCount, productType: 'EXPERIENCE', imageId: e.heroMediaId ?? undefined, ...dest(e.destination) } : undefined;
      }
      case 'destination': {
        const d = await this.prisma.destination.findFirst({ where: { id, status: 'PUBLISHED', deletedAt: null } });
        return d ? { id: d.id, type, slug: d.slug, title: d.name, summary: d.summary ?? undefined, tags: [d.country.toLowerCase(), ...(d.region ? [d.region.toLowerCase()] : [])], ratingCount: 0, productType: 'DESTINATION', imageId: d.heroMediaId ?? undefined, destinationId: d.id, destinationSlug: d.slug, destinationName: d.name, lat: d.lat ?? undefined, lon: d.lng ?? undefined } : undefined;
      }
    }
  }

  /** Ids of everything published, for a full reindex. */
  async listPublishedIds(type: 'package' | 'experience' | 'cruise' | 'stay' | 'destination'): Promise<string[]> {
    const where = { status: 'PUBLISHED' as const, deletedAt: null };
    const select = { id: true };
    const rows = type === 'package' ? await this.prisma.package.findMany({ where, select }) : type === 'experience' ? await this.prisma.experience.findMany({ where, select }) : await this.prisma.destination.findMany({ where, select });
    return rows.map((r) => r.id);
  }

  /** Used by the reviews module to keep the denormalised rating on the product current. */
  async updateRating(type: 'PACKAGE' | 'EXPERIENCE' | 'CRUISE' | 'STAY', id: string, avg: number, count: number): Promise<void> {
    const data = { ratingAvg: avg, ratingCount: count };
    if (type === 'PACKAGE') await this.prisma.package.update({ where: { id }, data });
    else if (type === 'EXPERIENCE') await this.prisma.experience.update({ where: { id }, data });
  }

  /** Human names for a mixed list of catalogue items (published or not): used by portals that show "what you supply". */
  async titles(items: Array<{ type: string; id: string }>): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const ids = (t: string) => items.filter((x) => x.type === t).map((x) => x.id);
    const [pk, ex] = await Promise.all([
      this.prisma.package.findMany({ where: { id: { in: ids('PACKAGE') } }, select: { id: true, title: true } }),
      this.prisma.experience.findMany({ where: { id: { in: ids('EXPERIENCE') } }, select: { id: true, title: true } }),
    ]);
    for (const r of pk) out.set(`PACKAGE:${r.id}`, r.title);
    for (const r of ex) out.set(`EXPERIENCE:${r.id}`, r.title);
    return out;
  }

  /** Published content for the storefront home page (bounded: the newest 300 of each kind). */
  async homeCatalogue(): Promise<HomeCatalogue> {
    const live = { status: 'PUBLISHED' as const, deletedAt: null };
    const [destinations, packages, experiences, collections, pages] = await Promise.all([
      this.prisma.destination.findMany({ where: live, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: 300 }),
      this.prisma.package.findMany({ where: { ...live, destination: live }, include: { destination: true }, orderBy: { publishedAt: 'desc' }, take: 300 }),
      this.prisma.experience.findMany({ where: { ...live, destination: live }, include: { destination: true }, orderBy: { publishedAt: 'desc' }, take: 300 }),
      this.prisma.collection.findMany({ where: live, orderBy: { publishedAt: 'desc' }, take: 12 }),
      this.prisma.page.findMany({ where: live, select: { slug: true, title: true }, orderBy: { title: 'asc' }, take: 60 }),
    ]);

    // Ratings come only from real reviews (the reviews module keeps these in step).
    const rated = [...packages, ...experiences].filter((r) => r.ratingCount > 0 && r.ratingAvg !== null);
    const ratingCount = rated.reduce((n, r) => n + r.ratingCount, 0);
    const ratingAvg = ratingCount ? rated.reduce((n, r) => n + (r.ratingAvg ?? 0) * r.ratingCount, 0) / ratingCount : null;

    const fromByDestination = new Map<string, number>();
    const tripsByDestination = new Map<string, number>();
    for (const p of [...packages.map((p) => ({ d: p.destinationId, price: p.basePricePaise })), ...experiences.map((e) => ({ d: e.destinationId, price: e.basePricePaise }))]) {
      fromByDestination.set(p.d, Math.min(fromByDestination.get(p.d) ?? Infinity, p.price));
      tripsByDestination.set(p.d, (tripsByDestination.get(p.d) ?? 0) + 1);
    }

    // A collection's banner photo is its first item that has one.
    const firstImage = async (items: unknown): Promise<string | undefined> => {
      for (const it of (Array.isArray(items) ? items : []) as Array<{ itemType?: string; itemId?: string }>) {
        if (!it?.itemId) continue;
        const row =
          it.itemType === 'package' ? await this.prisma.package.findUnique({ where: { id: it.itemId }, select: { heroMediaId: true } })
          : it.itemType === 'experience' ? await this.prisma.experience.findUnique({ where: { id: it.itemId }, select: { heroMediaId: true } })
          : it.itemType === 'destination' ? await this.prisma.destination.findUnique({ where: { id: it.itemId }, select: { heroMediaId: true } })
          : null;
        if (row?.heroMediaId) return row.heroMediaId;
      }
      return undefined;
    };

    return {
      counts: {
        destinations: destinations.length,
        indiaDestinations: destinations.filter((d) => d.country.trim().toLowerCase() === 'india').length,
        packages: packages.length,
        experiences: experiences.length,
        ratingCount,
        ratingAvg,
      },
      destinations: destinations.map((d) => ({
        id: d.id, slug: d.slug, name: d.name, country: d.country, region: d.region, summary: d.summary, imageId: d.heroMediaId ?? undefined,
        places: placesOf(d.highlights), fromPaise: fromByDestination.get(d.id), tripCount: tripsByDestination.get(d.id) ?? 0,
      })),
      packages: packages.map((p) => {
        const places = placesOf(p.highlights);
        return {
          id: p.id, slug: p.slug, title: p.title, summary: p.summary, destinationSlug: p.destination.slug, destinationName: p.destination.name, country: p.destination.country,
          durationDays: p.durationDays, durationNights: p.durationNights, pricePaise: p.basePricePaise, tags: p.tags, isInternational: p.isInternational,
          rating: p.ratingAvg, ratingCount: p.ratingCount, imageId: p.heroMediaId ?? undefined, route: places.map((h) => h.name), places, leader: p.inclusions.some((x) => /leader|tour manager|escort/i.test(x)),
        };
      }),
      experiences: experiences.map((e) => ({
        id: e.id, slug: e.slug, title: e.title, summary: e.summary, destinationSlug: e.destination.slug, destinationName: e.destination.name,
        durationHours: e.durationHours, pricePaise: e.basePricePaise, tags: e.tags, rating: e.ratingAvg, ratingCount: e.ratingCount, imageId: e.heroMediaId ?? undefined,
      })),
      collections: await Promise.all(
        collections.map(async (c) => ({ slug: c.slug, name: c.name, description: c.description, imageId: await firstImage(c.items), itemCount: Array.isArray(c.items) ? c.items.length : 0 })),
      ),
      pages,
    };
  }

}
