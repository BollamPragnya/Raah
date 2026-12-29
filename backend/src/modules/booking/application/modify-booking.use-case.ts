import { Injectable, Logger } from '@nestjs/common';
import { Booking, BookingItem, BookingTraveller, Prisma } from '@prisma/client';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { ProfileService } from '../../identity';
import { InventoryService } from '../../inventory';
import { QuoteItemRequest, QuoteService, StoredQuote } from '../../pricing';
import { CANCELLABLE_PAID } from '../domain/booking-state-machine';
import { allocateTotals, computeRefund, daysBefore } from '../domain/cancellation-policy';
import { dateChangeFee, ModificationKind, Settlement, settleModification } from '../domain/modification-policy';
import { BookingRepository } from '../infrastructure/booking.repository';
import { BookingView, toBookingView } from './booking.view';
import { holdIdsOf } from './confirm-booking.use-case';
import { earliestTripDate, latestTripDate } from './create-booking.use-case';
import { SeatAcquirer } from './seat-acquirer.service';
import { resolveTravellerInputs, ResolvedTraveller, TravellerInput } from './traveller-resolver';

const CATALOGUE_TYPES = new Set(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'ROOM_TYPE']);
const PER_PERSON = new Set(['PACKAGE', 'EXPERIENCE', 'CRUISE']);
const DAY = 86_400_000;

export interface ModificationOutcome {
  modificationId: string;
  /** Net amount settled by this change (price difference + fee). Kept for older clients. */
  deltaPaise: number;
  /** PAY = collect via a MODIFICATION payment at payUrl; REFUND/NONE = already applied. */
  action: 'PAY' | 'REFUND' | 'NONE';
  diffPaise?: number;
  feePaise?: number;
  refundPaise?: number;
  payUrl?: string;
  booking?: BookingView;
}

/** What the customer may change and what it would cost today (K3). */
export interface ModifyOptions {
  canChangeDate: boolean;
  dateChangeBlockedReason?: string;
  canAddTravellers: boolean;
  blockedReason?: string;
  tripStartDate: string | null;
  daysToDeparture: number | null;
  currentDepartureId: string | null;
  travellers: { adults: number; children: number };
  /** Fee for moving the date today, in paise. */
  feePaise: number;
  feeBps: number;
  alternatives: Array<{ departureId: string; date: string; endDate: string | null; available: number }>;
}

export interface ModifyInput {
  /** Legacy path: a fresh signed quote for the whole desired itinerary. */
  quoteId?: string;
  reason?: string;
  /** New path: describe the change and let the server price it. */
  departureId?: string;
  travellers?: { adults: number; children?: number };
  /** Details for travellers being added. */
  newTravellers?: TravellerInput[];
  /** Hash from POST modify/quote: the price the customer saw. A different price is re-quoted (409). */
  quoteHash?: string;
}

export interface ModifyQuote extends Settlement {
  quoteHash: string;
  kind: ModificationKind;
  currentTotalPaise: number;
  newTotalPaise: number;
  expiresAt: string;
  addedTravellers: number;
  departureId: string | null;
  /** True when the refund was capped because less than the booking total has been paid so far. */
  refundCappedAtPaid: boolean;
}

interface Prepared {
  booking: BookingWithItems;
  quote: StoredQuote;
  summary: ModifyQuote;
  kind: ModificationKind;
  newTravellers: ResolvedTraveller[];
  departureId: string | null;
}

type BookingWithItems = Booking & { items: BookingItem[]; travellers: BookingTraveller[] };

/**
 * Modifications are priced as a DELTA: the desired itinerary gets a fresh quote,
 * we compare it with what the customer holds today, add a change fee when the
 * date moves close to departure, then settle the difference with an extra
 * payment or a refund.
 *
 * Scope: catalogue products (packages, experiences, stays). Flights and hotel
 * supplier bookings must be cancelled and re-booked.
 */
@Injectable()
export class ModifyBookingUseCase {
  private readonly logger = new Logger(ModifyBookingUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly quotes: QuoteService,
    private readonly seats: SeatAcquirer,
    private readonly inventory: InventoryService,
    private readonly policy: PolicyService,
    private readonly outbox: OutboxService,
    private readonly profile: ProfileService,
  ) {}

  // -- K3: what can be changed ------------------------------------------------------

