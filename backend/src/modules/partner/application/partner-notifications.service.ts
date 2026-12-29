import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';

export interface NewPartnerNotification {
  kind: string;
  title: string;
  body?: string;
  /** In-portal path, starting with a single slash. Anything else is dropped so a notification can never point off-site. */
  link?: string;
}

/** Only paths inside the portal are deep links. */
export const safeLink = (link: string | undefined): string | null => (link && /^\/(?!\/)[\w\-./?=&#%]*$/.test(link) ? link : null);

const unreadFor = (userId: string): Prisma.PartnerNotificationWhereInput => ({ reads: { none: { userId } } });

/** The partner bell (K24): one shared feed per partner, read state per person. */
@Injectable()
export class PartnerNotificationsService {
  private readonly logger = new Logger(PartnerNotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Never throws: a notification must not break the action that caused it. */
  async notify(partnerId: string, n: NewPartnerNotification): Promise<void> {
    try {
      await this.prisma.partnerNotification.create({ data: { id: uuid7(), partnerId, kind: n.kind, title: n.title.slice(0, 160), body: n.body?.slice(0, 500), link: safeLink(n.link) } });
    } catch (err) {
      this.logger.warn(`could not store partner notification ${n.kind}: ${(err as Error).message}`);
    }
  }

  async list(partnerId: string, userId: string, opts: { unreadOnly?: boolean; limit?: number } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
    const [rows, unreadCount] = await Promise.all([
      this.prisma.partnerNotification.findMany({
        where: { partnerId, ...(opts.unreadOnly ? unreadFor(userId) : {}) },
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: { reads: { where: { userId }, select: { readAt: true } } },
      }),
      this.unreadCount(partnerId, userId),
    ]);
    return {
      unreadCount,
      items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, createdAt: r.createdAt, read: r.reads.length > 0 })),
    };
  }

  unreadCount(partnerId: string, userId: string): Promise<number> {
    return this.prisma.partnerNotification.count({ where: { partnerId, ...unreadFor(userId) } });
  }

  async markRead(partnerId: string, userId: string, id: string): Promise<void> {
    const n = await this.prisma.partnerNotification.findFirst({ where: { id, partnerId }, select: { id: true } });
    if (!n) throw new AppError('NOT_FOUND', 'Notification not found');
    await this.prisma.partnerNotificationRead.upsert({ where: { notificationId_userId: { notificationId: id, userId } }, create: { notificationId: id, userId }, update: {} });
  }

  async markAllRead(partnerId: string, userId: string): Promise<{ marked: number }> {
    const unread = await this.prisma.partnerNotification.findMany({ where: { partnerId, ...unreadFor(userId) }, select: { id: true }, take: 500 });
    if (unread.length === 0) return { marked: 0 };
    await this.prisma.partnerNotificationRead.createMany({ data: unread.map((u) => ({ notificationId: u.id, userId })), skipDuplicates: true });
    return { marked: unread.length };
  }
}
