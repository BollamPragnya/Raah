import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { OffersService } from '../../offers';
import { AppliedOffer } from '../../offers';
import { hashItems } from '../domain/items-hash';
import {
  BreakdownStep,
  computePrice,
  PriceLineInput,
  PricingBreakdown,
} from '../domain/pricing-engine';
import { parseToken, signQuote, toToken, verifyQuoteSignature } from '../domain/quote-token';
import { CostResolverRegistry, QuoteItemRequest, ResolveContext, ResolvedCost } from './cost-resolver.registry';
import { PricingRulesService } from './pricing-rules.service';
import { TaxRatesService } from './tax-rates.service';

export interface QuoteRequest {
  items: QuoteItemRequest[];
  couponCode?: string;
  cardBin?: string;
}

export interface StoredQuote {
  id: string;
  userId: string | null;
  items: QuoteItemRequest[];
  resolved: ResolvedCost[];
  appliedOffers: AppliedOffer[];
  couponCode?: string;
  itemsHash: string;
  breakdown: PricingBreakdown;
  totalPaise: number;
  currency: string;
  expiresAt: Date;
  consumedByBookingId: string | null;
}

export interface CustomerQuote {
  quoteId: string;
  expiresAt: string;
  currency: string;
  totalPaise: number;
  lines: Array<{ lineId: string; title: string; productType: string; amountPaise: number }>;
  breakdown: Array<{ label: string; amountPaise: number }>;
  appliedOffers: AppliedOffer[];
  rejectedOffers: Array<{ code: string; reason: string }>;
}

