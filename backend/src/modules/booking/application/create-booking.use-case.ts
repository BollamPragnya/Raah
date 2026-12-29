import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { generateBookingRef } from '../../../common/ids/booking-ref';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { SiteAttributionRegistry } from '../../../common/tenant/site-attribution';
import { countBusinessEvent } from '../../../common/observability/metrics';
import { FraudService } from '../../fraud';
import { IdentityDirectory, ProfileService } from '../../identity';
import { OffersService } from '../../offers';
import { hashItems, QuoteService, ResolvedCost, StoredQuote } from '../../pricing';
import { allocateTotals } from '../domain/cancellation-policy';
import { BookingRepository } from '../infrastructure/booking.repository';
import { BookingView, toBookingView } from './booking.view';
import { CartService } from './cart.service';
import { Acquired, SeatAcquirer } from './seat-acquirer.service';
import { resolveTravellerInputs, ResolvedTraveller, TravellerInput } from './traveller-resolver';

export type { ResolvedTraveller, TravellerInput };

export interface CreateBookingInput {
  quoteId: string;
  travellers: TravellerInput[];
  contact: { phone: string; email?: string };
  /** Seats already held for the customer (e.g. a waitlist offer), keyed by departure id. */
  existingHolds?: Record<string, string>;
  deviceFingerprint?: string;
  ip?: string;
  /** The website the storefront says the customer is on, with its shared secret. Unvouched claims are ignored. */
  site?: { host?: string; secret?: string };
}

const NIGHT = 86_400_000;

/**
 * POST /bookings: turn a cart + signed quote into a HELD booking.
 *
 * Order matters: seats first (row-locked), then supplier holds, then ONE
 * database transaction that creates the booking, consumes the quote, redeems
 * offers and publishes events. If anything after the first hold fails, every
 * earlier side effect is compensated.
 */
@Injectable()
export class CreateBookingUseCase {
  private readonly logger = new Logger(CreateBookingUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly carts: CartService,
    private readonly quotes: QuoteService,
    private readonly seats: SeatAcquirer,
    private readonly offers: OffersService,
    private readonly fraud: FraudService,
    private readonly profile: ProfileService,
    private readonly directory: IdentityDirectory,
    private readonly outbox: OutboxService,
    private readonly attribution: SiteAttributionRegistry,
  ) {}

