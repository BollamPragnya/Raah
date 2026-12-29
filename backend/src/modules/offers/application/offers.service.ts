import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { tierAtLeast, USER_TIER, UserTierProvider } from '../../../common/loyalty/user-tier';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { MediaService } from '../../catalogue';
import { AppliedOffer, binMatches, chooseBest, discountFor, OfferCandidate } from '../domain/evaluator';
import { OfferCounters } from '../infrastructure/offer-counters';

export interface OfferContext {
  userId?: string;
  orderAmountPaise: number;
  items: Array<{ productType: string; productId: string; amountPaise: number; metadata?: Record<string, any> }>;
  couponCode?: string;
  cardBin?: string;
  now?: Date;
}

export interface OfferEvaluation {
  applied: AppliedOffer[];
  totalDiscountPaise: number;
  /** Why a requested coupon did not apply (shown to the customer). */
  rejected: Array<{ code: string; reason: string }>;
}

const counterKey = {
  coupon: (id: string) => `coupon:${id}`,
  couponUser: (id: string, userId: string) => `coupon:${id}:u:${userId}`,
  bank: (id: string) => `bank:${id}`,
  flash: (id: string) => `flash:${id}`,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class OffersService {
  private readonly logger = new Logger(OffersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly counters: OfferCounters,
    @Optional() @Inject(USER_TIER) private readonly tiers?: UserTierProvider,
    @Optional() private readonly media?: MediaService,
  ) {}

  /** Read-only: which offers apply and what is the best combination. */
  async evaluate(ctx: OfferContext): Promise<OfferEvaluation> {
    const now = ctx.now ?? new Date();
    const candidates: OfferCandidate[] = [];
    const rejected: OfferEvaluation['rejected'] = [];

    if (ctx.couponCode) {
      const code = ctx.couponCode.trim().toUpperCase();
      const result = await this.couponCandidate(code, ctx, now);
      if ('reason' in result) rejected.push({ code, reason: result.reason });
      else candidates.push(result.candidate);
    }

    if (ctx.cardBin) {
      const offers = await this.prisma.bankOffer.findMany({
        where: { active: true, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gte: now } }] },
      });
      for (const o of offers) {
        if (ctx.orderAmountPaise < o.minOrderPaise || !binMatches(o.binPrefixes, ctx.cardBin)) continue;
        if (o.usageLimit !== null && (await this.redemptionCount('BANK_OFFER', o.id)) >= o.usageLimit) continue;
        candidates.push({
          id: o.id,
          type: 'BANK_OFFER',
          label: o.name,
          kind: o.kind as 'PERCENT' | 'FLAT',
          valueBps: o.valueBps ?? undefined,
          flatPaise: o.flatPaise ?? undefined,
          maxDiscountPaise: o.maxDiscountPaise ?? undefined,
          stackable: o.stackable,
        });
      }
    }

    // Flash deals attach to catalogue items (UUIDs). Flights and hotels carry a supplier offer reference
    // as their productId, which can never match a deal and must not reach a UUID column.
    const dealItemIds = [...new Set(ctx.items.map((i) => i.productId).filter((id) => UUID_RE.test(id)))];
    const deals = dealItemIds.length
      ? await this.prisma.flashDeal.findMany({
          where: { active: true, startsAt: { lte: now }, endsAt: { gte: now }, itemId: { in: dealItemIds } },
        })
      : [];
    for (const d of deals) {
      const item = ctx.items.find((i) => i.productId === d.itemId);
      if (!item) continue;
      if ((await this.redemptionCount('FLASH_DEAL', d.id)) >= d.quantity) continue;
      candidates.push({
        id: d.id,
        type: 'FLASH_DEAL',
        label: d.name,
        kind: 'PERCENT',
        valueBps: d.discountBps,
        stackable: true,
        scopeAmountPaise: item.amountPaise,
      });
    }

    const best = chooseBest(candidates, ctx.orderAmountPaise);
    return { ...best, rejected };
  }

  /**
   * Reserves the applied offers for a booking: Redis counters enforce limits
   * atomically, Redemption rows make it durable. All-or-nothing.
   */
  async redeem(applied: AppliedOffer[], userId: string, bookingId: string, tx?: Tx): Promise<void> {
    const taken: string[] = [];
    try {
      for (const offer of applied) {
        for (const { key, limit, seed } of await this.limitsFor(offer, userId)) {
          if (!(await this.counters.take(key, limit, seed))) {
            throw new AppError('PRC_COUPON_INVALID', `${offer.label} is no longer available`);
          }
          taken.push(key);
        }
      }
      const client = tx ?? this.prisma;
      await client.redemption.createMany({
        data: applied.map((a) => ({
          id: uuid7(),
          offerType: a.type,
          offerId: a.id,
          userId,
          bookingId,
          amountPaise: a.discountPaise,
        })),
      });
    } catch (err) {
      await Promise.all(taken.map((k) => this.counters.giveBack(k)));
      throw err;
    }
  }

  /** Booking expired/cancelled before use: give the offers back. */
  async releaseForBooking(bookingId: string): Promise<number> {
    const rows = await this.prisma.redemption.findMany({ where: { bookingId } });
    for (const r of rows) {
      for (const key of this.keysFor(r.offerType, r.offerId, r.userId)) await this.counters.giveBack(key);
    }
    await this.prisma.redemption.deleteMany({ where: { bookingId } });
    return rows.length;
  }

  /** Called at payment time: the card's BIN must belong to the bank offer's issuer. */
  async assertBankOfferValid(offerId: string, bin: string): Promise<void> {
    const offer = await this.prisma.bankOffer.findUnique({ where: { id: offerId } });
    if (!offer || !binMatches(offer.binPrefixes, bin)) {
      throw new AppError('PRC_COUPON_INVALID', 'This card is not eligible for the bank offer applied');
    }
  }

  /**
   * The Offers tab: published packages, cruises and experiences whose price was reduced. A product is on offer when it
   * carries an original price above its current price; the current price is what checkout charges.
   */
  async listPublic() {
    const where = { status: 'PUBLISHED' as const, deletedAt: null, originalPricePaise: { not: null } };
    const include = { destination: { select: { name: true } } };
    const [packages, experiences] = await Promise.all([
      this.prisma.package.findMany({ where, include, orderBy: { updatedAt: 'desc' }, take: 60 }),
      this.prisma.experience.findMany({ where, include, orderBy: { updatedAt: 'desc' }, take: 60 }),
    ]);
    const all = [
      ...packages.map((p) => ({ p, type: 'package' as const, path: 'packages', duration: `${p.durationDays}D / ${p.durationNights}N` })),
      ...experiences.map((p) => ({ p, type: 'experience' as const, path: 'experiences', duration: p.durationHours ? `${p.durationHours} hours` : null })),
    ].filter(({ p }) => p.originalPricePaise !== null && p.originalPricePaise > p.basePricePaise);
    const media = this.media ? await this.media.resolve(all.map(({ p }) => p.heroMediaId)) : new Map<string, unknown>();
    return {
      offers: all.map(({ p, type, path, duration }) => ({
        id: p.id,
        type,
        slug: p.slug,
        href: `/${path}/${p.slug}`,
        title: p.title,
        summary: p.summary,
        destination: p.destination.name,
        duration,
        ratingAvg: p.ratingAvg,
        ratingCount: p.ratingCount,
        originalPaise: p.originalPricePaise!,
        pricePaise: p.basePricePaise,
        discountPercent: Math.round((1 - p.basePricePaise / p.originalPricePaise!) * 100),
        endsAt: p.offerEndsAt,
        image: p.heroMediaId ? (media.get(p.heroMediaId) ?? null) : null,
      })),
    };
  }

  // -- internals ------------------------------------------------------------

  private async couponCandidate(
    code: string,
    ctx: OfferContext,
    now: Date,
  ): Promise<{ candidate: OfferCandidate } | { reason: string }> {
    const c = await this.prisma.coupon.findUnique({ where: { code } });
    if (!c || !c.active) return { reason: 'Invalid coupon code' };
    if (c.validFrom > now || (c.validTo && c.validTo < now)) return { reason: 'This coupon has expired' };
    if (ctx.orderAmountPaise < c.minOrderPaise) {
      return { reason: `Minimum order is INR ${(c.minOrderPaise / 100).toFixed(0)}` };
    }
    if (c.productTypes.length && !ctx.items.some((i) => c.productTypes.includes(i.productType))) {
      return { reason: 'Coupon is not valid for these items' };
    }
    if (c.targetingRules && typeof c.targetingRules === 'object') {
      const targetingError = this.validateTargeting(c.targetingRules as Record<string, any>, await this.withPackageInfo(ctx));
      if (targetingError) return { reason: targetingError };
    }
    if (c.usageLimit !== null && (await this.redemptionCount('COUPON', c.id)) >= c.usageLimit) {
      return { reason: 'This coupon has been fully redeemed' };
    }
    if (c.perUserLimit !== null) {
      if (!ctx.userId) return { reason: 'Sign in to use this coupon' };
      const used = await this.prisma.redemption.count({ where: { offerType: 'COUPON', offerId: c.id, userId: ctx.userId } });
      if (used >= c.perUserLimit) return { reason: 'You have already used this coupon' };
    }
    if (c.minTier) {
      if (!ctx.userId) return { reason: `Sign in to use this ${c.minTier.toLowerCase()} member coupon` };
      const tier = (await this.tiers?.tierOf(ctx.userId)) ?? 'MEMBER';
      if (!tierAtLeast(tier, c.minTier)) return { reason: `This coupon is for ${c.minTier.toLowerCase()} members and above` };
    }
    const candidate: OfferCandidate = {
      id: c.id,
      type: 'COUPON',
      label: c.code,
      kind: c.kind as 'PERCENT' | 'FLAT',
      valueBps: c.valueBps ?? undefined,
      flatPaise: c.flatPaise ?? undefined,
      maxDiscountPaise: c.maxDiscountPaise ?? undefined,
      stackable: c.stackable,
    };
    if (discountFor(candidate, ctx.orderAmountPaise) <= 0) return { reason: 'Coupon gives no discount on this order' };
    return { candidate };
  }

  private async limitsFor(offer: AppliedOffer, userId: string): Promise<Array<{ key: string; limit: number; seed: number }>> {
    const out: Array<{ key: string; limit: number; seed: number }> = [];
    if (offer.type === 'COUPON') {
      const c = await this.prisma.coupon.findUniqueOrThrow({ where: { id: offer.id } });
      if (c.usageLimit !== null) {
        out.push({ key: counterKey.coupon(c.id), limit: c.usageLimit, seed: await this.redemptionCount('COUPON', c.id) });
      }
      if (c.perUserLimit !== null) {
        const seed = await this.prisma.redemption.count({ where: { offerType: 'COUPON', offerId: c.id, userId } });
        out.push({ key: counterKey.couponUser(c.id, userId), limit: c.perUserLimit, seed });
      }
    } else if (offer.type === 'BANK_OFFER') {
      const o = await this.prisma.bankOffer.findUniqueOrThrow({ where: { id: offer.id } });
      if (o.usageLimit !== null) {
        out.push({ key: counterKey.bank(o.id), limit: o.usageLimit, seed: await this.redemptionCount('BANK_OFFER', o.id) });
      }
    } else {
      const d = await this.prisma.flashDeal.findUniqueOrThrow({ where: { id: offer.id } });
      out.push({ key: counterKey.flash(d.id), limit: d.quantity, seed: await this.redemptionCount('FLASH_DEAL', d.id) });
    }
    return out;
  }

  private keysFor(offerType: string, offerId: string, userId: string): string[] {
    if (offerType === 'COUPON') return [counterKey.coupon(offerId), counterKey.couponUser(offerId, userId)];
    if (offerType === 'BANK_OFFER') return [counterKey.bank(offerId)];
    return [counterKey.flash(offerId)];
  }

  private redemptionCount(offerType: string, offerId: string): Promise<number> {
    return this.prisma.redemption.count({ where: { offerType, offerId } });
  }

  /**
   * Quote items carry a destination id, but offers are written with names ("Goa") and package slugs. Look both up once
   * so a rule can match what the admin typed.
   */
  private async withPackageInfo(ctx: OfferContext): Promise<OfferContext> {
    const ids = [...new Set(ctx.items.filter((i) => i.productType === 'PACKAGE' && UUID_RE.test(i.productId)).map((i) => i.productId))];
    if (!ids.length) return ctx;
    const rows = await this.prisma.package.findMany({ where: { id: { in: ids } }, select: { id: true, slug: true, destination: { select: { name: true } } } });
    const by = new Map(rows.map((r) => [r.id, r]));
    return {
      ...ctx,
      items: ctx.items.map((i) => {
        const r = by.get(i.productId);
        return r ? { ...i, metadata: { ...i.metadata, destinationName: r.destination.name, packageSlug: r.slug } } : i;
      }),
    };
  }

  private validateTargeting(rules: Record<string, any>, ctx: OfferContext): string | null {
    if (!rules || Object.keys(rules).length === 0) return null;

    // 1. Flights validation
    if (rules.eligibleCarriers && Array.isArray(rules.eligibleCarriers) && rules.eligibleCarriers.length > 0) {
      const flightItems = ctx.items.filter((i) => i.productType === 'FLIGHT');
      if (flightItems.length > 0) {
        const matchesCarrier = flightItems.some((item) => {
          const carrier = (
            item.metadata?.carrierCode ||
            item.metadata?.carrier ||
            item.metadata?.airlineCode ||
            item.metadata?.airline ||
            ''
          ).toString().trim().toUpperCase();
          return rules.eligibleCarriers.some((ec: string) => ec.trim().toUpperCase() === carrier);
        });
        if (!matchesCarrier) {
          const names = rules.eligibleCarriers.join(', ');
          return `Offer valid only on ${names} flights`;
        }
      }
    }

    if (rules.flightScope && rules.flightScope !== 'ALL') {
      const flightItems = ctx.items.filter((i) => i.productType === 'FLIGHT');
      if (flightItems.length > 0) {
        if (rules.flightScope === 'DOMESTIC_ONLY') {
          const hasIntl = flightItems.some(
            (i) => i.metadata?.isDomestic === false || i.metadata?.flightScope === 'INTERNATIONAL' || i.metadata?.isInternational === true,
          );
          if (hasIntl) {
            return 'Offer valid only on domestic flights';
          }
        } else if (rules.flightScope === 'INTL_ONLY') {
          const hasDomestic = flightItems.some(
            (i) => i.metadata?.isDomestic === true || i.metadata?.flightScope === 'DOMESTIC' || i.metadata?.isInternational === false,
          );
          if (hasDomestic) {
            return 'Offer valid only on international flights';
          }
        }
      }
    }

    if (rules.eligibleCabins && Array.isArray(rules.eligibleCabins) && rules.eligibleCabins.length > 0) {
      const flightItems = ctx.items.filter((i) => i.productType === 'FLIGHT');
      if (flightItems.length > 0) {
        const matchesCabin = flightItems.some((item) => {
          const cabin = (item.metadata?.cabinClass || item.metadata?.cabin || '').toString().trim().toUpperCase();
          return rules.eligibleCabins.some((c: string) => c.trim().toUpperCase() === cabin);
        });
        if (!matchesCabin) {
          return `Offer valid only on ${rules.eligibleCabins.join(', ')} class bookings`;
        }
      }
    }

    if (rules.eligibleSectors && Array.isArray(rules.eligibleSectors) && rules.eligibleSectors.length > 0) {
      const transportItems = ctx.items.filter((i) => i.productType === 'FLIGHT' || i.productType === 'BUS');
      if (transportItems.length > 0) {
        const matchesSector = transportItems.some((item) => {
          const sector = (
            item.metadata?.sector ||
            item.metadata?.route ||
            (item.metadata?.origin && item.metadata?.destination ? `${item.metadata.origin}-${item.metadata.destination}` : '')
          ).toString().trim().toUpperCase();
          return rules.eligibleSectors.some((s: string) => s.trim().toUpperCase() === sector);
        });
        if (!matchesSector) {
          return `Offer valid only on routes: ${rules.eligibleSectors.join(', ')}`;
        }
      }
    }

    // 2. Hotels validation
    if (rules.minStarRating && Number(rules.minStarRating) > 0) {
      const hotelItems = ctx.items.filter((i) => i.productType === 'HOTEL' || i.productType === 'ROOM_TYPE');
      if (hotelItems.length > 0) {
        const matchesStar = hotelItems.some((item) => {
          const star = Number(item.metadata?.starRating ?? item.metadata?.stars ?? 0);
          return star >= Number(rules.minStarRating);
        });
        if (!matchesStar) {
          return `Offer valid only for hotels with ${rules.minStarRating}+ star rating`;
        }
      }
    }

    if (rules.minNights && Number(rules.minNights) > 0) {
      const hotelItems = ctx.items.filter((i) => i.productType === 'HOTEL' || i.productType === 'ROOM_TYPE');
      if (hotelItems.length > 0) {
        const matchesNights = hotelItems.some((item) => {
          const nights = Number(item.metadata?.nights ?? item.metadata?.durationNights ?? 1);
          return nights >= Number(rules.minNights);
        });
        if (!matchesNights) {
          return `Minimum stay of ${rules.minNights} nights required for this offer`;
        }
      }
    }

    if (rules.eligibleCities && Array.isArray(rules.eligibleCities) && rules.eligibleCities.length > 0) {
      const hotelItems = ctx.items.filter((i) => i.productType === 'HOTEL' || i.productType === 'ROOM_TYPE');
      if (hotelItems.length > 0) {
        const matchesCity = hotelItems.some((item) => {
          const city = (item.metadata?.city || item.metadata?.destination || '').toString().toLowerCase();
          return rules.eligibleCities.some((c: string) => c.toLowerCase() === city);
        });
        if (!matchesCity) {
          return `Offer valid only for hotels in ${rules.eligibleCities.join(', ')}`;
        }
      }
    }

    // 3. Cabs validation
    if (rules.cabTripTypes && Array.isArray(rules.cabTripTypes) && rules.cabTripTypes.length > 0) {
      const cabItems = ctx.items.filter((i) => i.productType === 'CAB' || i.productType === 'SERVICE');
      if (cabItems.length > 0) {
        const matchesType = cabItems.some((item) => {
          const tripType = (item.metadata?.tripType || '').toString().toUpperCase();
          return rules.cabTripTypes.some((t: string) => t.toUpperCase() === tripType);
        });
        if (!matchesType) {
          return `Offer valid only for ${rules.cabTripTypes.join(', ')} cab bookings`;
        }
      }
    }

    if (rules.vehicleClasses && Array.isArray(rules.vehicleClasses) && rules.vehicleClasses.length > 0) {
      const cabItems = ctx.items.filter((i) => i.productType === 'CAB' || i.productType === 'SELF_DRIVE' || i.productType === 'SERVICE');
      if (cabItems.length > 0) {
        const matchesClass = cabItems.some((item) => {
          const vClass = (item.metadata?.vehicleClass || item.metadata?.carType || '').toString().toUpperCase();
          return rules.vehicleClasses.some((vc: string) => vc.toUpperCase() === vClass);
        });
        if (!matchesClass) {
          return `Offer valid only for ${rules.vehicleClasses.join(', ')} vehicles`;
        }
      }
    }

    // 4. Bus validation
    if (rules.busOperators && Array.isArray(rules.busOperators) && rules.busOperators.length > 0) {
      const busItems = ctx.items.filter((i) => i.productType === 'BUS');
      if (busItems.length > 0) {
        const matchesOp = busItems.some((item) => {
          const op = (item.metadata?.operator || item.metadata?.busOperator || item.metadata?.agency || '').toString().toLowerCase().trim();
          return rules.busOperators.some((bo: string) => {
            const target = bo.toLowerCase().trim();
            return op === target || op.includes(target) || target.includes(op);
          });
        });
        if (!matchesOp) {
          return `Offer valid only on ${rules.busOperators.join(', ')} buses`;
        }
      }
    }

    // 5. Holidays / Packages validation
    if (rules.minPax && Number(rules.minPax) > 0) {
      const holidayItems = ctx.items.filter((i) => i.productType === 'PACKAGE');
      if (holidayItems.length > 0) {
        const matchesPax = holidayItems.some((item) => {
          const pax = Number(item.metadata?.pax ?? item.metadata?.adults ?? 1);
          return pax >= Number(rules.minPax);
        });
        if (!matchesPax) {
          return `Minimum ${rules.minPax} travelers required for this offer`;
        }
      }
    }

    if (rules.packages && Array.isArray(rules.packages) && rules.packages.length > 0) {
      const holidayItems = ctx.items.filter((i) => i.productType === 'PACKAGE');
      if (holidayItems.length > 0) {
        const wanted = rules.packages.map((p: string) => String(p).trim().toLowerCase());
        const matchesPackage = holidayItems.some((item) => wanted.includes(String(item.metadata?.packageSlug ?? '').toLowerCase()) || wanted.includes(item.productId.toLowerCase()));
        if (!matchesPackage) return 'Offer valid only on selected holiday packages';
      }
    }

    if (rules.destinations && Array.isArray(rules.destinations) && rules.destinations.length > 0) {
      const holidayItems = ctx.items.filter((i) => i.productType === 'PACKAGE');
      if (holidayItems.length > 0) {
        const matchesDest = holidayItems.some((item) => {
          const names = [item.metadata?.destinationName, item.metadata?.destination].map((v) => (v ?? '').toString().trim().toLowerCase());
          return rules.destinations.some((d: string) => names.includes(String(d).trim().toLowerCase()));
        });
        if (!matchesDest) {
          return `Offer valid only for packages to ${rules.destinations.join(', ')}`;
        }
      }
    }

    // 6. Self-Drive
    if (rules.minRentalHours && Number(rules.minRentalHours) > 0) {
      const sdItems = ctx.items.filter((i) => i.productType === 'SELF_DRIVE');
      if (sdItems.length > 0) {
        const matchesHours = sdItems.some((item) => {
          const hours = Number(item.metadata?.hours ?? item.metadata?.rentalHours ?? 0);
          return hours >= Number(rules.minRentalHours);
        });
        if (!matchesHours) {
          return `Minimum rental duration of ${rules.minRentalHours} hours required`;
        }
      }
    }

    return null;
  }
}