  async options(actor: AuthUser, ref: string, now = new Date()): Promise<ModifyOptions> {
    const booking = await this.load(actor, ref);
    const base = await this.baseItems(booking).catch(() => undefined);
    const party = base ? partyOf(base) : { adults: 0, children: 0 };
    const days = booking.tripStartDate ? daysBefore(booking.tripStartDate, now) : null;
    const fee = days === null ? { allowed: false, feePaise: 0, feeBps: 0 } : dateChangeFee(days, booking.totalPaise);
    const blockedReason = this.whyNotModifiable(booking);
    const dated = base?.filter((i) => i.departureId && PER_PERSON.has(i.productType)) ?? [];

    let dateBlocked = blockedReason;
    if (!dateBlocked && dated.length !== 1) dateBlocked = 'This booking cannot be moved to another date online';
    if (!dateBlocked && !fee.allowed) dateBlocked = 'The date can no longer be changed this close to departure';

    let alternatives: ModifyOptions['alternatives'] = [];
    let currentDepartureId: string | null = null;
    if (!dateBlocked && dated[0]) {
      const item = dated[0];
      currentDepartureId = item.departureId!;
      const people = party.adults + party.children;
      const from = new Date(now.toISOString().slice(0, 10));
      const found = await this.inventory.listDepartures(item.productType, item.productId, from, new Date(from.getTime() + 400 * DAY));
      alternatives = found
        .filter((d) => d.id !== currentDepartureId && d.status === 'OPEN' && d.available >= people)
        .map((d) => ({ departureId: d.id, date: d.date.toISOString().slice(0, 10), endDate: d.endDate?.toISOString().slice(0, 10) ?? null, available: d.available }));
    }

    return {
      canChangeDate: !dateBlocked && alternatives.length > 0,
      dateChangeBlockedReason: dateBlocked ?? (alternatives.length === 0 ? 'No other departure has enough seats for your party' : undefined),
      canAddTravellers: !blockedReason && dated.length > 0,
      blockedReason,
      tripStartDate: booking.tripStartDate?.toISOString().slice(0, 10) ?? null,
      daysToDeparture: days,
      currentDepartureId,
      travellers: party,
      feePaise: fee.feePaise,
      feeBps: fee.feeBps,
      alternatives,
    };
  }

  // -- price a change without committing to it ------------------------------------------

  async quote(actor: AuthUser, ref: string, input: Pick<ModifyInput, 'departureId' | 'travellers'>): Promise<ModifyQuote> {
    const booking = await this.load(actor, ref);
    this.assertModifiable(booking);
    return (await this.prepare(booking, input)).summary;
  }

  // -- ask for the change ------------------------------------------------------------------

  async request(actor: AuthUser, ref: string, input: ModifyInput): Promise<ModificationOutcome> {
    const booking = await this.load(actor, ref);
    this.assertModifiable(booking, input.quoteId !== undefined);
    const open = await this.prisma.modification.findFirst({ where: { bookingId: booking.id, status: 'AWAITING_PAYMENT' } });
    if (open) throw new AppError('CONFLICT', 'Finish or cancel the pending change first');

    if (input.quoteId) return this.requestWithQuote(actor, booking, input as ModifyInput & { quoteId: string });

    if (!input.quoteHash) throw new AppError('VALIDATION_FAILED', 'quoteHash is required: price the change with modify/quote first');
    const prepared = await this.prepare(booking, input, { requireTravellerDetails: true });
    if (prepared.summary.quoteHash !== input.quoteHash) {
      // The price (or the booking) moved since the customer looked: nothing is applied, they re-confirm the new price.
      throw new AppError('PRC_QUOTE_STALE', 'The price changed since you last looked. Review the new price and confirm again.', { quote: prepared.summary });
    }

    const { summary } = prepared;
    const modification = await this.prisma.modification.create({
      data: {
        id: uuid7(),
        bookingId: booking.id,
        kind: prepared.kind,
        changes: {
          quoteId: prepared.quote.id,
          reason: input.reason ?? null,
          departureId: prepared.departureId,
          fromDepartureId: currentDeparture(booking),
          adults: prepared.quote.items[0]?.adults,
          children: prepared.quote.items[0]?.children ?? 0,
          newTravellers: prepared.newTravellers,
          refundPaise: summary.refundPaise,
          diffPaise: summary.diffPaise,
        } as unknown as Prisma.InputJsonValue,
        deltaPaise: summary.netPaise,
        feePaise: summary.feePaise,
        quoteHash: summary.quoteHash,
        quoteId: prepared.quote.id,
        status: summary.action === 'PAY' ? 'AWAITING_PAYMENT' : 'QUOTED',
        requestedBy: actor.sub,
      },
    });
    await this.prisma.inTransaction((tx) =>
      this.repo.appendEvent(tx, booking.id, 'modification_requested', {
        actorId: actor.sub,
        data: { modificationId: modification.id, kind: prepared.kind, diffPaise: summary.diffPaise, feePaise: summary.feePaise, netPaise: summary.netPaise, action: summary.action },
      }),
    );

    const base = { modificationId: modification.id, deltaPaise: summary.netPaise, diffPaise: summary.diffPaise, feePaise: summary.feePaise, refundPaise: summary.refundPaise };
    if (summary.action === 'PAY') return { ...base, action: 'PAY', payUrl: `/bookings/${booking.ref}` };
    const applied = await this.apply(modification.id, 0);
    return { ...base, action: summary.action, booking: applied };
  }