  async execute(userId: string, input: CreateBookingInput): Promise<BookingView> {
    const quote = await this.quotes.verify(input.quoteId, userId);
    if (quote.resolved.some((item) => !['PACKAGE', 'EXPERIENCE', 'EVENT', 'CUSTOM_PACKAGE'].includes(item.productType))) {
      throw new AppError('PRC_QUOTE_INVALID', 'This quote includes a product that is no longer sold');
    }
    if (quote.consumedByBookingId) throw new AppError('PRC_QUOTE_INVALID', 'Quote has already been used');

    const cart = await this.carts.getOrCreate(userId);
    if (cart.items.length === 0) throw new AppError('BKG_CART_EMPTY');
    if (hashItems(await this.carts.hashableItems(cart.id)) !== quote.itemsHash) throw new AppError('BKG_QUOTE_MISMATCH');

    const travellers = await this.resolveTravellers(userId, input.travellers, quote);
    // Whose website is this? Decided by the API from the vouched host, before any seat is taken, so a closed site refuses early.
    const attributor = this.attribution.get();
    const owner = attributor ? await attributor.resolve(input.site?.host, input.site?.secret) : null;
    const plan = owner && attributor ? await attributor.prepare(owner, { productTypes: quote.resolved.map((r) => r.productType), totalPaise: quote.totalPaise, tcsPaise: quote.breakdown.tcsPaise }) : null;
    const bookingId = uuid7();
    const ref = generateBookingRef();
    let acquired: Acquired = { holds: [], byItem: new Map() };

    try {
      acquired = await this.seats.acquire(userId, quote, input.existingHolds ?? {});

      const itemIds = quote.resolved.map(() => uuid7());

      const risk = await this.fraud.score({
        bookingId,
        userId,
        amountPaise: quote.totalPaise,
        phone: input.contact.phone,
        email: input.contact.email,
        ip: input.ip,
        deviceFingerprint: input.deviceFingerprint,
        travellerNames: travellers.map((t) => `${t.firstName} ${t.lastName}`),
      });
      if (risk.decision === 'BLOCK') throw new AppError('FORBIDDEN', 'We could not process this booking. Please contact support.');

      const booking = await this.prisma.inTransaction(async (tx) => {
        await this.quotes.consume(quote.id, bookingId, tx);
        const weights = quote.breakdown.lines.map((l) => l.taxablePaise + l.gstPaise);
        const itemTotals = allocateTotals(quote.totalPaise, weights);
        const holdExpiresAt = acquired.holds.length ? new Date(Math.min(...acquired.holds.map((h) => h.expiresAt.getTime()))) : new Date(Date.now() + 15 * 60_000);

        await tx.booking.create({
          data: {
            id: bookingId,
            ref,
            userId,
            status: 'DRAFT',
            quoteId: quote.id,
            totalPaise: quote.totalPaise,
            currency: quote.currency,
            holdExpiresAt,
            tripStartDate: earliestTripDate(quote.resolved),
            tripEndDate: latestTripDate(quote.resolved),
            fraudDecision: risk.decision,
            contactPhone: input.contact.phone,
            contactEmail: input.contact.email,
          },
        });
        // A website booking is attributed in the booking's own transaction: the owner, the customer record and the commission commit together.
        if (plan && attributor) {
          const lead = travellers[0];
          await attributor.record(tx, plan, { id: bookingId, userId }, { name: lead ? `${lead.firstName} ${lead.lastName}` : undefined, phone: input.contact.phone, email: input.contact.email });
        }
        await tx.bookingItem.createMany({
          data: quote.resolved.map((r, i) => ({
            id: itemIds[i]!,
            bookingId,
            productType: r.productType,
            productId: r.productId,
            departureId: r.departureId,
            holdId: acquired.byItem.get(i)?.[0],
            title: r.title,
            qty: (quote.items[i]!.adults ?? 1) + (quote.items[i]!.children ?? 0),
            unitPricePaise: Math.round(itemTotals[i]! / Math.max(1, (quote.items[i]!.adults ?? 1) + (quote.items[i]!.children ?? 0))),
            totalPaise: itemTotals[i]!,
            meta: { ...(r.meta ?? {}), holdIds: acquired.byItem.get(i) ?? [], resolvedCostPaise: r.costPaise } as Prisma.InputJsonValue,
          })),
        });
        await tx.bookingTraveller.createMany({
          data: travellers.map((t) => ({
            id: uuid7(),
            bookingId,
            travellerId: t.travellerId,
            firstName: t.firstName,
            lastName: t.lastName,
            dob: new Date(t.dob),
            gender: t.gender,
            passportNumberEnc: t.passportNumberEnc,
            passportExpiry: t.passportExpiry ? new Date(t.passportExpiry) : undefined,
          })),
        });
        await this.repo.appendEvent(tx, bookingId, 'created', { toStatus: 'DRAFT', actorId: userId, data: { quoteId: quote.id, fraud: risk.decision } });
        const draft = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
        // "quote locked": seats and price are secured -> HELD
        await this.repo.transition(tx, draft, 'HELD', 'QUOTE_LOCKED', { actorId: userId, data: { holdExpiresAt: holdExpiresAt.toISOString() } });

        if (quote.appliedOffers.length) await this.offers.redeem(quote.appliedOffers, userId, bookingId, tx);
        await this.carts.markConverted(cart.id, tx);
        await this.outbox.publish(tx, {
          name: 'booking.created',
          payload: { bookingId, ref, userId },
          aggregateType: 'booking',
          aggregateId: bookingId,
        });
        return this.repo.mustFindById(bookingId, tx);
      });

      countBusinessEvent('booking_created');
      return toBookingView(booking);
    } catch (err) {
      await this.compensate(bookingId, quote.id, acquired);
      throw err;
    }
  }

  // -- suppliers ------------------------------------------------------------

  private async resolveTravellers(userId: string, inputs: TravellerInput[], quote: StoredQuote): Promise<ResolvedTraveller[]> {
    const needed = Math.max(...quote.items.map((i) => i.adults + (i.children ?? 0)));
    if (inputs.length !== needed) throw new AppError('VALIDATION_FAILED', `Details for ${needed} traveller(s) are required, got ${inputs.length}`);
    return resolveTravellerInputs(this.profile, userId, inputs);
  }

  // -- compensation ---------------------------------------------------------

  /** Undo whatever was done before the failure: seats, supplier holds, quote. All best-effort and idempotent. */
  private async compensate(bookingId: string, quoteId: string, acquired: Acquired): Promise<void> {
    await this.seats.release(acquired);
    await this.quotes.release(quoteId, bookingId).catch(() => undefined);
  }
}

export function earliestTripDate(resolved: ResolvedCost[]): Date | undefined {
  const dates = resolved.map(tripDate).filter((d): d is Date => !!d);
  return dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : undefined;
}

export function latestTripDate(resolved: ResolvedCost[]): Date | undefined {
  const dates = resolved
    .map((r) => {
      const start = tripDate(r);
      if (!start) return undefined;
      const nights = Number(r.meta?.nights ?? 0);
      return new Date(start.getTime() + nights * NIGHT);
    })
    .filter((d): d is Date => !!d);
  return dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : undefined;
}

function tripDate(r: ResolvedCost): Date | undefined {
  const raw = r.meta?.departureDate ?? r.meta?.checkIn ?? (typeof r.meta?.departAt === 'string' ? r.meta.departAt.slice(0, 10) : undefined);
  return typeof raw === 'string' ? new Date(raw) : undefined;
}
