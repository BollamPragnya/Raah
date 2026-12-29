import { Injectable } from '@nestjs/common';
import { Prisma, type ServiceOffer } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { CacheService } from '../../../common/cache/cache.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { MediaService } from '../../catalogue';
import { diff, isLive, isOfferService, liveState, OFFER_SERVICES, SERVICE_PATH, type OfferService } from '../domain/service-offer';

export interface ServiceOfferInput {
  service: string;
  title: string;
  subtitle?: string | null;
  highlight?: string | null;
  couponCode?: string | null;
  discountKind?: 'PERCENT' | 'FLAT';
  discountValue?: number;
  maxDiscountPaise?: number;
  minOrderPaise?: number;
  description?: string | null;
  terms?: string[];
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  imageMediaId?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  sortOrder?: number;
  stackable?: boolean;
  targetingRules?: Record<string, any> | null;
}

/** Only for a coupon created without any amount: read "20%" or "₹500" from the highlight, else 10%. */
function guessDiscount(highlight: string | null): { kind: 'PERCENT' | 'FLAT'; valueBps: number | null; flatPaise: number | null } {
  const pct = highlight?.match(/(\d+)\s*%/);
  if (pct) return { kind: 'PERCENT', valueBps: Math.min(10000, Math.max(1, Number(pct[1]) * 100)), flatPaise: null };
  const flat = highlight?.match(/(?:₹|Rs\.?|INR)\s*([\d,]+)/i);
  if (flat) return { kind: 'FLAT', valueBps: null, flatPaise: Number(flat[1].replace(/,/g, '')) * 100 };
  return { kind: 'PERCENT', valueBps: 1000, flatPaise: null };
}

const BARE_LIST_PATHS =new Set(['/packages', '/holidays', '/experiences', '/cruises']);
const TTL = 120;
const TAG = 'offers:service';
/** One cache tag for every service, so publishing one offer refreshes the storefront without a per-service list. */
const tags = () => [TAG];

