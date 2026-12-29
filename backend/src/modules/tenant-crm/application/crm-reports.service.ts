import { Injectable } from '@nestjs/common';
import { Prisma, TenantLeadStatus } from '@prisma/client';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { scopeWhere } from '../../../common/tenant/tenant-scope';
import { conversionRate, OPEN_STATUSES } from '../domain/lead-workflow';

export interface Range {
  from?: Date;
  to?: Date;
}

/** Numbers for dashboards and reports. Same tenant / branch / own-work limits as the lists. */
@Injectable()
export class CrmReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private leadWhere(t: TenantContext, r: Range = {}): Prisma.TenantLeadWhereInput {
    return { ...(scopeWhere(t, 'assigneeId') as Prisma.TenantLeadWhereInput), ...(r.from || r.to ? { createdAt: { gte: r.from, lte: r.to } } : {}) };
  }

  /** The dashboard cards. */
  async summary(t: TenantContext, r: Range = {}) {
    const where = this.leadWhere(t, r);
    const [byStatus, followUpsDue, customers] = await Promise.all([
      this.prisma.tenantLead.groupBy({ by: ['status'], where, _count: { _all: true } }),
      this.prisma.tenantLead.findMany({ where: { ...this.leadWhere(t), followUpAt: { lte: new Date(Date.now() + 86_400_000) }, status: { in: [...OPEN_STATUSES] as TenantLeadStatus[] } }, orderBy: { followUpAt: 'asc' }, take: 10, select: { id: true, name: true, phone: true, followUpAt: true, status: true } }),
      this.prisma.tenantCustomer.count({ where: scopeWhere(t, 'ownerId') as Prisma.TenantCustomerWhereInput }),
    ]);
    const counts = Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) as Record<string, number>;
    const total = byStatus.reduce((n, s) => n + s._count._all, 0);
    const open = OPEN_STATUSES.reduce((n, s) => n + (counts[s] ?? 0), 0);
    return { totalLeads: total, openLeads: open, convertedLeads: counts.CONVERTED ?? 0, lostLeads: counts.LOST ?? 0, conversionRatePct: conversionRate(counts.CONVERTED ?? 0, total), byStatus: counts, customers, pendingFollowUps: followUpsDue };
  }

  /** Per-employee outcome table. Branch-limited managers see their own branch only. */
  async performance(t: TenantContext, r: Range = {}) {
    const rows = await this.prisma.tenantLead.groupBy({ by: ['assigneeId', 'status'], where: { ...this.leadWhere(t, r), assigneeId: { not: null } }, _count: { _all: true } });
    const ids = [...new Set(rows.map((x) => x.assigneeId!))];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
    return ids
      .map((id) => {
        const mine = rows.filter((x) => x.assigneeId === id);
        const n = (s: string) => mine.find((x) => x.status === s)?._count._all ?? 0;
        const total = mine.reduce((a, x) => a + x._count._all, 0);
        const u = users.find((x) => x.id === id);
        return { userId: id, name: u?.name ?? u?.email ?? 'Member', assigned: total, open: OPEN_STATUSES.reduce((a, s) => a + n(s), 0), converted: n('CONVERTED'), lost: n('LOST'), conversionRatePct: conversionRate(n('CONVERTED'), total) };
      })
      .sort((a, b) => b.converted - a.converted || b.assigned - a.assigned);
  }

  /** Where leads come from and how well each source converts. */
  async sources(t: TenantContext, r: Range = {}) {
    const rows = await this.prisma.tenantLead.groupBy({ by: ['source', 'status'], where: this.leadWhere(t, r), _count: { _all: true } });
    const sources = [...new Set(rows.map((x) => x.source))];
    return sources.map((source) => {
      const mine = rows.filter((x) => x.source === source);
      const total = mine.reduce((a, x) => a + x._count._all, 0);
      const converted = mine.find((x) => x.status === 'CONVERTED')?._count._all ?? 0;
      return { source, leads: total, converted, conversionRatePct: conversionRate(converted, total) };
    });
  }

  /** Platform staff: counts only, never names or phone numbers. */
  async tenantStats(tenantId: string) {
    const [leads, customers, bookings, members] = await Promise.all([
      this.prisma.tenantLead.groupBy({ by: ['status'], where: { tenantId }, _count: { _all: true } }),
      this.prisma.tenantCustomer.count({ where: { tenantId } }),
      this.prisma.booking.groupBy({ by: ['status'], where: { tenantId }, _count: { _all: true }, _sum: { totalPaise: true } }),
      this.prisma.tenantMembership.count({ where: { tenantId, status: 'ACTIVE' } }),
    ]);
    return {
      leads: Object.fromEntries(leads.map((l) => [l.status, l._count._all])),
      customers,
      activeMembers: members,
      bookings: Object.fromEntries(bookings.map((b) => [b.status, { count: b._count._all, totalPaise: b._sum.totalPaise ?? 0 }])),
    };
  }
}
