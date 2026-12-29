import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser, isStaff } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { TaxRatesService } from '../../pricing';
import { BookingRepository } from '../infrastructure/booking.repository';
import { ReservationView, toBookingView, toStaffBookingView } from './booking.view';

/** What staff see about the business behind a booking. */
export interface StaffBusiness {
  id: string;
  name: string;
  type: string;
  hostname: string | null;
  source: string | null;
  earning: { markupPaise: number; commissionPaise: number; markupSharePaise: number; earningPaise: number; lifecycle: string; status: string } | null;
}

export type TripBucket = 'upcoming' | 'past' | 'cancelled' | 'all';

/** The company the customer bought from, shown on the booking and printed on its invoice. */
export interface Issuer {
  name: string;
  address: string;
  gstin: string;
  phone: string;
}

/** A catalogue row as the confirmation page needs it; fields a given type does not have stay undefined. */
interface CatalogueRow {
  slug?: string | null;
  summary?: string | null;
  destinationName?: string | null;
  venue?: string | null;
  durationDays?: number | null;
  durationNights?: number | null;
  inclusions?: unknown;
  exclusions?: unknown;
  days?: unknown;
}

/** What the customer actually bought, shown on the booking. */
export interface TripDetail {
  productId: string;
  productType: string;
  slug: string | null;
  summary: string | null;
  destination: string | null;
  venue: string | null;
  durationDays: number | null;
  durationNights: number | null;
  inclusions: string[];
  exclusions: string[];
  days: Array<{ dayNumber: number; title: string | null; description: string | null }>;
  departure: { startDate: string; endDate: string | null } | null;
}