@Injectable()
export class QuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: CostResolverRegistry,
    private readonly rules: PricingRulesService,
    private readonly taxRates: TaxRatesService,
    private readonly offers: OffersService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Resolves costs, applies offers, prices, signs and stores a quote valid for 15 minutes. */
  async create(req: QuoteRequest, userId?: string, opts: { agentId?: string } = {}): Promise<CustomerQuote> {
    if (req.items.length === 0 || req.items.length > 20) throw new AppError('VALIDATION_FAILED', 'A quote needs 1-20 items');
    const now = new Date();

    const { resolved, currency } = await this.resolveAll(req.items, userId);
    const subtotal = resolved.reduce((s, r) => s + r.costPaise, 0);

    // Offers are evaluated on the pre-tax order value (cost + service charge is not known per offer, cost is the base).
    const rules = await this.rules.load(now);
    const tcsPolicy = await this.taxRates.tcsPolicy(now);
    const withMarkup = computePrice({
      lines: toLines(resolved),
      discounts: [],
      markupRules: rules.markup,
      taxRules: rules.tax,
      asOf: now,
      currency,
      roundToRupee: false,
      agentId: opts.agentId,
    });
    const orderValue = withMarkup.costPaise + withMarkup.markupPaise;
    const evaluation = await this.offers.evaluate({
      userId,
      orderAmountPaise: orderValue,
      items: resolved.map((r, i) => ({
        productType: r.productType,
        productId: r.productId,
        amountPaise: withMarkup.lines[i]!.costPaise + withMarkup.lines[i]!.markupPaise,
        metadata: {
          ...r.meta,
          destination: r.destinationId,
          isInternational: r.isInternational,
          isDomestic: !r.isInternational,
          ...req.items[i]?.options,
        },
      })),
      couponCode: req.couponCode,
      cardBin: req.cardBin,
      now,
    });

    const breakdown = computePrice({
      lines: toLines(resolved),
      discounts: evaluation.applied.map((a) => ({ id: a.id, type: a.type, label: a.label, discountPaise: a.discountPaise })),
      markupRules: rules.markup,
      taxRules: rules.tax,
      asOf: now,
      currency,
      tcs: { thresholdPaise: tcsPolicy.thresholdPaise, consumedPaise: 0, highBps: tcsPolicy.highBps },
      agentId: opts.agentId,
    });

    const id = uuid7();
    const expiresAt = new Date(now.getTime() + this.cfg.QUOTE_TTL_SECONDS * 1000);
    const itemsHash = hashItems(req.items);
    const signature = signQuote(this.cfg.QUOTE_HMAC_SECRET, {
      quoteId: id,
      userId: userId ?? null,
      totalPaise: breakdown.totalPaise,
      currency,
      expiresAt: expiresAt.getTime(),
      itemsHash,
    });

    await this.prisma.priceQuote.create({
      data: {
        id,
        userId,
        request: {
          items: req.items,
          resolved,
          appliedOffers: evaluation.applied,
          couponCode: req.couponCode ?? null,
          itemsHash,
          subtotalPaise: subtotal,
        } as unknown as Prisma.InputJsonValue,
        breakdown: breakdown as unknown as Prisma.InputJsonValue,
        totalPaise: breakdown.totalPaise,
        currency,
        signature,
        expiresAt,
      },
    });

    return {
      quoteId: toToken(id, signature),
      expiresAt: expiresAt.toISOString(),
      currency,
      totalPaise: breakdown.totalPaise,
      lines: breakdown.lines.map((l, i) => ({
        lineId: l.lineId,
        title: l.title,
        productType: resolved[i]!.productType,
        amountPaise: l.taxablePaise + l.gstPaise,
      })),
      breakdown: toCustomerSteps(breakdown.steps),
      appliedOffers: evaluation.applied,
      rejectedOffers: evaluation.rejected,
    };
  }

  /** What would these items cost right now? Same engine as `create`, but nothing is stored or signed (used by the AI copilot). */
  async preview(items: QuoteItemRequest[]): Promise<{ totalPaise: number; currency: string; lines: Array<{ title: string; amountPaise: number }> }> {
    const now = new Date();
    const { resolved, currency } = await this.resolveAll(items);
    const rules = await this.rules.load(now);
    const b = computePrice({ lines: toLines(resolved), discounts: [], markupRules: rules.markup, taxRules: rules.tax, asOf: now, currency });
    return { totalPaise: b.totalPaise, currency, lines: b.lines.map((l) => ({ title: l.title, amountPaise: l.taxablePaise + l.gstPaise })) };
  }

  /**
   * Checks signature, expiry and ownership. Checkout calls this and trusts
   * ONLY the stored amount, never one sent by the client.
   */
  async verify(token: string, userId?: string): Promise<StoredQuote> {
    const parsed = parseToken(token);
    if (!parsed) throw new AppError('PRC_QUOTE_INVALID');
    const row = await this.prisma.priceQuote.findUnique({ where: { id: parsed.quoteId } });
    if (!row) throw new AppError('PRC_QUOTE_INVALID');

    const req = row.request as unknown as {
      items: QuoteItemRequest[];
      resolved: ResolvedCost[];
      appliedOffers: AppliedOffer[];
      couponCode: string | null;
      itemsHash: string;
    };
    const ok = verifyQuoteSignature(
      this.cfg.QUOTE_HMAC_SECRET,
      {
        quoteId: row.id,
        userId: row.userId,
        totalPaise: row.totalPaise,
        currency: row.currency,
        expiresAt: row.expiresAt.getTime(),
        itemsHash: req.itemsHash,
      },
      parsed.signature,
    );
    // The row can only match a valid signature if neither the token nor the stored amount was tampered with.
    if (!ok || row.signature !== parsed.signature) throw new AppError('PRC_QUOTE_INVALID');
    if (row.userId && userId && row.userId !== userId) throw new AppError('PRC_QUOTE_INVALID');
    if (row.expiresAt.getTime() <= Date.now()) throw new AppError('PRC_QUOTE_EXPIRED');

    return {
      id: row.id,
      userId: row.userId,
      items: req.items,
      resolved: req.resolved,
      appliedOffers: req.appliedOffers,
      couponCode: req.couponCode ?? undefined,
      itemsHash: req.itemsHash,
      breakdown: row.breakdown as unknown as PricingBreakdown,
      totalPaise: row.totalPaise,
      currency: row.currency,
      expiresAt: row.expiresAt,
      consumedByBookingId: row.consumedByBookingId,
    };
  }

  /** A quote buys exactly one booking. Re-consuming for the same booking is a no-op. */
  async consume(quoteId: string, bookingId: string, tx?: Tx): Promise<void> {
    const client = tx ?? this.prisma;
    const { count } = await client.priceQuote.updateMany({
      where: { id: quoteId, consumedByBookingId: null },
      data: { consumedByBookingId: bookingId },
    });
    if (count === 1) return;
    const row = await client.priceQuote.findUnique({ where: { id: quoteId }, select: { consumedByBookingId: true } });
    if (row?.consumedByBookingId !== bookingId) throw new AppError('PRC_QUOTE_INVALID', 'Quote has already been used');
  }

  /** Free the quote if the booking attempt failed before it was created. */
  async release(quoteId: string, bookingId: string): Promise<void> {
    await this.prisma.priceQuote.updateMany({
      where: { id: quoteId, consumedByBookingId: bookingId },
      data: { consumedByBookingId: null },
    });
  }

  /** Price ad-hoc lines (customiser, delta quotes) with the live rules; nothing is stored. */
  async priceLines(lines: PriceLineInput[], opts: { discounts?: AppliedOffer[]; asOf?: Date; currency?: string } = {}): Promise<PricingBreakdown> {
    const asOf = opts.asOf ?? new Date();
    const rules = await this.rules.load(asOf);
    const tcsPolicy = await this.taxRates.tcsPolicy(asOf);
    return computePrice({
      lines,
      discounts: (opts.discounts ?? []).map((a) => ({ id: a.id, type: a.type, label: a.label, discountPaise: a.discountPaise })),
      markupRules: rules.markup,
      taxRules: rules.tax,
      asOf,
      currency: opts.currency ?? 'INR',
      tcs: { thresholdPaise: tcsPolicy.thresholdPaise, consumedPaise: 0, highBps: tcsPolicy.highBps },
    });
  }

  private async resolveAll(items: QuoteItemRequest[], userId?: string): Promise<{ resolved: ResolvedCost[]; currency: string }> {
    const ctx: ResolveContext = { userId };
    const resolved = await Promise.all(items.map((item) => this.registry.resolverFor(item.productType).resolve(item, ctx)));
    const currencies = new Set(resolved.map((r) => r.currency));
    if (currencies.size > 1) throw new AppError('VALIDATION_FAILED', 'All items in a quote must share one currency');
    return { resolved, currency: resolved[0]!.currency };
  }
}