  /** The caller supplies a signed quote for the whole new itinerary (older clients and staff tools). */
  private async requestWithQuote(actor: AuthUser, booking: BookingWithItems, input: ModifyInput & { quoteId: string }): Promise<ModificationOutcome> {
    const quote = await this.quotes.verify(input.quoteId, booking.userId);
    if (quote.consumedByBookingId) throw new AppError('PRC_QUOTE_INVALID', 'Quote has already been used');
    if (quote.resolved.some((r) => !CATALOGUE_TYPES.has(r.productType))) {
      throw new AppError('VALIDATION_FAILED', 'Modifications can only contain packages, experiences and stays');
    }

    const deltaPaise = quote.totalPaise - booking.totalPaise;
    const modification = await this.prisma.modification.create({
      data: {
        id: uuid7(),
        bookingId: booking.id,
        kind: 'CHANGE_ITEMS',
        changes: { quoteId: quote.id, reason: input.reason ?? null } as Prisma.InputJsonValue,
        deltaPaise,
        quoteId: quote.id,
        status: deltaPaise > 0 ? 'AWAITING_PAYMENT' : 'QUOTED',
        requestedBy: actor.sub,
      },
    });
    await this.prisma.inTransaction((tx) =>
      this.repo.appendEvent(tx, booking.id, 'modification_requested', { actorId: actor.sub, data: { modificationId: modification.id, kind: 'CHANGE_ITEMS', diffPaise: deltaPaise, feePaise: 0, netPaise: deltaPaise, action: deltaPaise > 0 ? 'PAY' : deltaPaise < 0 ? 'REFUND' : 'NONE' } }),
    );

    if (deltaPaise > 0) return { modificationId: modification.id, deltaPaise, action: 'PAY', payUrl: `/bookings/${booking.ref}` };
    const applied = await this.apply(modification.id, 0);
    return { modificationId: modification.id, deltaPaise, action: deltaPaise < 0 ? 'REFUND' : 'NONE', booking: applied };
  }

  /** The extra payment arrived: apply the change. Idempotent per modification. */
  async onPaymentCaptured(bookingId: string, amountPaise: number, paymentOrderId: string): Promise<void> {
    const mod = await this.prisma.modification.findFirst({ where: { bookingId, status: 'AWAITING_PAYMENT' }, orderBy: { createdAt: 'desc' } });
    if (!mod) {
      const applied = await this.prisma.modification.findMany({ where: { bookingId, status: 'APPLIED' }, select: { changes: true } });
      if (applied.some((m) => (m.changes as { paymentOrderId?: string } | null)?.paymentOrderId === paymentOrderId)) return; // duplicate delivery
      // Nothing to apply it to (discarded meanwhile): the money must not sit idle.
      await this.prisma.inTransaction((tx) =>
        this.outbox.publish(tx, {
          name: 'refund.requested',
          payload: { requestRef: `${bookingId}:orphan-mod:${paymentOrderId}`, bookingId, amountPaise, reason: 'Modification payment with no pending change' },
          aggregateType: 'booking',
          aggregateId: bookingId,
        }),
      );
      return;
    }
    await this.apply(mod.id, amountPaise, paymentOrderId);
  }

