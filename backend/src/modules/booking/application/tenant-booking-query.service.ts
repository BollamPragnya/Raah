import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { scopeWhere } from '../../../common/tenant/tenant-scope';

const REVENUE: BookingStatus[] = ['CONFIRMED', 'FULFILLED', 'COMPLETED'];
const LIVE: BookingStatus[] = ['HELD', 'PAYMENT_PENDING', 'CONFIRMED', 'FULFILLED'];

/**
 * A business's view of ITS bookings in the shared engine. Pinned to the caller's tenant (and branch / own-work limits);
 * a guessed reference from another business is simply "not found". Supplier cost, fraud and internal fields are never returned.
 */
@Injectable()
export class TenantBookingQueryService {
  constructor(private readonly prisma: PrismaService) {}

  private where(t: TenantContext, extra: Prisma.BookingWhereInput = {}): Prisma.BookingWhereInput {
    return { ...(scopeWhere(t, 'createdBy') as Prisma.BookingWhereInput), ...extra };
  }

  async list(t: TenantContext, q: { status?: string[]; search?: string; page?: number; pageSize?: number }) {
    const pageSize = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
    const skip = (Math.max(q.page ?? 1, 1) - 1) * pageSize;
    const s = q.search?.trim();
    const where = this.where(t, {
      ...(q.status?.length ? { status: { in: q.status as BookingStatus[] } } : {}),
      ...(s ? { OR: [{ ref: { contains: s.toUpperCase() } }, { contactPhone: { contains: s } }, { contactEmail: { contains: s, mode: 'insensitive' } }] } : {}),
    });
    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: pageSize, include: { items: { select: { title: true, productType: true } } } }),
      this.prisma.booking.count({ where }),
    ]);
    const customers = await this.customerNames(t, rows.map((r) => r.userId));
    return {
      items: rows.map((b) => ({ ref: b.ref, status: b.status, category: b.category, totalPaise: b.totalPaise, paidPaise: b.paidPaise, currency: b.currency, tripStartDate: b.tripStartDate, createdAt: b.createdAt, branchId: b.branchId, customerName: customers.get(b.userId) ?? null, contactPhone: b.contactPhone, items: b.items })),
      total,
      page: skip / pageSize + 1,
      pageSize,
    };
  }

  async get(t: TenantContext, ref: string) {
    const b = await this.prisma.booking.findFirst({
      where: this.where(t, { ref: ref.toUpperCase() }),
      include: { items: { select: { id: true, productType: true, title: true, qty: true, totalPaise: true, status: true } }, travellers: { select: { id: true, firstName: true, lastName: true, status: true } }, events: { orderBy: { createdAt: 'asc' }, select: { id: true, type: true, toStatus: true, createdAt: true } } },
    });
    if (!b) throw new AppError('NOT_FOUND', 'Booking not found');
    const customers = await this.customerNames(t, [b.userId]);
    return { ref: b.ref, status: b.status, category: b.category, totalPaise: b.totalPaise, paidPaise: b.paidPaise, refundedPaise: b.refundedPaise, currency: b.currency, tripStartDate: b.tripStartDate, tripEndDate: b.tripEndDate, createdAt: b.createdAt, confirmedAt: b.confirmedAt, cancelledAt: b.cancelledAt, branchId: b.branchId, customerName: customers.get(b.userId) ?? null, contact: { phone: b.contactPhone, email: b.contactEmail }, items: b.items, travellers: b.travellers, timeline: b.events };
  }

  /** Dashboard numbers: bookings, revenue, upcoming travel, recent bookings. */
  async summary(t: TenantContext) {
    const now = new Date();
    const in30 = new Date(now.getTime() + 30 * 86_400_000);
    const [byStatus, revenue, upcoming, recent] = await Promise.all([
      this.prisma.booking.groupBy({ by: ['status'], where: this.where(t), _count: { _all: true } }),
      this.prisma.booking.aggregate({ where: this.where(t, { status: { in: REVENUE } }), _sum: { totalPaise: true }, _count: { _all: true } }),
      this.prisma.booking.findMany({ where: this.where(t, { status: { in: LIVE }, tripStartDate: { gte: now, lte: in30 } }), orderBy: { tripStartDate: 'asc' }, take: 5, select: { ref: true, status: true, tripStartDate: true, contactPhone: true } }),
      this.prisma.booking.findMany({ where: this.where(t), orderBy: { createdAt: 'desc' }, take: 5, select: { ref: true, status: true, totalPaise: true, createdAt: true, category: true } }),
    ]);
    return {
      totalBookings: byStatus.reduce((n, s) => n + s._count._all, 0),
      byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
      revenuePaise: revenue._sum.totalPaise ?? 0,
      paidBookings: revenue._count._all,
      upcomingTravel: upcoming,
      recentBookings: recent,
    };
  }

  /** Names as THIS business knows them, never the global account's name. */
  private async customerNames(t: TenantContext, userIds: string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.tenantCustomer.findMany({ where: { tenantId: t.tenantId, userId: { in: [...new Set(userIds)] } }, select: { userId: true, name: true } });
    return new Map(rows.map((r) => [r.userId, r.name]));
  }
}
