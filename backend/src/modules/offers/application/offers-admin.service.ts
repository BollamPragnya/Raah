import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';

type CouponInput = {
  code: string;
  description?: string;
  kind: 'PERCENT' | 'FLAT';
  valueBps?: number;
  flatPaise?: number;
  maxDiscountPaise?: number;
  minOrderPaise?: number;
  productTypes?: string[];
  stackable?: boolean;
  usageLimit?: number;
  perUserLimit?: number;
  minTier?: string;
  targetingRules?: Record<string, any> | null;
  validFrom: string;
  validTo?: string;
  active?: boolean;
};

type BankOfferInput = {
  name: string;
  bankName: string;
  binPrefixes: string[];
  kind: 'PERCENT' | 'FLAT';
  valueBps?: number;
  flatPaise?: number;
  maxDiscountPaise?: number;
  minOrderPaise?: number;
  stackable?: boolean;
  usageLimit?: number;
  validFrom: string;
  validTo?: string;
  active?: boolean;
};

type FlashDealInput = {
  name: string;
  itemType: string;
  itemId: string;
  discountBps: number;
  quantity: number;
  startsAt: string;
  endsAt: string;
  active?: boolean;
};

function assertValue(kind: string, valueBps?: number, flatPaise?: number): void {
  if (kind === 'PERCENT' && (!valueBps || valueBps <= 0 || valueBps > 10_000)) {
    throw new AppError('VALIDATION_FAILED', 'valueBps must be between 1 and 10000 for a percentage offer');
  }
  if (kind === 'FLAT' && (!flatPaise || flatPaise <= 0)) {
    throw new AppError('VALIDATION_FAILED', 'flatPaise must be positive for a flat offer');
  }
}