  /** The customer abandons a change that needs payment. */
  async discard(actor: AuthUser, ref: string, modificationId: string): Promise<void> {
    const booking = await this.repo.findByRef(ref);
    if (!booking) throw new AppError('BKG_NOT_FOUND');
    this.policy.assert(actor, 'booking:modify', { ownerId: booking.userId });
    const { count } = await this.prisma.modification.updateMany({ where: { id: modificationId, bookingId: booking.id, status: 'AWAITING_PAYMENT' }, data: { status: 'REJECTED' } });
    if (count === 1) await this.prisma.inTransaction((tx) => this.repo.appendEvent(tx, booking.id, 'modification_discarded', { actorId: actor.sub, data: { modificationId } }));
  }

  // -- preparing a priced change ---------------------------------------------------------------

  private async prepare(booking: BookingWithItems, input: Pick<ModifyInput, 'departureId' | 'travellers' | 'newTravellers'>, opts: { requireTravellerDetails?: boolean } = {}, now = new Date()): Promise<Prepared> {
    if (booking.travellers.some((t) => t.status === 'CANCELLED')) {
      throw new AppError('VALIDATION_FAILED', 'This booking has cancelled travellers; contact support to change it');
    }
    const base = await this.baseItems(booking);
    const dated = base.filter((i) => i.departureId && PER_PERSON.has(i.productType));
    const party = partyOf(base);
    const people = party.adults + party.children;
    const activeTravellers = booking.travellers.filter((t) => t.status === 'ACTIVE').length;

    const wantsDate = !!input.departureId && input.departureId !== dated[0]?.departureId;
    const newAdults = input.travellers?.adults ?? party.adults;
    const newChildren = input.travellers?.children ?? party.children;
    const newPeople = newAdults + newChildren;
    if (newAdults < 1) throw new AppError('VALIDATION_FAILED', 'At least one adult must travel');
    if (newPeople < activeTravellers) throw new AppError('VALIDATION_FAILED', 'To remove a traveller, cancel them from the booking instead');
    const addedTravellers = newPeople - activeTravellers;
    if (!wantsDate && addedTravellers === 0 && newAdults === party.adults) throw new AppError('VALIDATION_FAILED', 'Nothing to change');
    if (dated.length !== 1 && (wantsDate || addedTravellers > 0)) throw new AppError('VALIDATION_FAILED', 'This booking cannot be changed online; contact support');

    let fee = { feePaise: 0 };
    let kind: ModificationKind = addedTravellers > 0 || newAdults !== party.adults ? 'ADD_TRAVELLER' : 'CHANGE_DATE';
    if (wantsDate) {
      kind = 'CHANGE_DATE';
      const days = booking.tripStartDate ? daysBefore(booking.tripStartDate, now) : 0;
      const f = dateChangeFee(days, booking.totalPaise);
      if (!f.allowed) throw new AppError('VALIDATION_FAILED', 'The date can no longer be changed this close to departure');
      fee = f;
      const dep = await this.inventory.getDeparture(input.departureId!);
      const item = dated[0]!;
      if (!dep || dep.itemType !== item.productType || dep.itemId !== item.productId) throw new AppError('VALIDATION_FAILED', 'That departure belongs to a different trip');
      if (dep.status !== 'OPEN' || dep.date < new Date(now.toISOString().slice(0, 10))) throw new AppError('INV_SOLD_OUT', 'That departure is closed for booking');
      if (dep.available < newPeople) throw new AppError('INV_SOLD_OUT', 'That departure does not have enough seats for your party');
    } else if (addedTravellers > 0) {
      const dep = await this.inventory.getDeparture(dated[0]!.departureId!);
      if (!dep || dep.available < addedTravellers) throw new AppError('INV_SOLD_OUT', 'Not enough seats are left on this departure to add more travellers');
    }

    const newItems: QuoteItemRequest[] = base.map((it) => ({
      ...it,
      departureId: wantsDate && it === dated[0] ? input.departureId : it.departureId,
      adults: PER_PERSON.has(it.productType) ? newAdults : it.adults,
      children: PER_PERSON.has(it.productType) ? newChildren || undefined : it.children,
      // Staying on the same date: the seats already held count towards the availability check.
      options: withHeldSeats(it.options, PER_PERSON.has(it.productType) && !(wantsDate && it === dated[0]) ? people : 0),
    }));
    const orig = await this.prisma.priceQuote.findUnique({ where: { id: booking.quoteId! }, select: { request: true } });
    const couponCode = (orig?.request as { couponCode?: string | null } | null)?.couponCode ?? undefined;
    const created = await this.quotes.create({ items: newItems, couponCode }, booking.userId);
    const quote = await this.quotes.verify(created.quoteId, booking.userId);
    if (quote.resolved.some((r) => !CATALOGUE_TYPES.has(r.productType))) throw new AppError('VALIDATION_FAILED', 'Modifications can only contain packages, experiences and stays');

    let newTravellers: ResolvedTraveller[] = [];
    if (addedTravellers > 0 && opts.requireTravellerDetails && !input.newTravellers) throw new AppError('VALIDATION_FAILED', `Details for ${addedTravellers} added traveller(s) are required`);
    if (addedTravellers > 0 && input.newTravellers) {
      if (input.newTravellers.length !== addedTravellers) throw new AppError('VALIDATION_FAILED', `Details for ${addedTravellers} added traveller(s) are required, got ${input.newTravellers.length}`);
      newTravellers = await resolveTravellerInputs(this.profile, booking.userId, input.newTravellers);
    }

    const settlement = settleModification(booking.totalPaise, quote.totalPaise, fee.feePaise);
    // Money not yet paid cannot be refunded: with only a token paid, a cheaper trip just lowers the balance due.
    const refundable = Math.max(0, booking.paidPaise - booking.refundedPaise - quote.totalPaise);
    const refundPaise = Math.min(settlement.refundPaise, refundable);
    const refundCappedAtPaid = refundPaise < settlement.refundPaise;
    const action = settlement.action === 'REFUND' && refundPaise === 0 ? 'NONE' : settlement.action;
    const departureId = wantsDate ? input.departureId! : null;
    const quoteHash = sha256(JSON.stringify([booking.id, booking.version, kind, departureId, newAdults, newChildren, quote.totalPaise, settlement.feePaise, settlement.netPaise]));

    return {
      booking,
      quote,
      kind,
      newTravellers,
      departureId,
      summary: { ...settlement, action, refundPaise, quoteHash, kind, currentTotalPaise: booking.totalPaise, newTotalPaise: quote.totalPaise, expiresAt: quote.expiresAt.toISOString(), addedTravellers, departureId, refundCappedAtPaid },
    };
  }