@Injectable()
export class ServiceOffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cache: CacheService,
    private readonly media: MediaService,
  ) { }

  // -- storefront -------------------------------------------------------------------------------------------------

  /** Live offers for one service, newest sort order first. Empty means the storefront shows no offers section. */
  async forService(service: string) {
    if (!isOfferService(service)) return [];
    const all = await this.live();
    return all.filter((o) => o.service === service);
  }

  /** Every live offer, for the home page strip. Cached as one list because the home page wants them all anyway. */
  async live() {
    const rows = await this.cache.wrap(`offers:service:live`, { ttlSeconds: TTL, tags: tags() }, async () => {
      const found = await this.prisma.serviceOffer.findMany({
        where: { status: 'PUBLISHED', deletedAt: null, service: { in: [...OFFER_SERVICES] } },
        orderBy: [{ sortOrder: 'asc' }, { publishedAt: 'desc' }],
        take: 60,
      });
      const media = await this.media.resolve(found.map((r) => r.imageMediaId));
      const money = await this.discountsFor(found.map((r) => r.couponCode));
      return found.map((o) => ({
        id: o.id,
        service: o.service,
        title: o.title,
        subtitle: o.subtitle,
        highlight: o.highlight,
        couponCode: o.couponCode,
        description: o.description,
        terms: o.terms,
        ctaLabel: o.ctaLabel,
        // Named `href` because the storefront only ever needs somewhere to send the click; the admin's
        // ctaUrl is optional and falls back to the service's own page with the coupon pre-filled.
        href: (() => {
          // A bare list path (/packages, /experiences, /cruises) is not a real destination: those routes only redirect to
          // the unfiltered search, so treat it as "no link" and build the filtered service link below.
          if (o.ctaUrl && !BARE_LIST_PATHS.has(o.ctaUrl.trim().replace(/\/+$/, '').toLowerCase())) return o.ctaUrl;
          const base = SERVICE_PATH[o.service as OfferService] ?? '/offers';
          // An offer for one destination (say Goa) opens that destination's trips, not the whole list.
          const rules = o.targetingRules as { destinations?: unknown; packages?: unknown } | null;
          // An offer for exactly one package opens that package, where the discount shows in the live total.
          const pkgs = Array.isArray(rules?.packages) ? rules.packages.filter((p): p is string => typeof p === 'string' && /^[\w-]+$/.test(p.trim())) : [];
          if (pkgs.length === 1 && o.service === 'holidays') {
            return `/packages/${encodeURIComponent(pkgs[0].trim())}${o.couponCode ? `?coupon=${encodeURIComponent(o.couponCode)}` : ''}`;
          }
          const places = Array.isArray(rules?.destinations) ? rules.destinations.filter((d): d is string => typeof d === 'string' && d.trim() !== '') : [];
          const params: string[] = [];
          if (places.length === 1 && (o.service === 'holidays' || o.service === 'experiences')) params.push(`q=${encodeURIComponent(places[0].trim())}`);
          if (o.couponCode) params.push(`coupon=${encodeURIComponent(o.couponCode)}`);
          if (!params.length) return base;
          return `${base}${base.includes('?') ? '&' : '?'}${params.join('&')}`;
        })(),
        image: o.imageMediaId ? (media.get(o.imageMediaId) ?? null) : null,
        startsAt: o.startsAt.toISOString(),
        endsAt: o.endsAt ? o.endsAt.toISOString() : null,
        // What the code is worth and who it is for, read from the coupon itself so the storefront can explain the
        // offer (and its conditions) exactly as checkout will apply it.
        rules: (() => {
          const m = o.couponCode ? money.get(o.couponCode) : undefined;
          const r = (o.targetingRules ?? {}) as Record<string, unknown>;
          const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []);
          return {
            discountKind: m?.discountKind ?? null,
            discountValue: m?.discountValue ?? null,
            maxDiscountPaise: m?.maxDiscountPaise ?? null,
            minOrderPaise: m?.minOrderPaise ?? 0,
            minPax: Number(r.minPax) > 0 ? Number(r.minPax) : null,
            destinations: strings(r.destinations),
            packages: strings(r.packages),
            flightScope: typeof r.flightScope === 'string' && r.flightScope !== 'ALL' ? r.flightScope : null,
          };
        })(),
      }));
    });
    // The window is checked outside the cache so an offer starts and ends on time, not when the cache happens to expire.
    const now = new Date();
    return rows.filter((o) => isOfferService(o.service) && isLive({ status: 'PUBLISHED', startsAt: new Date(o.startsAt), endsAt: o.endsAt ? new Date(o.endsAt) : null, deletedAt: null }, now));
  }

  /** Counted when the storefront shows a card, so the admin can see which offers are worth keeping. */
  async seen(ids: string[]) {
    const unique = [...new Set(ids)].slice(0, 60);
    if (unique.length) await this.prisma.serviceOffer.updateMany({ where: { id: { in: unique } }, data: { views: { increment: 1 } } });
  }

  async clicked(id: string) {
    await this.prisma.serviceOffer.updateMany({ where: { id }, data: { clicks: { increment: 1 } } });
  }

  // -- admin ------------------------------------------------------------------------------------------------------

  /** Everything the admin screen lists, deleted offers included so the history stays readable. */
  async list(filter: { service?: string; includeDeleted?: boolean } = {}) {
    const rows = await this.prisma.serviceOffer.findMany({
      where: { ...(filter.service ? { service: filter.service } : {}), ...(filter.includeDeleted ? {} : { deletedAt: null }) },
      orderBy: [{ deletedAt: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
      take: 300,
    });
    const media = await this.media.resolve(rows.map((r) => r.imageMediaId));
    const money = await this.discountsFor(rows.map((r) => r.couponCode));
    const now = new Date();
    return rows.map((o) => ({
      ...o,
      ...(o.couponCode ? money.get(o.couponCode) : {}),
      state: liveState(o, now),
      image: o.imageMediaId ? (media.get(o.imageMediaId) ?? null) : null,
    }));
  }

  async get(id: string) {
    const o = await this.prisma.serviceOffer.findUnique({ where: { id } });
    if (!o) throw new AppError('NOT_FOUND', 'Offer not found');
    const media = await this.media.resolve([o.imageMediaId]);
    const money = await this.discountsFor([o.couponCode]);
    return { ...o, ...(o.couponCode ? money.get(o.couponCode) : {}), state: liveState(o), image: o.imageMediaId ? (media.get(o.imageMediaId) ?? null) : null };
  }

  /** The offer's whole history, newest first: who changed what, and the offer as it stood after each change. */
  async history(id: string) {
    const rows = await this.prisma.serviceOfferRevision.findMany({ where: { offerId: id }, orderBy: { createdAt: 'desc' }, take: 100 });
    // Names are resolved on the way out, so a staff member who is later renamed reads correctly in old entries too.
    const ids = [...new Set(rows.map((r) => r.actorId).filter((i): i is string => !!i))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
    const by = new Map(users.map((u) => [u.id, u.name ?? u.email]));
    return rows.map((r) => ({ ...r, actorName: (r.actorId ? by.get(r.actorId) : null) ?? r.actorName ?? 'Someone' }));
  }

  async create(actor: AuthUser, input: ServiceOfferInput) {
    const data = this.parse(input);
    const row = await this.prisma.serviceOffer.create({ data: { id: uuid7(), ...data } });
    await this.writeCoupon(row, input);
    await this.record(actor, row, 'created', undefined);
    await this.audit.record({ actorId: actor.sub, action: 'offers.service.create', entityType: 'service_offer', entityId: row.id, after: row });
    await this.cache.invalidateTags(...tags());
    return row;
  }

  async update(actor: AuthUser, id: string, input: ServiceOfferInput) {
    const before = await this.prisma.serviceOffer.findUnique({ where: { id } });
    if (!before || before.deletedAt) throw new AppError('NOT_FOUND', 'Offer not found');
    const row = await this.prisma.serviceOffer.update({ where: { id }, data: this.parse(input) });
    // A changed code must not leave the old one redeemable.
    if (before.couponCode && before.couponCode !== row.couponCode) await this.setCouponActive(before.couponCode, false);
    await this.writeCoupon(row, input);
    await this.record(actor, row, 'updated', before);
    await this.audit.record({ actorId: actor.sub, action: 'offers.service.update', entityType: 'service_offer', entityId: id, before, after: row });
    await this.cache.invalidateTags(...tags());
    return row;
  }

  async publish(actor: AuthUser, id: string) {
    const before = await this.prisma.serviceOffer.findUnique({ where: { id } });
    if (!before || before.deletedAt) throw new AppError('NOT_FOUND', 'Offer not found');
    if (!before.imageMediaId) throw new AppError('VALIDATION_FAILED', 'Add a picture before publishing: the storefront card is mostly picture.');
    const row = await this.prisma.serviceOffer.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: before.publishedAt ?? new Date() } });
    // Publishing switches the coupon on; it never recalculates the discount the admin saved.
    await this.writeCoupon(row, {});
    await this.record(actor, row, 'published', before);
    await this.audit.record({ actorId: actor.sub, action: 'offers.service.publish', entityType: 'service_offer', entityId: id, after: row });
    await this.cache.invalidateTags(...tags());
    return row;
  }

  async unpublish(actor: AuthUser, id: string) {
    const before = await this.prisma.serviceOffer.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Offer not found');
    const row = await this.prisma.serviceOffer.update({ where: { id }, data: { status: 'DRAFT' } });
    await this.setCouponActive(row.couponCode, false);
    await this.record(actor, row, 'unpublished', before);
    await this.audit.record({ actorId: actor.sub, action: 'offers.service.unpublish', entityType: 'service_offer', entityId: id, after: row });
    await this.cache.invalidateTags(...tags());
    return row;
  }

  /** Soft delete: the offer leaves the storefront and the live list, but its history stays readable. */
  async remove(actor: AuthUser, id: string) {
    const before = await this.prisma.serviceOffer.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Offer not found');
    const row = await this.prisma.serviceOffer.update({ where: { id }, data: { status: 'ARCHIVED', deletedAt: new Date() } });
    await this.setCouponActive(before.couponCode, false);
    await this.record(actor, row, 'deleted', before);
    await this.audit.record({ actorId: actor.sub, action: 'offers.service.delete', entityType: 'service_offer', entityId: id, before });
    await this.cache.invalidateTags(...tags());
    return row;
  }

  /** Brings a deleted offer back as a draft, so a delete by mistake is not the end of the offer. */
  async restore(actor: AuthUser, id: string) {
    const before = await this.prisma.serviceOffer.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Offer not found');
    const row = await this.prisma.serviceOffer.update({ where: { id }, data: { status: 'DRAFT', deletedAt: null } });
    await this.setCouponActive(row.couponCode, false);
    await this.record(actor, row, 'restored', before);
    await this.audit.record({ actorId: actor.sub, action: 'offers.service.restore', entityType: 'service_offer', entityId: id, after: row });
    await this.cache.invalidateTags(...tags());
    return row;
  }

  private serviceProductTypes(service: string): string[] {
    switch (service) {
      case 'flights':
        return ['FLIGHT'];
      case 'hotels':
        return ['HOTEL', 'ROOM_TYPE'];
      case 'holidays':
        // A customised package is still the same holiday, so its offer must still apply.
        return ['PACKAGE', 'CUSTOM_PACKAGE'];
      case 'cruises':
        // The storefront sells sailings from the cruise feed (CRUISE_SAILING) as well as catalogue cruises.
        return ['CRUISE', 'CRUISE_SAILING'];
      case 'experiences':
        return ['EXPERIENCE'];
      case 'events':
        return ['EVENT'];
      case 'bus':
        return ['BUS', 'SERVICE'];
      case 'cabs':
        return ['CAB', 'SERVICE'];
      case 'self_drive':
        return ['SELF_DRIVE', 'SERVICE'];
      default:
        return [];
    }
  }

  /**
   * Writes the coupon behind an offer. The discount the admin typed is stored exactly as typed. When this save carries no
   * amount (publishing, or an edit that left it alone) the coupon's existing discount is kept; only a brand-new coupon
   * with no amount falls back to reading the highlight text.
   */
  private async writeCoupon(row: ServiceOffer, input: Partial<ServiceOfferInput>) {
    const code = row.couponCode?.trim().toUpperCase();
    if (!code) return;
    const existing = await this.prisma.coupon.findUnique({ where: { code } });
    const common = {
      description: row.title,
      productTypes: this.serviceProductTypes(row.service),
      targetingRules: row.targetingRules === null ? Prisma.DbNull : (row.targetingRules as Prisma.InputJsonValue),
      validFrom: row.startsAt,
      validTo: row.endsAt,
      active: row.status === 'PUBLISHED' && !row.deletedAt,
    };
    let money: Prisma.CouponUpdateInput = {};
    if (input.discountValue && input.discountValue > 0) {
      const kind = input.discountKind ?? 'PERCENT';
      money = {
        kind,
        // Clearing the other field means a coupon switched from % to flat (or back) cannot keep the old value.
        valueBps: kind === 'PERCENT' ? Math.min(10000, Math.max(1, Math.round(input.discountValue * 100))) : null,
        flatPaise: kind === 'FLAT' ? Math.round(input.discountValue * 100) : null,
        maxDiscountPaise: input.maxDiscountPaise ?? null,
        minOrderPaise: input.minOrderPaise ?? 0,
        stackable: input.stackable ?? false,
      };
    } else if (!existing) {
      money = guessDiscount(row.highlight);
    } else if (input.stackable !== undefined) {
      money = { stackable: input.stackable };
    }
    if (existing) {
      await this.prisma.coupon.update({ where: { code }, data: { ...common, ...money } });
    } else {
      const m = money as { kind: string; valueBps?: number | null; flatPaise?: number | null };
      await this.prisma.coupon.create({ data: { id: uuid7(), code, ...common, ...m, kind: m.kind } });
    }
  }

  /** Unpublish, delete and restore only switch the code off or on; the discount stays as the admin saved it. */
  private async setCouponActive(code: string | null | undefined, active: boolean) {
    const c = code?.trim().toUpperCase();
    if (c) await this.prisma.coupon.updateMany({ where: { code: c }, data: { active } });
  }

  /** The coupon's discount in the admin form's units (percent, or rupees for flat), so editing shows what customers get. */
  private async discountsFor(codes: Array<string | null>) {
    const list = [...new Set(codes.filter((c): c is string => !!c))];
    const rows = list.length ? await this.prisma.coupon.findMany({ where: { code: { in: list } } }) : [];
    return new Map(
      rows.map((c) => [
        c.code,
        {
          discountKind: c.kind as 'PERCENT' | 'FLAT',
          discountValue: c.kind === 'FLAT' ? Math.round((c.flatPaise ?? 0) / 100) : Math.round((c.valueBps ?? 0) / 100),
          maxDiscountPaise: c.maxDiscountPaise,
          minOrderPaise: c.minOrderPaise,
          stackable: c.stackable,
        },
      ]),
    );
  }

  // -- internals --------------------------------------------------------------------------------------------------

  private parse(input: ServiceOfferInput) {
    if (!isOfferService(input.service)) throw new AppError('VALIDATION_FAILED', `Service must be one of: ${OFFER_SERVICES.join(', ')}`);
    const title = input.title?.trim();
    if (!title) throw new AppError('VALIDATION_FAILED', 'Give the offer a title');
    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && endsAt.getTime() <= startsAt.getTime()) throw new AppError('VALIDATION_FAILED', 'The offer must end after it starts');
    return {
      service: input.service,
      title: title.slice(0, 120),
      subtitle: input.subtitle?.trim().slice(0, 160) || null,
      highlight: input.highlight?.trim().slice(0, 60) || null,
      // Stored upper case because that is how the customer must type it at checkout.
      couponCode: input.couponCode?.trim().toUpperCase().slice(0, 40) || null,
      description: input.description?.trim().slice(0, 2000) || null,
      terms: (input.terms ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 20),
      ctaLabel: input.ctaLabel?.trim().slice(0, 40) || null,
      ctaUrl: input.ctaUrl?.trim().slice(0, 300) || null,
      imageMediaId: input.imageMediaId || null,
      targetingRules: input.targetingRules ?? undefined,
      startsAt,
      endsAt,
      sortOrder: Number.isInteger(input.sortOrder) ? Number(input.sortOrder) : 0,
    };
  }

  private async record(actor: AuthUser, after: Record<string, unknown>, action: string, before?: Record<string, unknown>) {
    await this.prisma.serviceOfferRevision.create({
      data: {
        id: uuid7(),
        offerId: after.id as string,
        action,
        actorId: actor.sub,
        // Resolved to a readable name when the history is read; the id is what is durable.
        actorName: null,
        snapshot: JSON.parse(JSON.stringify(after)),
        changed: before ? JSON.parse(JSON.stringify(diff(before, after))) : undefined,
      },
    });
  }
}
