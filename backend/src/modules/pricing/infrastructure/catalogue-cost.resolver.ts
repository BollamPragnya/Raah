import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { CatalogueFacade } from '../../catalogue';
import { InventoryService } from '../../inventory';
import { CostResolver, CostResolverRegistry, QuoteItemRequest, ResolveContext, ResolvedCost } from '../application/cost-resolver.registry';
import { roundHalfUp } from '../domain/pricing-engine';

const NIGHT = 86_400_000;

/** Built-in resolvers for catalogue products (packages, experiences, cruises, hotel rooms). */
@Injectable()
export class CatalogueCostResolver implements CostResolver, OnModuleInit {
  readonly productTypes = ['PACKAGE', 'EXPERIENCE', 'EVENT'] as const;

  constructor(
    private readonly registry: CostResolverRegistry,
    private readonly catalogue: CatalogueFacade,
    private readonly inventory: InventoryService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async resolve(item: QuoteItemRequest, ctx: ResolveContext): Promise<ResolvedCost> {
    const type = item.productType as 'PACKAGE' | 'EXPERIENCE' | 'EVENT';
    const product = await this.catalogue.requireProduct(type, item.productId);
    const children = item.children ?? 0;
    const meta: Record<string, unknown> = { adults: item.adults, children, slug: product.slug };

    // An event sells on its own fixed dates: the booking window is checked here, the room the guest wants
    // sets the per-person price, and its own departure holds the places so it cannot be oversold.
    if (type === 'EVENT') {
      const sale = await this.catalogue.getEventSale(product.id);
      if (!sale) throw new AppError('NOT_FOUND', 'This event is no longer on sale');
      const now = new Date();
      if (sale.salesOpenAt && now < sale.salesOpenAt) throw new AppError('VALIDATION_FAILED', 'Bookings for this event have not opened yet');
      if (sale.salesCloseAt && now > sale.salesCloseAt) throw new AppError('VALIDATION_FAILED', 'Bookings for this event have closed');
      if (now > sale.endDate) throw new AppError('VALIDATION_FAILED', 'This event has already finished');

      const occupancy = typeof item.options?.occupancy === 'string' ? item.options.occupancy.toUpperCase() : 'TWIN';
      if (!['TWIN', 'SINGLE', 'TRIPLE'].includes(occupancy)) throw new AppError('VALIDATION_FAILED', 'Choose twin, single or triple sharing');
      if (occupancy === 'SINGLE' && sale.singleSupplementPaise === null) throw new AppError('VALIDATION_FAILED', 'A room of your own is not offered on this event');
      if (occupancy === 'TRIPLE' && sale.tripleSharingPaise === null) throw new AppError('VALIDATION_FAILED', 'Triple sharing is not offered on this event');
      const perAdult =
        occupancy === 'SINGLE' ? product.basePricePaise + (sale.singleSupplementPaise ?? 0)
        : occupancy === 'TRIPLE' ? (sale.tripleSharingPaise ?? product.basePricePaise)
        : product.basePricePaise;
      const perChild = sale.childPricePaise ?? roundHalfUp((perAdult * this.cfg.CHILD_PRICE_BPS) / 10_000);

      // Places are optional: an event with no departure sells without a limit.
      const departure = await this.inventory.findDeparture('EVENT', product.id, sale.startDate);
      if (departure) {
        const people = item.adults + children;
        const alreadyHeld = Math.max(0, Number(item.options?.heldSeats ?? 0) || 0);
        if (departure.status !== 'OPEN' || departure.available + alreadyHeld < people) throw new AppError('INV_SOLD_OUT', 'There are not enough places left on this event');
      }
      ctx.travellers = (ctx.travellers ?? 0) + item.adults + children;
      ctx.tripDays = Math.max(ctx.tripDays ?? 0, Math.round((sale.endDate.getTime() - sale.startDate.getTime()) / NIGHT) + 1);
      return {
        productType: type,
        productId: product.id,
        title: product.title,
        costPaise: perAdult * item.adults + perChild * children,
        currency: product.currency,
        destinationId: product.destinationId,
        isInternational: product.isInternational,
        departureId: departure?.id,
        // An event is a dated holiday, so it carries a package's markup and tax rules.
        pricingType: 'PACKAGE',
        meta: { ...meta, occupancy, destinationId: product.destinationId, startDate: sale.startDate.toISOString().slice(0, 10), endDate: sale.endDate.toISOString().slice(0, 10) },
      };
    }

    // Per-person products. A dated departure may carry its own rate.
    // A product on offer carries its reduced price in basePricePaise and the regular price in originalPricePaise.
    // Prices that do not come from basePricePaise (cabin fares, dated departure rates) are cut by the same ratio.
    const regular = product.originalPricePaise && product.originalPricePaise > product.basePricePaise ? product.originalPricePaise : product.basePricePaise;
    const offerRatio = product.basePricePaise / regular;
    const withOffer = (paise: number) => (offerRatio === 1 ? paise : Math.round(paise * offerRatio));
    let unit = product.basePricePaise;
    let departureId: string | undefined;
    if (item.departureId) {
      const dep = await this.inventory.getDeparture(item.departureId);
      if (!dep || dep.itemId !== product.id || dep.itemType !== type) {
        throw new AppError('VALIDATION_FAILED', 'Departure does not belong to this product');
      }
      const people = item.adults + children;
      // A modification keeps the seats the customer already holds on this date, so only the extra ones must be free.
      // This is a friendly pre-check; the seat hold itself is what enforces stock.
      const alreadyHeld = Math.max(0, Number(item.options?.heldSeats ?? 0) || 0);
      if (dep.status !== 'OPEN' || dep.available + alreadyHeld < people) throw new AppError('INV_SOLD_OUT', 'Not enough seats on that date');
      const rate = await this.inventory.getRate(type, product.id, dep.date);
      if (rate) unit = withOffer(rate.costPaise);
      departureId = dep.id;
      meta.departureDate = dep.date.toISOString().slice(0, 10);
    } else if ((type === 'PACKAGE' || type === 'EXPERIENCE') && item.options?.preferredDate !== undefined) {
      // A package or experience without fixed dates is booked with its dates to be confirmed. The customer may say when
      // they would like to go; it is kept for the team and is not a confirmed travel date, so it never sets tripStartDate.
      const preferred = item.options.preferredDate;
      if (typeof preferred !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(preferred) || Number.isNaN(Date.parse(preferred))) {
        throw new AppError('VALIDATION_FAILED', 'Preferred travel date must be a date (YYYY-MM-DD)');
      }
      if (preferred < new Date().toISOString().slice(0, 10)) throw new AppError('VALIDATION_FAILED', 'Preferred travel date cannot be in the past');
      meta.preferredDate = preferred;
    }
    const cost = unit * item.adults + roundHalfUp((unit * children * this.cfg.CHILD_PRICE_BPS) / 10_000);
    if (type === 'PACKAGE') meta.destinationId = product.destinationId;
    ctx.travellers = (ctx.travellers ?? 0) + item.adults + children;

    return {
      productType: type,
      productId: product.id,
      title: product.title,
      costPaise: cost,
      currency: product.currency,
      destinationId: product.destinationId,
      isInternational: product.isInternational,
      departureId,
      meta,
    };
  }
}