  /** The itinerary the customer holds today, as quote items (from the quote that created or last modified it). */
  private async baseItems(booking: BookingWithItems): Promise<QuoteItemRequest[]> {
    if (!booking.quoteId) throw new AppError('VALIDATION_FAILED', 'This booking cannot be changed online; contact support');
    const row = await this.prisma.priceQuote.findUnique({ where: { id: booking.quoteId }, select: { request: true } });
    const items = (row?.request as { items?: QuoteItemRequest[] } | null)?.items;
    if (!items?.length) throw new AppError('VALIDATION_FAILED', 'This booking cannot be changed online; contact support');
    return items;
  }

  private async load(actor: AuthUser, ref: string): Promise<BookingWithItems> {
    const booking = await this.repo.findByRef(ref);
    if (!booking) throw new AppError('BKG_NOT_FOUND');
    this.policy.assert(actor, 'booking:modify', { ownerId: booking.userId });
    return booking;
  }

  private whyNotModifiable(booking: BookingWithItems): string | undefined {
    if (booking.category === 'club') return 'A membership has no dates or travellers to change';
    if (!CANCELLABLE_PAID.includes(booking.status as never)) return 'Only confirmed bookings can be changed';
    if (booking.items.some((i) => i.status !== 'CANCELLED' && !CATALOGUE_TYPES.has(i.productType))) return 'Bookings with flights or hotels cannot be changed online; cancel and rebook';
    if (booking.travellers.some((t) => t.status === 'CANCELLED')) return 'This booking has cancelled travellers; contact support to change it';
    return undefined;
  }

  private assertModifiable(booking: BookingWithItems, legacy = false): void {
    if (booking.category === 'club') throw new AppError('VALIDATION_FAILED', 'A membership has no dates or travellers to change');
    if (!CANCELLABLE_PAID.includes(booking.status as never)) throw new AppError('BKG_INVALID_TRANSITION', 'Only confirmed bookings can be modified');
    if (booking.items.some((i) => !CATALOGUE_TYPES.has(i.productType))) throw new AppError('VALIDATION_FAILED', 'Bookings with flights or hotels cannot be modified; cancel and rebook');
    // The legacy path prices a whole new itinerary itself, so a cancelled traveller does not confuse it.
    if (!legacy && booking.travellers.some((t) => t.status === 'CANCELLED')) throw new AppError('VALIDATION_FAILED', 'This booking has cancelled travellers; contact support to change it');
  }