function toLines(resolved: ResolvedCost[]): PriceLineInput[] {
  return resolved.map((r, i) => ({
    lineId: String(i),
    productType: r.pricingType ?? r.productType,
    productId: r.productId,
    title: r.title,
    costPaise: r.costPaise,
    destinationId: r.destinationId,
    isInternational: r.isInternational,
    perNightPaise: r.perNightPaise,
  }));
}

/**
 * What the customer is shown: the trip price, then our service charge as its own named line, then discounts
 * and taxes. The service charge used to be folded into the trip price, which meant the total at checkout was
 * higher than the price on the product page with nothing to explain the difference. India's dark-pattern
 * rules call that drip pricing, so every compulsory charge is now named.
 */
export function toCustomerSteps(steps: BreakdownStep[]): Array<{ label: string; amountPaise: number }> {
  const out: Array<{ label: string; amountPaise: number }> = [];
  let cost = 0;
  let serviceCharge = 0;
  for (const s of steps) {
    if (s.step === 'COST') cost += s.amountPaise;
    else if (s.step === 'MARKUP') serviceCharge += s.amountPaise;
    else out.push({ label: s.label, amountPaise: s.amountPaise });
  }
  return [
    { label: 'Trip price', amountPaise: cost },
    // Only shown when there is one, so a product with no service charge has no empty line.
    ...(serviceCharge > 0 ? [{ label: 'Service charge', amountPaise: serviceCharge }] : []),
    ...out,
  ];
}
