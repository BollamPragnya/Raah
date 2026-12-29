import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { PartnerConfirmations } from '../../partner-lite';

const DAY = 86_400_000;

/** The partner's own numbers: how fast they answer and what they have been asked. Money lives in payouts. */
@Injectable()
export class PartnerPortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly confirmations: PartnerConfirmations,
  ) {}

  async dashboard(partnerId: string) {
    const [requests, listings, rates, products, blocks] = await Promise.all([
      this.confirmations.listForPartner(partnerId),
      this.prisma.partnerListing.groupBy({ by: ['status'], where: { partnerId }, _count: true }),
      this.prisma.partnerRate.groupBy({ by: ['status'], where: { partnerId }, _count: true }),
      this.prisma.partnerProduct.count({ where: { partnerId } }),
      this.prisma.partnerBlockedDate.count({ where: { partnerId, toDate: { gte: new Date() } } }),
    ]);
    const since = Date.now() - 30 * DAY;
    const recent = requests.filter((r) => r.createdAt.getTime() >= since);
    const answered = recent.filter((r) => r.respondedAt);
    const count = (s: string) => recent.filter((r) => r.status === s).length;
    const avgResponseMinutes = answered.length ? Math.round(answered.reduce((a, r) => a + (r.respondedAt!.getTime() - r.createdAt.getTime()), 0) / answered.length / 60_000) : null;
    return {
      awaiting: requests.filter((r) => r.status === 'PENDING' || r.status === 'ESCALATED').length,
      last30Days: { requests: recent.length, confirmed: count('CONFIRMED'), declined: count('DECLINED'), datesBlocked: count('DATES_BLOCKED'), escalated: count('ESCALATED'), avgResponseMinutes, confirmRate: answered.length ? Math.round((count('CONFIRMED') / answered.length) * 100) : null },
      listings: Object.fromEntries(listings.map((l) => [l.status, l._count])),
      rates: Object.fromEntries(rates.map((r) => [r.status, r._count])),
      products,
      upcomingBlocks: blocks,
    };
  }
}