@Injectable()
export class OffersAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async createCoupon(actor: AuthUser, input: CouponInput) {
    assertValue(input.kind, input.valueBps, input.flatPaise);
    try {
      const row = await this.prisma.coupon.create({
        data: {
          id: uuid7(),
          ...input,
          code: input.code.trim().toUpperCase(),
          productTypes: input.productTypes ?? [],
          targetingRules: input.targetingRules ?? undefined,
          validFrom: new Date(input.validFrom),
          validTo: input.validTo ? new Date(input.validTo) : undefined,
        },
      });
      await this.audit.record({ actorId: actor.sub, action: 'offers.coupon.create', entityType: 'coupon', entityId: row.id, after: row });
      return row;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'Coupon code already exists');
      throw err;
    }
  }

  async setCouponActive(actor: AuthUser, id: string, active: boolean) {
    const before = await this.prisma.coupon.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Coupon not found');
    const after = await this.prisma.coupon.update({ where: { id }, data: { active } });
    await this.audit.record({ actorId: actor.sub, action: 'offers.coupon.toggle', entityType: 'coupon', entityId: id, before, after });
    return after;
  }

  listCoupons() {
    return this.prisma.coupon.findMany({ orderBy: { validFrom: 'desc' }, take: 200 });
  }

  async createBankOffer(actor: AuthUser, input: BankOfferInput) {
    assertValue(input.kind, input.valueBps, input.flatPaise);
    if (input.binPrefixes.some((p) => !/^\d{4,8}$/.test(p))) throw new AppError('VALIDATION_FAILED', 'BIN prefixes must be 4-8 digits');
    const row = await this.prisma.bankOffer.create({
      data: {
        id: uuid7(),
        ...input,
        validFrom: new Date(input.validFrom),
        validTo: input.validTo ? new Date(input.validTo) : undefined,
      },
    });
    await this.audit.record({ actorId: actor.sub, action: 'offers.bank.create', entityType: 'bank_offer', entityId: row.id, after: row });
    return row;
  }

  listBankOffers() {
    return this.prisma.bankOffer.findMany({ orderBy: { validFrom: 'desc' }, take: 200 });
  }

  async createFlashDeal(actor: AuthUser, input: FlashDealInput) {
    if (input.discountBps <= 0 || input.discountBps > 9_000) throw new AppError('VALIDATION_FAILED', 'discountBps must be 1-9000');
    if (new Date(input.endsAt) <= new Date(input.startsAt)) throw new AppError('VALIDATION_FAILED', 'endsAt must be after startsAt');
    const row = await this.prisma.flashDeal.create({
      data: { id: uuid7(), ...input, startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt) },
    });
    await this.audit.record({ actorId: actor.sub, action: 'offers.flash.create', entityType: 'flash_deal', entityId: row.id, after: row });
    return row;
  }

  listFlashDeals() {
    return this.prisma.flashDeal.findMany({ orderBy: { startsAt: 'desc' }, take: 200 });
  }

  // -- offers on packages, experiences and cruises: a reduced price between two dates -----------------------

  /**
   * An offer is stored as offerPricePaise + dates. While it runs the worker moves the product to that price and keeps the
   * regular price in originalPricePaise; when it ends the regular price comes back. Checkout always charges basePricePaise
   * (cruise cabin fares and dated departure rates are cut by the same ratio, see the cost resolver).
   */
  private table(type: OfferProductType): OfferTable {
    return (type === 'package' ? this.prisma.package : this.prisma.experience) as unknown as OfferTable;
  }

  async listProductOffers() {
    const out: Array<Record<string, unknown>> = [];
    for (const type of OFFER_TYPES) {
      const rows = await this.table(type).findMany({
        where: { status: 'PUBLISHED', deletedAt: null },
        // Experiences have no day count and packages/cruises no hours; Prisma rejects a select of a field the model lacks.
        select: { id: true, title: true, ...(type === 'experience' ? { durationHours: true } : { durationDays: true, durationNights: true }), basePricePaise: true, originalPricePaise: true, offerPricePaise: true, offerStartsAt: true, offerEndsAt: true, destination: { select: { name: true } } },
        orderBy: { title: 'asc' },
        take: 500,
      });
      for (const r of rows) {
        const live = r.originalPricePaise !== null && r.originalPricePaise > r.basePricePaise;
        const { destination, ...p } = r;
        out.push({ ...p, type, destination: destination?.name ?? '', onOffer: live, scheduled: !live && r.offerPricePaise !== null, regularPricePaise: live ? r.originalPricePaise : r.basePricePaise });
      }
    }
    return out;
  }

  async setProductOffer(actor: AuthUser, type: OfferProductType, id: string, input: { offerPricePaise: number; startsAt?: string; endsAt?: string }) {
    await this.writeProductOffer(actor, type, id, input, () => input.offerPricePaise);
    await this.syncProductOffers();
    return { id };
  }

  /** The same percentage or amount off many products. A product that cannot take the offer is counted as skipped; the rest still apply. */
  async setProductOffers(actor: AuthUser, input: { items: OfferProductRef[]; percentOff?: number; amountOffPaise?: number; startsAt?: string; endsAt: string }) {
    const { percentOff, amountOffPaise } = input;
    if ((percentOff === undefined) === (amountOffPaise === undefined)) throw new AppError('VALIDATION_FAILED', 'Give either a percentage or an amount off');
    this.offerDates(input);
    // A percentage is rounded down to a whole rupee, so the offer is never less than the percentage shown.
    const price = (regular: number) => (percentOff !== undefined ? Math.floor((regular * (100 - percentOff)) / 10000) * 100 : regular - amountOffPaise!);
    const result = await this.forEachProduct(input.items, ({ type, id }) => this.writeProductOffer(actor, type, id, input, price));
    await this.syncProductOffers();
    return result;
  }

  /** Ends the offers on many products now. */
  removeProductOffers(actor: AuthUser, items: OfferProductRef[]) {
    return this.forEachProduct(items, ({ type, id }) => this.removeProductOffer(actor, type, id));
  }

  private async forEachProduct(items: OfferProductRef[], run: (item: OfferProductRef) => Promise<unknown>) {
    let updated = 0;
    let skipped = 0;
    for (const item of items) {
      try {
        await run(item);
        updated++;
      } catch (err) {
        if (!(err instanceof AppError)) throw err;
        skipped++;
      }
    }
    return { updated, skipped };
  }

  private offerDates(input: { startsAt?: string; endsAt?: string }) {
    const startsAt = input.startsAt ? new Date(input.startsAt) : null;
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && endsAt <= new Date()) throw new AppError('VALIDATION_FAILED', 'The end date must be in the future');
    if (startsAt && endsAt && endsAt <= startsAt) throw new AppError('VALIDATION_FAILED', 'The end date must be after the start date');
    return { startsAt, endsAt };
  }

  /** Stores the offer only; the caller runs the sync that puts it live. */
  private async writeProductOffer(actor: AuthUser, type: OfferProductType, id: string, input: { startsAt?: string; endsAt?: string }, priceFor: (regularPaise: number) => number) {
    const before = await this.table(type).findFirst({ where: { id, status: 'PUBLISHED', deletedAt: null } });
    if (!before) throw new AppError('NOT_FOUND', 'Product not found');
    const live = before.originalPricePaise !== null && before.originalPricePaise > before.basePricePaise;
    const regular = live ? before.originalPricePaise! : before.basePricePaise;
    const { startsAt, endsAt } = this.offerDates(input);
    const offerPricePaise = priceFor(regular);
    if (offerPricePaise < 1 || offerPricePaise >= regular) throw new AppError('VALIDATION_FAILED', 'The offer price must be lower than the regular price');
    // Back to the regular price first; the sync below applies the new offer when its window is open.
    await this.table(type).update({ where: { id }, data: { basePricePaise: regular, originalPricePaise: null, offerPricePaise, offerStartsAt: startsAt, offerEndsAt: endsAt } });
    await this.audit.record({ actorId: actor.sub, action: `offers.${type}.set`, entityType: type, entityId: id, before: { basePricePaise: before.basePricePaise, originalPricePaise: before.originalPricePaise }, after: { regularPricePaise: regular, offerPricePaise, startsAt: input.startsAt, endsAt: input.endsAt } });
  }

  /** Ends the offer now: the product goes back to its regular price. */
  async removeProductOffer(actor: AuthUser, type: OfferProductType, id: string) {
    const before = await this.table(type).findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new AppError('NOT_FOUND', 'Product not found');
    const live = before.originalPricePaise !== null && before.originalPricePaise > before.basePricePaise;
    await this.table(type).update({ where: { id }, data: { basePricePaise: live ? before.originalPricePaise! : before.basePricePaise, originalPricePaise: null, offerPricePaise: null, offerStartsAt: null, offerEndsAt: null } });
    await this.audit.record({ actorId: actor.sub, action: `offers.${type}.remove`, entityType: type, entityId: id, before: { basePricePaise: before.basePricePaise, originalPricePaise: before.originalPricePaise } });
    return { id };
  }

  /** Worker tick (every minute): starts offers whose start date has come and ends the ones whose end date has passed. */
  async syncProductOffers(now = new Date()): Promise<number> {
    let changed = 0;
    for (const type of OFFER_TYPES) {
      const table = this.table(type);
      const ended = await table.findMany({ where: { offerEndsAt: { lt: now } } });
      for (const p of ended) {
        const live = p.originalPricePaise !== null && p.originalPricePaise > p.basePricePaise;
        await table.update({ where: { id: p.id }, data: { basePricePaise: live ? p.originalPricePaise! : p.basePricePaise, originalPricePaise: null, offerPricePaise: null, offerStartsAt: null, offerEndsAt: null } });
        changed++;
      }
      const due = await table.findMany({
        where: {
          offerPricePaise: { not: null },
          originalPricePaise: null,
          AND: [{ OR: [{ offerStartsAt: null }, { offerStartsAt: { lte: now } }] }, { OR: [{ offerEndsAt: null }, { offerEndsAt: { gte: now } }] }],
        },
      });
      for (const p of due) {
        if (p.offerPricePaise! >= p.basePricePaise) continue;
        await table.update({ where: { id: p.id }, data: { originalPricePaise: p.basePricePaise, basePricePaise: p.offerPricePaise! } });
        changed++;
      }
    }
    return changed;
  }
}

export const OFFER_TYPES = ['package', 'experience'] as const;
export type OfferProductType = (typeof OFFER_TYPES)[number];
type OfferProductRef = { type: OfferProductType; id: string };

/** The three offer-capable tables share these columns; this is the part of the Prisma delegate this service uses. */
interface OfferRow {
  id: string;
  basePricePaise: number;
  originalPricePaise: number | null;
  offerPricePaise: number | null;
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
interface OfferTable {
  findMany(args: Record<string, unknown>): Promise<OfferRow[]>;
  findFirst(args: Record<string, unknown>): Promise<OfferRow | null>;
  update(args: Record<string, unknown>): Promise<OfferRow>;
}