@Injectable()
export class BookingQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly policy: PolicyService,
    private readonly taxRates: TaxRatesService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async getByRef(actor: AuthUser, ref: string) {
    const booking = await this.repo.findByRef(ref);
    if (!booking) throw new AppError('BKG_NOT_FOUND');
    // Same error for "not yours" and "does not exist": do not leak which refs are real.
    if (!this.policy.can(actor, 'booking:read', { ownerId: booking.userId, staffOwnerId: booking.createdBy })) throw new AppError('BKG_NOT_FOUND');
    const view = isStaff(actor) ? { ...toStaffBookingView(booking), business: (await this.businessOf([booking])).get(booking.id) } : toBookingView(booking);
    const [reservations, charges, pendingModification, trip, issuer] = await Promise.all([
      this.reservations(booking.id),
      this.charges(booking.id),
      this.pendingModification(booking.id),
      this.trip(booking.items),
      this.issuer(),
    ]);
    return { ...view, reservations, charges, pendingModification, trip, issuer };
  }

  /**
   * What was actually bought, for the confirmation page: the day-by-day plan, what is and is not included, where to
   * be and when. A booking that shows only a title and a price reads like the money went nowhere, which at any real
   * volume becomes a support call. Anything we cannot find is simply left out rather than guessed at.
   */
  private async trip(items: Array<{ productType: string; productId: string; departureId: string | null }>): Promise<TripDetail[]> {
    const by = (type: string) => items.filter((i) => i.productType === type).map((i) => i.productId);
    const [packages, experiences, events, departures] = await Promise.all([
      this.find('package', by('PACKAGE')),
      this.find('experience', by('EXPERIENCE')),
      this.find('event', by('EVENT')),
      this.departures(items.map((i) => i.departureId).filter((d): d is string => !!d)),
    ]);
    const found = new Map([...packages, ...experiences, ...events]);
    return items.flatMap((i) => {
      const row = found.get(i.productId);
      if (!row) return [];
      const departure = i.departureId ? departures.get(i.departureId) : undefined;
      return [
        {
          productId: i.productId,
          productType: i.productType,
          slug: row.slug ?? null,
          summary: row.summary ?? null,
          destination: row.destinationName ?? null,
          venue: row.venue ?? null,
          durationDays: row.durationDays ?? null,
          durationNights: row.durationNights ?? null,
          inclusions: Array.isArray(row.inclusions) ? (row.inclusions as string[]) : [],
          exclusions: Array.isArray(row.exclusions) ? (row.exclusions as string[]) : [],
          /** Day-by-day plan where the product keeps one; empty for products that do not. */
          days: this.days(row.days),
          departure: departure ?? null,
        },
      ];
    });
  }

  /** Catalogue rows for one entity type, keyed by id. Unpublished rows still load: the customer already bought it. */
  private async find(type: 'package' | 'experience' | 'event', ids: string[]): Promise<Array<[string, CatalogueRow]>> {
    if (!ids.length) return [];
    const common = { id: true, slug: true, summary: true, destination: { select: { name: true } } } as const;
    if (type === 'package') {
      const rows = await this.prisma.package.findMany({ where: { id: { in: ids } }, select: { ...common, durationDays: true, durationNights: true, inclusions: true, exclusions: true } });
      return rows.map((r) => [r.id, { ...r, destinationName: r.destination?.name ?? null }]);
    }
    if (type === 'event') {
      const rows = await this.prisma.event.findMany({
        where: { id: { in: ids } },
        select: { ...common, venue: true, durationDays: true, durationNights: true, inclusions: true, exclusions: true, days: { select: { dayNumber: true, title: true, description: true }, orderBy: { dayNumber: 'asc' } } },
      });
      return rows.map((r) => [r.id, { ...r, destinationName: r.destination?.name ?? null }]);
    }
    const rows = await this.prisma.experience.findMany({ where: { id: { in: ids } }, select: { ...common, durationHours: true } });
    return rows.map((r) => [r.id, { ...r, destinationName: r.destination?.name ?? null }]);
  }

  private days(rows: unknown): Array<{ dayNumber: number; title: string | null; description: string | null }> {
    if (!Array.isArray(rows)) return [];
    return rows.map((d) => {
      const r = d as { dayNumber?: number; title?: string | null; description?: string | null };
      return { dayNumber: r.dayNumber ?? 0, title: r.title ?? null, description: r.description ?? null };
    });
  }

  /** The dates actually booked, where the item was sold against a fixed departure. */
  private async departures(ids: string[]): Promise<Map<string, { startDate: string; endDate: string | null }>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.departure.findMany({ where: { id: { in: ids } }, select: { id: true, date: true, endDate: true } });
    return new Map(rows.map((d) => [d.id, { startDate: d.date.toISOString().slice(0, 10), endDate: d.endDate ? d.endDate.toISOString().slice(0, 10) : null }]));
  }

  /**
   * Who sold this trip: the legal entity, its address and GSTIN, and the number to call. The invoice PDF has carried
   * this from the start; a booking page without it reads like a form rather than a company.
   */
  private async issuer(): Promise<Issuer> {
    return {
      name: this.cfg.SUPPLIER_LEGAL_NAME,
      address: this.cfg.SUPPLIER_ADDRESS,
      gstin: await this.taxRates.supplierGstin(),
      phone: this.cfg.SUPPORT_PHONE,
    };
  }

  /** A change the customer asked for that is waiting for their payment (shown on the booking so they can finish or drop it). */
  private async pendingModification(bookingId: string): Promise<{ id: string; kind: string; deltaPaise: number; feePaise: number } | null> {
    const m = await this.prisma.modification.findFirst({ where: { bookingId, status: 'AWAITING_PAYMENT' }, orderBy: { createdAt: 'desc' } });
    return m ? { id: m.id, kind: m.kind, deltaPaise: m.deltaPaise, feePaise: m.feePaise } : null;
  }

  /** What the card was actually charged when the customer paid in a foreign currency (bookings themselves stay in INR). */
  private async charges(bookingId: string): Promise<Array<{ currency: string; amountMinor: number; basePaise: number }>> {
    const orders = await this.prisma.paymentOrder.findMany({ where: { bookingId, status: 'CAPTURED' }, select: { meta: true }, orderBy: { capturedAt: 'asc' } });
    return orders.flatMap((o) => {
      const c = (o.meta as { charge?: { currency?: string; amountMinor?: number; basePaise?: number } } | null)?.charge;
      return c?.currency && typeof c.amountMinor === 'number' && c.basePaise ? [{ currency: c.currency, amountMinor: c.amountMinor, basePaise: c.basePaise }] : [];
    });
  }

  /** Confirmed supplier references only: no PNR yet (or a cancelled one) means nothing to show. */
  private async reservations(bookingId: string): Promise<ReservationView[]> {
    const rows = await this.prisma.pnr.findMany({ where: { bookingId }, include: { tickets: true }, orderBy: { createdAt: 'asc' } });
    return rows
      .filter((r) => r.pnr && ['BOOKED', 'TICKETED', 'CONFIRMED'].includes(r.status))
      .map((r) => ({ kind: r.kind, supplier: r.supplier, pnr: r.pnr!, status: r.status, tickets: r.tickets.map((t) => t.ticketNumber) }));
  }

  /** My Trips. */
  async myTrips(userId: string, bucket: TripBucket = 'all', page = 1, pageSize = 20) {
    const today = new Date(new Date().toISOString().slice(0, 10));
    const where: Prisma.BookingWhereInput = { userId, status: { notIn: ['DRAFT', 'HELD', 'PAYMENT_PENDING'] } };
    if (bucket === 'upcoming')
      Object.assign(where, {
        OR: [
          { status: { in: ['CONFIRMED', 'FULFILLED'] }, OR: [{ tripEndDate: null }, { tripEndDate: { gte: today } }] },
          // A consultant booking waiting for the customer to pay its link: shown so they can find the Pay button.
          { status: 'PAYMENT_PENDING', createdBy: { not: null } },
        ],
        status: undefined,
      });
    if (bucket === 'all') Object.assign(where, { OR: [{ status: { notIn: ['DRAFT', 'HELD', 'PAYMENT_PENDING'] } }, { status: 'PAYMENT_PENDING', createdBy: { not: null } }], status: undefined });
    if (bucket === 'past') Object.assign(where, { status: { in: ['COMPLETED', 'FULFILLED', 'CONFIRMED'] }, tripEndDate: { lt: today } });
    if (bucket === 'cancelled') Object.assign(where, { status: { in: ['CANCELLED', 'REFUNDED', 'EXPIRED'] } });

    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: { items: true, travellers: true },
        orderBy: { createdAt: 'desc' },
        skip: (Math.max(1, page) - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.booking.count({ where }),
    ]);
    return { items: rows.map(toBookingView), total, page, pageSize };
  }

  /** The booking someone is currently paying for (checkout page refresh / resume). */
  async pendingForUser(userId: string) {
    const b = await this.prisma.booking.findFirst({
      where: { userId, status: { in: ['HELD', 'PAYMENT_PENDING'] }, holdExpiresAt: { gt: new Date() } },
      include: { items: true, travellers: true },
      orderBy: { createdAt: 'desc' },
    });
    return b ? toBookingView(b) : null;
  }

  // -- staff ------------------------------------------------------------------

  /**
   * Which business sold each booking (AnytymFly Direct for ordinary sales), the website it came through, and what the
   * business earned on it. Staff only: businesses never see another business's name or earnings.
   */
  private async businessOf(rows: Array<{ id: string; tenantId: string }>) {
    if (rows.length === 0) return new Map<string, StaffBusiness>();
    const ids = rows.map((r) => r.id);
    const [tenants, attributions, commissions] = await Promise.all([
      this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId))] } }, select: { id: true, name: true, type: true } }),
      this.prisma.bookingAttribution.findMany({ where: { bookingId: { in: ids } }, select: { bookingId: true, hostname: true, source: true } }),
      this.prisma.bookingCommission.findMany({ where: { bookingId: { in: ids } }, select: { bookingId: true, markupPaise: true, commissionPaise: true, markupSharePaise: true, earningPaise: true, lifecycle: true, status: true } }),
    ]);
    const tenant = new Map(tenants.map((t) => [t.id, t]));
    const site = new Map(attributions.map((a) => [a.bookingId, a]));
    const earning = new Map(commissions.map((c) => [c.bookingId, c]));
    return new Map(
      rows.map((r) => {
        const t = tenant.get(r.tenantId);
        const a = site.get(r.id);
        const c = earning.get(r.id);
        return [
          r.id,
          {
            id: r.tenantId,
            name: t?.name ?? 'Unknown',
            type: t?.type ?? 'PLATFORM',
            hostname: a?.hostname ?? null,
            source: a?.source ?? null,
            earning: c ? { markupPaise: c.markupPaise, commissionPaise: c.commissionPaise, markupSharePaise: c.markupSharePaise, earningPaise: c.earningPaise, lifecycle: c.lifecycle, status: c.status } : null,
          },
        ] as const;
      }),
    );
  }

  async adminList(q: { status?: string; q?: string; from?: string; to?: string; page?: number; pageSize?: number; upcoming?: boolean; tenantId?: string }, actor?: AuthUser) {
    // Consultants list only the bookings they made for their customers.
    const consultantOnly = !!actor && actor.roles.includes('CONSULTANT') && !['ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT', 'FINANCE', 'SUPER_ADMIN'].some((r) => actor.roles.includes(r as never));
    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(100, q.pageSize ?? 25);
    const today = new Date(`${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}T00:00:00Z`);
    const where: Prisma.BookingWhereInput = {
      ...(q.status ? { status: q.status as never } : q.upcoming ? { status: { in: ['CONFIRMED', 'FULFILLED'] } } : {}),
      ...(q.upcoming ? { tripStartDate: { gte: today } } : {}),
      ...(consultantOnly ? { createdBy: actor!.sub } : {}),
      ...(q.tenantId ? { tenantId: q.tenantId } : {}),
      ...(q.q ? { OR: [{ ref: { contains: q.q.toUpperCase() } }, { contactPhone: { contains: q.q } }, { contactEmail: { contains: q.q, mode: 'insensitive' } }] } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({ where, include: { items: true, travellers: true }, orderBy: q.upcoming ? [{ tripStartDate: 'asc' }, { createdAt: 'asc' }] : { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.booking.count({ where }),
    ]);
    const business = await this.businessOf(rows);
    return { items: rows.map((r) => ({ ...toStaffBookingView(r), business: business.get(r.id) })), total, page, pageSize };
  }

  /** Append-only event log: how the booking got to where it is. */
  async timeline(ref: string, actor?: AuthUser) {
    if (actor) {
      const b = await this.repo.findByRef(ref);
      if (b && !this.policy.can(actor, 'booking:read', { ownerId: b.userId, staffOwnerId: b.createdBy })) throw new AppError('BKG_NOT_FOUND');
    }
    const booking = await this.prisma.booking.findUnique({ where: { ref }, select: { id: true } });
    if (!booking) throw new AppError('BKG_NOT_FOUND');
    // uuid7 ids are time-ordered, so the id breaks ties between events written in the same millisecond.
    const events = await this.prisma.bookingEvent.findMany({ where: { bookingId: booking.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return events.map((e) => ({ at: e.createdAt.toISOString(), type: e.type, from: e.fromStatus, to: e.toStatus, actorId: e.actorId, data: e.data }));
  }
}