  // -- applying --------------------------------------------------------------------------

  private async apply(modificationId: string, paidNowPaise: number, paymentOrderId?: string): Promise<BookingView> {
    const mod = await this.prisma.modification.findUniqueOrThrow({ where: { id: modificationId } });
    if (mod.status === 'APPLIED') return toBookingView(await this.repo.mustFindById(mod.bookingId));

    const stored = await this.prisma.priceQuote.findUniqueOrThrow({ where: { id: mod.quoteId! } });
    // The quote may have expired while the customer paid: it was honoured at request time.
    const quote = await this.rehydrate(stored.id);
    const booking = await this.repo.mustFindById(mod.bookingId);
    const changes = (mod.changes ?? {}) as { newTravellers?: ResolvedTraveller[]; refundPaise?: number; departureId?: string | null; fromDepartureId?: string | null };

    // A seat already held on the same departure is kept; only the extra seats are bought. Everything else is bought first and the old seats go back afterwards.
    const live = booking.items.filter((i) => i.status !== 'CANCELLED');
    const carried = new Map<number, BookingItem>();
    const override: Record<number, number> = {};
    quote.resolved.forEach((r, i) => {
      const old = live.find((o) => PER_PERSON.has(o.productType) && o.productType === r.productType && o.productId === r.productId && o.departureId && o.departureId === r.departureId);
      const people = quote.items[i]!.adults + (quote.items[i]!.children ?? 0);
      if (old && old.qty <= people) {
        carried.set(i, old);
        override[i] = people - old.qty;
      }
    });
    const acquired = await this.seats.acquire(booking.userId, quote, {}, override);
    const keptHoldIds = new Set([...carried.values()].flatMap((o) => holdIdsOf(o.meta)));

    try {
      await this.prisma.inTransaction(async (tx) => {
        const locked = await this.repo.lock(tx, booking.id);
        const fresh = await tx.modification.findUniqueOrThrow({ where: { id: modificationId } });
        if (fresh.status === 'APPLIED') return;
        if (!CANCELLABLE_PAID.includes(locked.status as never)) throw new AppError('BKG_INVALID_TRANSITION');

        for (const hold of acquired.holds) await this.inventory.commit(hold.id, booking.id, tx);
        const oldItems = await tx.bookingItem.findMany({ where: { bookingId: booking.id, status: { not: 'CANCELLED' } } });
        for (const item of oldItems) for (const holdId of holdIdsOf(item.meta)) if (!keptHoldIds.has(holdId)) await this.inventory.returnSeats(holdId, undefined, tx);
        await tx.bookingItem.updateMany({ where: { id: { in: oldItems.map((i) => i.id) } }, data: { status: 'CANCELLED' } });

        const weights = quote.breakdown.lines.map((l) => l.taxablePaise + l.gstPaise);
        const totals = allocateTotals(quote.totalPaise, weights);
        await tx.bookingItem.createMany({
          data: quote.resolved.map((r, i) => {
            const people = quote.items[i]!.adults + (quote.items[i]!.children ?? 0);
            const holdIds = [...(carried.has(i) ? holdIdsOf(carried.get(i)!.meta) : []), ...(acquired.byItem.get(i) ?? [])];
            return {
              id: uuid7(),
              bookingId: booking.id,
              productType: r.productType,
              productId: r.productId,
              departureId: r.departureId,
              holdId: holdIds[0],
              title: r.title,
              qty: people,
              unitPricePaise: Math.round(totals[i]! / Math.max(1, people)),
              totalPaise: totals[i]!,
              status: booking.status === 'FULFILLED' ? 'FULFILLED' : 'CONFIRMED',
              meta: { ...(r.meta ?? {}), holdIds, resolvedCostPaise: r.costPaise } as Prisma.InputJsonValue,
            };
          }),
        });

        const added = changes.newTravellers ?? [];
        if (added.length) {
          await tx.bookingTraveller.createMany({
            data: added.map((t) => ({
              id: uuid7(),
              bookingId: booking.id,
              travellerId: t.travellerId,
              firstName: t.firstName,
              lastName: t.lastName,
              dob: new Date(t.dob),
              gender: t.gender,
              passportNumberEnc: t.passportNumberEnc,
              passportExpiry: t.passportExpiry ? new Date(t.passportExpiry) : undefined,
            })),
          });
        }

        await this.quotes.consume(quote.id, booking.id, tx);
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            totalPaise: quote.totalPaise,
            quoteId: quote.id,
            tripStartDate: earliestTripDate(quote.resolved) ?? booking.tripStartDate,
            tripEndDate: latestTripDate(quote.resolved) ?? booking.tripEndDate,
            paidPaise: { increment: paidNowPaise },
            version: { increment: 1 },
          },
        });
        await tx.modification.update({
          where: { id: modificationId },
          data: {
            status: 'APPLIED',
            appliedAt: new Date(),
            changes: { ...((mod.changes as Record<string, unknown>) ?? {}), paymentOrderId: paymentOrderId ?? null } as Prisma.InputJsonValue,
          },
        });

        // New-flow changes carry the exact refund (net of fee); older ones fall back to the cancellation tiers.
        let refundPaise = 0;
        if (mod.deltaPaise < 0) {
          if (typeof changes.refundPaise === 'number') refundPaise = changes.refundPaise;
          else {
            const days = booking.tripStartDate ? daysBefore(booking.tripStartDate, new Date()) : 0;
            refundPaise = computeRefund(-mod.deltaPaise, days).refundPaise;
          }
        }
        await this.repo.appendEvent(tx, booking.id, 'modified', {
          data: {
            modificationId,
            kind: mod.kind,
            deltaPaise: mod.deltaPaise,
            feePaise: mod.feePaise,
            refundPaise,
            newTotalPaise: quote.totalPaise,
            addedTravellers: added.length,
            fromDepartureId: changes.fromDepartureId ?? null,
            toDepartureId: changes.departureId ?? null,
          },
        });
        await this.outbox.publish(tx, {
          name: 'booking.modified',
          payload: { bookingId: booking.id, ref: booking.ref, deltaPaise: mod.deltaPaise, kind: mod.kind, feePaise: mod.feePaise, refundPaise },
          aggregateType: 'booking',
          aggregateId: booking.id,
        });
        if (refundPaise > 0) {
          await this.outbox.publish(tx, {
            name: 'refund.requested',
            payload: { requestRef: `${booking.id}:modify:${modificationId}`, bookingId: booking.id, amountPaise: refundPaise, reason: 'Booking changed to a lower-priced itinerary' },
            aggregateType: 'booking',
            aggregateId: booking.id,
          });
        }
      });
    } catch (err) {
      await this.seats.release(acquired);
      await this.quotes.release(quote.id, booking.id).catch(() => undefined);
      throw err;
    }
    return toBookingView(await this.repo.mustFindById(booking.id));
  }

  /** Reads a stored quote without the expiry/ownership checks (used after payment). */
  private async rehydrate(quoteId: string): Promise<StoredQuote> {
    const row = await this.prisma.priceQuote.findUniqueOrThrow({ where: { id: quoteId } });
    const req = row.request as unknown as Pick<StoredQuote, 'items' | 'resolved' | 'appliedOffers' | 'itemsHash'> & { couponCode: string | null };
    return {
      id: row.id,
      userId: row.userId,
      items: req.items,
      resolved: req.resolved,
      appliedOffers: req.appliedOffers,
      couponCode: req.couponCode ?? undefined,
      itemsHash: req.itemsHash,
      breakdown: row.breakdown as unknown as StoredQuote['breakdown'],
      totalPaise: row.totalPaise,
      currency: row.currency,
      expiresAt: row.expiresAt,
      consumedByBookingId: row.consumedByBookingId,
    };
  }
}

/** Quote options with the "seats already held" hint set (or cleared when 0), keeping every other option. */
function withHeldSeats(options: Record<string, unknown> | undefined, held: number): Record<string, unknown> | undefined {
  const { heldSeats: _old, ...rest } = options ?? {};
  const next = held > 0 ? { ...rest, heldSeats: held } : rest;
  return Object.keys(next).length ? next : undefined;
}

function partyOf(items: QuoteItemRequest[]): { adults: number; children: number } {
  const primary = items.filter((i) => PER_PERSON.has(i.productType)).sort((a, b) => b.adults + (b.children ?? 0) - (a.adults + (a.children ?? 0)))[0] ?? items[0];
  return { adults: primary?.adults ?? 0, children: primary?.children ?? 0 };
}

function currentDeparture(booking: BookingWithItems): string | null {
  return booking.items.find((i) => i.status !== 'CANCELLED' && PER_PERSON.has(i.productType))?.departureId ?? null;
}
