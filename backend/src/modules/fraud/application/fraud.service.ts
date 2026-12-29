import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RISK_MODEL, RiskDecision, RiskModel, RiskReason } from '../domain/risk-rules';

export interface CheckoutContext {
  bookingId: string;
  userId: string;
  amountPaise: number;
  phone?: string;
  email?: string;
  ip?: string;
  ipCountry?: string;
  deviceFingerprint?: string;
  cardBin?: string;
  binCountry?: string;
  billingName?: string;
  travellerNames?: string[];
}

export interface FraudAssessment {
  score: number;
  decision: RiskDecision;
  reasons: RiskReason[];
}

const HOUR = 3_600_000;

@Injectable()
export class FraudService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly policy: PolicyService,
    @Inject(RISK_MODEL) private readonly model: RiskModel,
  ) {}

  /** Synchronous checkout score. A REVIEW result also opens a case for the fraud team. */
  async score(ctx: CheckoutContext): Promise<FraudAssessment> {
    const now = Date.now();
    const hourAgo = new Date(now - HOUR);
    const dayAgo = new Date(now - 24 * HOUR);

    const [byPhone, byDevice, byUser, deviceUsers, failed, user] = await Promise.all([
      ctx.phone ? this.prisma.riskScore.count({ where: { phone: ctx.phone, createdAt: { gte: hourAgo } } }) : 0,
      ctx.deviceFingerprint ? this.prisma.riskScore.count({ where: { device: ctx.deviceFingerprint, createdAt: { gte: hourAgo } } }) : 0,
      this.prisma.riskScore.count({ where: { userId: ctx.userId, createdAt: { gte: dayAgo } } }),
      ctx.deviceFingerprint
        ? this.prisma.deviceFingerprint.count({ where: { fingerprint: ctx.deviceFingerprint, lastSeenAt: { gte: dayAgo } } })
        : 0,
      this.prisma.fraudSignal.count({ where: { userId: ctx.userId, kind: 'PAYMENT_FAILED', createdAt: { gte: dayAgo } } }),
      this.prisma.user.findUnique({ where: { id: ctx.userId }, select: { createdAt: true } }),
    ]);

    if (ctx.deviceFingerprint) await this.touchDevice(ctx.deviceFingerprint, ctx.userId);

    const result = this.model.score({
      amountPaise: ctx.amountPaise,
      accountAgeHours: user ? (now - user.createdAt.getTime()) / HOUR : undefined,
      email: ctx.email,
      ipCountry: ctx.ipCountry,
      binCountry: ctx.binCountry,
      billingName: ctx.billingName,
      travellerNames: ctx.travellerNames,
      counts: {
        bookingsByPhoneLastHour: byPhone,
        bookingsByDeviceLastHour: byDevice,
        bookingsByUserLastDay: byUser,
        distinctUsersOnDeviceLastDay: Math.max(deviceUsers, 1),
        failedPaymentsByUserLastDay: failed,
      },
    });

    await this.prisma.inTransaction(async (tx) => {
      const row = await tx.riskScore.create({
        data: {
          id: uuid7(),
          bookingId: ctx.bookingId,
          userId: ctx.userId,
          score: result.score,
          decision: result.decision,
          signals: result.reasons as unknown as Prisma.InputJsonValue,
          phone: ctx.phone,
          device: ctx.deviceFingerprint,
          ip: ctx.ip,
          amountPaise: ctx.amountPaise,
        },
      });
      if (result.decision === 'REVIEW') {
        // One open case per booking; a re-score refreshes it instead of duplicating.
        await tx.fraudReviewItem.upsert({
          where: { bookingId: ctx.bookingId },
          create: { id: uuid7(), bookingId: ctx.bookingId, riskScoreId: row.id },
          update: { riskScoreId: row.id },
        });
        await this.outbox.publish(tx, {
          name: 'fraud.review_required',
          payload: { bookingId: ctx.bookingId, score: result.score },
          aggregateType: 'booking',
          aggregateId: ctx.bookingId,
        });
      }
    });
    return result;
  }

  /** Did these two accounts ever use the same device? (referral abuse: referring yourself). */
  async sharesDevice(userA: string, userB: string): Promise<boolean> {
    const a = await this.prisma.deviceFingerprint.findMany({ where: { userId: userA }, select: { fingerprint: true } });
    if (a.length === 0) return false;
    const hit = await this.prisma.deviceFingerprint.count({ where: { userId: userB, fingerprint: { in: a.map((d) => d.fingerprint) } } });
    return hit > 0;
  }

  /** The most recent risk verdict for a booking; absent means it was never scored. */
  async decisionFor(bookingId: string): Promise<RiskDecision | undefined> {
    const review = await this.prisma.fraudReviewItem.findUnique({ where: { bookingId } });
    if (review?.status === 'REJECTED') return 'BLOCK';
    if (review?.status === 'OPEN') return 'REVIEW';
    const last = await this.prisma.riskScore.findFirst({ where: { bookingId }, orderBy: { createdAt: 'desc' } });
    return last?.decision as RiskDecision | undefined;
  }

  async queue(status: 'OPEN' | 'APPROVED' | 'REJECTED' = 'OPEN') {
    const items = await this.prisma.fraudReviewItem.findMany({ where: { status }, orderBy: { createdAt: 'desc' }, take: 100 });
    const [scores, bookings] = await Promise.all([
      this.prisma.riskScore.findMany({ where: { id: { in: items.map((i) => i.riskScoreId) } } }),
      this.prisma.booking.findMany({
        where: { id: { in: items.map((i) => i.bookingId) } },
        select: {
          id: true,
          ref: true,
          status: true,
          totalPaise: true,
          paidPaise: true,
          tripStartDate: true,
          tripEndDate: true,
          category: true,
          contactPhone: true,
          contactEmail: true,
          userId: true,
          createdAt: true,
          items: { select: { id: true, title: true, productType: true, totalPaise: true } },
          travellers: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
    ]);
    const scoreMap = new Map(scores.map((s) => [s.id, s]));
    const bookingMap = new Map(bookings.map((b) => [b.id, b]));

    const userIds = Array.from(
      new Set(
        [...bookings.map((b) => b.userId), ...items.map((i) => i.reviewerId)].filter((id): id is string => Boolean(id)),
      ),
    );
    const users =
      userIds.length > 0
        ? await this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, name: true, email: true, phone: true, createdAt: true },
          })
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    return items.map((i) => {
      const b = bookingMap.get(i.bookingId);
      return {
        ...i,
        risk: scoreMap.get(i.riskScoreId),
        booking: b ? { ...b, user: userMap.get(b.userId) } : undefined,
        reviewer: i.reviewerId ? userMap.get(i.reviewerId) : undefined,
      };
    });
  }

  async stats() {
    const openItems = await this.prisma.fraudReviewItem.findMany({
      where: { status: 'OPEN' },
      select: { riskScoreId: true, bookingId: true },
    });
    const [scores, bookings] = await Promise.all([
      this.prisma.riskScore.findMany({
        where: { id: { in: openItems.map((i) => i.riskScoreId) } },
        select: { id: true, score: true, amountPaise: true },
      }),
      this.prisma.booking.findMany({
        where: { id: { in: openItems.map((i) => i.bookingId) } },
        select: { id: true, tripStartDate: true, totalPaise: true },
      }),
    ]);
    const scoreMap = new Map(scores.map((s) => [s.id, s]));
    const now = Date.now();
    const urgentThreshold = new Date(now + 24 * 3600_000);

    let totalAtRiskPaise = 0;
    let criticalCount = 0;
    for (const item of openItems) {
      const s = scoreMap.get(item.riskScoreId);
      if (s) {
        totalAtRiskPaise += s.amountPaise;
        if (s.score >= 80) criticalCount++;
      }
    }

    const urgentCount = bookings.filter((b) => b.tripStartDate && b.tripStartDate <= urgentThreshold).length;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [approvedToday, rejectedToday] = await Promise.all([
      this.prisma.fraudReviewItem.count({ where: { status: 'APPROVED', resolvedAt: { gte: today } } }),
      this.prisma.fraudReviewItem.count({ where: { status: 'REJECTED', resolvedAt: { gte: today } } }),
    ]);

    return {
      openCount: openItems.length,
      urgentCount,
      criticalCount,
      totalAtRiskPaise,
      approvedToday,
      rejectedToday,
    };
  }

  /** The reviewer's call. Booking acts on the resulting event (release to ticketing, or cancel + refund). */
  async resolve(actor: AuthUser, bookingId: string, decision: 'approve' | 'reject', notes?: string) {
    this.policy.assert(actor, 'fraud:review');
    const item = await this.prisma.fraudReviewItem.findUnique({ where: { bookingId } });
    if (!item) throw new AppError('NOT_FOUND', 'No review case for that booking');
    if (item.status !== 'OPEN') throw new AppError('CONFLICT', `Case already ${item.status.toLowerCase()}`);
    await this.prisma.inTransaction(async (tx) => {
      await tx.fraudReviewItem.update({
        where: { bookingId },
        data: { status: decision === 'approve' ? 'APPROVED' : 'REJECTED', reviewerId: actor.sub, notes, resolvedAt: new Date() },
      });
      await this.outbox.publish(tx, {
        name: 'fraud.review_resolved',
        payload: { bookingId, decision },
        aggregateType: 'booking',
        aggregateId: bookingId,
      });
      await this.audit.record({ actorId: actor.sub, action: `fraud.review.${decision}`, entityType: 'booking', entityId: bookingId, after: { notes } }, tx);
    });
  }

  private async touchDevice(fingerprint: string, userId: string): Promise<void> {
    await this.prisma.deviceFingerprint.upsert({
      where: { fingerprint_userId: { fingerprint, userId } },
      create: { id: uuid7(), fingerprint, userId },
      update: { seenCount: { increment: 1 }, lastSeenAt: new Date() },
    });
  }
}
