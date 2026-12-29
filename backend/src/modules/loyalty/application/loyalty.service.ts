import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { Tier, TIERS, UserTierProvider } from '../../../common/loyalty/user-tier';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { BookingFacade } from '../../booking';
import { LEDGER_ACCOUNTS, LedgerService, userAccount } from '../../wallet';
import {
  addMonths,
  DEFAULT_SETTINGS,
  EARNING_SERVICES,
  earnableBase,
  Lot,
  LOYALTY,
  LoyaltySettings,
  NO_POINTS_CATEGORIES,
  pointsFor,
  pointsWithin,
  progress,
  redeemIssue,
  settingsIssue,
  spendLimitPaise,
  takeFromLots,
  tierFor,
  TierName,
  TierRule,
  UsedLot,
  valueOf,
  withLabels,
} from '../domain/rules';

const SYSTEM_LOYALTY_EXPENSE = 'system:loyalty_expense';
const DAY = 86_400_000;

/** Extra earning (bps) a customer gets right now, e.g. from an active club membership. Provided by the club module. */
export interface PointsBonusProvider {
  bonusBps(userId: string, at: Date): Promise<number>;
}
export const POINTS_BONUS = Symbol('POINTS_BONUS');

type Taxes = { gstPaise: number; tcsPaise: number };

/** GST and TCS inside a booking's price, from the breakdown it was priced with. */
function taxesOf(breakdown: unknown, tcsPaise: number): Taxes {
  const b = (breakdown ?? {}) as { gstPaise?: number; tcsPaise?: number; lines?: Array<{ gstPaise?: number }> };
  const gst = typeof b.gstPaise === 'number' ? b.gstPaise : (b.lines ?? []).reduce((s, l) => s + (l.gstPaise ?? 0), 0);
  return { gstPaise: Math.max(0, gst), tcsPaise: Math.max(0, typeof b.tcsPaise === 'number' ? b.tcsPaise : tcsPaise) };
}

/** Rupees for a note a customer reads: ₹1,000 or ₹2,656.50. */
const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Lots a RETURN entry gave back, recorded so the same points are never given back twice. */
type ReturnedLot = UsedLot & { from: string };

/**
 * Fly Points on top of the wallet ledger.
 * - Earning: after the trip, on money kept (no GST, TCS, refunds or points), at the service's rate, tier and club bonus.
 *   Keyed by booking, so a replayed event never pays twice; a later refund takes back the difference.
 * - Points that come in form lots. Each lot keeps the rupee value a point had when it came in, so changing the value in
 *   settings only affects points earned afterwards. Lots expire after the set months and are used oldest first.
 * - Spending: on one of the customer's own payments, within the share of the booking set in settings (payments calls
 *   `spend`). Points given back (unpaid payment closed, refund) return as points, with their value and expiry, never as cash.
 */
@Injectable()
export class LoyaltyService implements OnModuleInit, UserTierProvider {
  private readonly logger = new Logger(LoyaltyService.name);
  private cached?: { at: number; settings: LoyaltySettings };

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly queues: QueueService,
    private readonly scheduled: ScheduledJobs,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly moduleRef: ModuleRef,
  ) {}

  /**
   * The club's bonus, looked up when needed rather than injected: the club depends on payments, which depend on Fly
   * Points, so injecting it would make a loop. None when the club module is not loaded.
   */
  private get bonus(): PointsBonusProvider | undefined {
    try {
      return this.moduleRef.get<PointsBonusProvider>(POINTS_BONUS, { strict: false });
    } catch {
      return undefined;
    }
  }

  onModuleInit(): void {
    this.scheduled.register('loyalty.recalculate-tiers', '30 3 * * *', async () => {
      const n = await this.recalculateTiers();
      if (n) this.logger.log(`loyalty tiers changed for ${n} customer(s)`);
    });
    this.scheduled.register('loyalty.expire-points', '15 2 * * *', async () => {
      const n = await this.expirePoints();
      const told = await this.remindExpiring();
      if (n || told) this.logger.log(`Fly Points: ${n} lot(s) expired, ${told} customer(s) reminded`);
    });
  }

  // -- settings ---------------------------------------------------------------------------

  /** The current settings (cached for a few seconds; a save clears it at once). */
  async settings(): Promise<LoyaltySettings> {
    if (this.cached && Date.now() - this.cached.at < 10_000) return this.cached.settings;
    const row = await this.prisma.loyaltySettings.findUnique({ where: { id: 'default' } });
    const settings: LoyaltySettings = row
      ? { paisePer100Points: row.paisePer100Points, maxShareBps: row.maxShareBps, minRedeemPoints: row.minRedeemPoints, expiryMonths: row.expiryMonths, expiryNoticeDays: row.expiryNoticeDays, tiers: withLabels(row.tiers as unknown as TierRule[]) }
      : DEFAULT_SETTINGS;
    this.cached = { at: Date.now(), settings };
    return settings;
  }

  /** Admin view: the settings, when and by whom they last changed, and what the points held today are worth. */
  async settingsView() {
    const [settings, row, liability] = await Promise.all([this.settings(), this.prisma.loyaltySettings.findUnique({ where: { id: 'default' } }), this.liability()]);
    return { ...settings, updatedAt: row?.updatedAt ?? null, updatedBy: row?.updatedBy ?? null, outstanding: liability };
  }

  /** The last changes to the settings: who, when, and every field that changed from what to what. */
  async settingsHistory(limit = 20) {
    const rows = await this.prisma.auditLog.findMany({ where: { action: 'loyalty.settings', entityType: 'loyalty_settings' }, orderBy: { createdAt: 'desc' }, take: limit });
    const staff = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorId))] } }, select: { id: true, name: true, email: true } });
    const by = new Map(staff.map((s) => [s.id, s.name ?? s.email ?? 'Staff']));
    const plain = (v: unknown) => JSON.stringify(v);
    return rows.map((r) => {
      const before = (r.before ?? {}) as Record<string, unknown>;
      const after = (r.after ?? {}) as Record<string, unknown>;
      const changes = Object.keys(after)
        .filter((k) => plain(before[k]) !== plain(after[k]))
        .map((field) => ({ field, from: before[field] ?? null, to: after[field] }));
      return { at: r.createdAt, by: by.get(r.actorId) ?? r.actorId, changes };
    });
  }

  /**
   * Saves new settings. A new point value applies only to points earned from now on: points already held keep the value
   * they were earned at. Payments already made are never changed.
   */
  async updateSettings(actor: AuthUser, input: Omit<LoyaltySettings, 'tiers'> & { tiers: Array<Omit<TierRule, 'label'>> }) {
    const next: LoyaltySettings = { ...input, tiers: withLabels(input.tiers) };
    const issue = settingsIssue(next);
    if (issue) throw new AppError('VALIDATION_FAILED', issue);
    const before = await this.settings();
    const tiers = next.tiers.map(({ tier, minQualifyingPoints, earnBps }) => ({ tier, minQualifyingPoints, earnBps })) as unknown as Prisma.InputJsonValue;
    const data = { paisePer100Points: next.paisePer100Points, maxShareBps: next.maxShareBps, minRedeemPoints: next.minRedeemPoints, expiryMonths: next.expiryMonths, expiryNoticeDays: next.expiryNoticeDays, tiers, updatedBy: actor.sub };
    await this.prisma.loyaltySettings.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
    this.cached = undefined;
    await this.audit.record({ actorId: actor.sub, action: 'loyalty.settings', entityType: 'loyalty_settings', entityId: 'default', before: before as unknown as Record<string, unknown>, after: next as unknown as Record<string, unknown> });
    return this.settingsView();
  }

  // -- reading ------------------------------------------------------------------------

  async tierOf(userId: string): Promise<Tier> {
    const a = await this.prisma.loyaltyAccount.findUnique({ where: { userId } });
    return (TIERS as readonly string[]).includes(a?.tier ?? '') ? (a!.tier as Tier) : 'MEMBER';
  }

  private async qualifying(userId: string, now = new Date()): Promise<number> {
    const since = new Date(now.getTime() - LOYALTY.QUALIFYING_DAYS * DAY);
    const r = await this.prisma.loyaltyEntry.aggregate({ where: { userId, kind: { in: ['EARN', 'REVERSAL'] }, createdAt: { gte: since } }, _sum: { points: true } });
    return Math.max(0, r._sum.points ?? 0);
  }

  /** Paise per point for each service: the admin's rate, else 1 point per INR 100. */
  async rates(): Promise<Record<string, number>> {
    const rows = await this.prisma.loyaltyRate.findMany();
    const set = new Map(rows.map((r) => [r.category, r.paisePerPoint]));
    return Object.fromEntries(EARNING_SERVICES.map((c) => [c, set.get(c) ?? LOYALTY.PAISE_PER_POINT]));
  }

  async setRate(actor: AuthUser, category: string, paisePerPoint: number) {
    if (!(EARNING_SERVICES as readonly string[]).includes(category)) throw new AppError('VALIDATION_FAILED', 'Unknown service');
    if (!Number.isInteger(paisePerPoint) || paisePerPoint < 1_000 || paisePerPoint > 1_000_000) throw new AppError('VALIDATION_FAILED', 'Between INR 10 and INR 10,000 per point');
    const before = await this.prisma.loyaltyRate.findUnique({ where: { category } });
    await this.prisma.loyaltyRate.upsert({ where: { category }, create: { category, paisePerPoint, updatedBy: actor.sub }, update: { paisePerPoint, updatedBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: 'loyalty.rate', entityType: 'loyalty_rate', entityId: category, before: before ? { paisePerPoint: before.paisePerPoint } : undefined, after: { paisePerPoint } });
    return this.rates();
  }

  /** The customer's unexpired lots (read only). */
  private async lotsOf(userId: string, client: Tx | PrismaService = this.prisma): Promise<Lot[]> {
    const rows = await client.loyaltyEntry.findMany({ where: { userId, remaining: { gt: 0 }, expiresAt: { gt: new Date() } }, select: { id: true, remaining: true, expiresAt: true, paisePer100Points: true } });
    return rows.map((r) => ({ id: r.id, remaining: r.remaining!, expiresAt: r.expiresAt!, paisePer100Points: r.paisePer100Points ?? DEFAULT_SETTINGS.paisePer100Points }));
  }

  async summary(userId: string) {
    const now = new Date();
    const settings = await this.settings();
    const [acc, qualifying, entries, expiring, pending, rates, lots] = await Promise.all([
      this.prisma.loyaltyAccount.findUnique({ where: { userId } }),
      this.qualifying(userId),
      this.prisma.loyaltyEntry.findMany({ where: { userId, NOT: { kind: 'CARRY' } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.loyaltyEntry.aggregate({ where: { userId, remaining: { gt: 0 }, expiresAt: { gt: now, lte: new Date(now.getTime() + settings.expiryNoticeDays * DAY) } }, _sum: { remaining: true }, _min: { expiresAt: true } }),
      this.pendingPoints(userId),
      this.rates(),
      this.lotsOf(userId),
    ]);
    const points = acc?.points ?? 0;
    return {
      points,
      // What the points held are worth, each lot at its own value.
      valuePaise: points > 0 ? valueOf(lots.map((l) => ({ points: l.remaining, paisePer100Points: l.paisePer100Points }))) : 0,
      pendingPoints: pending,
      expiringSoon: expiring._sum.remaining ? { points: expiring._sum.remaining, on: expiring._min.expiresAt } : null,
      lifetimePoints: acc?.lifetimePoints ?? 0,
      qualifyingPoints: qualifying,
      ...progress(qualifying, settings.tiers),
      tierLabel: settings.tiers.find((t) => t.tier === (acc?.tier ?? 'MEMBER'))!.label,
      rules: {
        paisePerPoint: LOYALTY.PAISE_PER_POINT,
        /** What 100 points earned from now on are worth (paise). */
        paisePer100Points: settings.paisePer100Points,
        /** The same per point (may be a fraction of a paise); older name kept for older pages. */
        paisePerRedeemedPoint: settings.paisePer100Points / 100,
        minRedeemPoints: settings.minRedeemPoints,
        maxSharePercent: settings.maxShareBps / 100,
        expiryMonths: settings.expiryMonths,
        expiryNoticeDays: settings.expiryNoticeDays,
        walletRedeem: this.cfg.LOYALTY_WALLET_REDEEM_ENABLED,
        tiers: settings.tiers,
        rates,
      },
      entries: entries.map((e) => ({ id: e.id, kind: e.kind, points: e.points, note: e.note, createdAt: e.createdAt, expiresAt: e.remaining ? e.expiresAt : null })),
    };
  }

  /** Points on paid trips that have not ended yet: shown as "on the way", usable once the trip is over. */
  private async pendingPoints(userId: string): Promise<number> {
    const open = await this.prisma.booking.findMany({ where: { userId, status: { in: ['CONFIRMED', 'FULFILLED'] }, paidPaise: { gt: 0 } }, select: { id: true }, orderBy: { createdAt: 'desc' }, take: 20 });
    let total = 0;
    for (const b of open) total += (await this.pointsDue(b.id)).points;
    return total;
  }

  /** What a booking earns as things stand now. */
  private async pointsDue(bookingId: string): Promise<{ userId: string; ref: string; points: number }> {
    const source = await this.bookings.invoiceSource(bookingId);
    if (source.category && NO_POINTS_CATEGORIES.has(source.category)) return { userId: source.userId, ref: source.ref, points: 0 };
    const [tier, rates, pointsPaidPaise, bonusBps, refunds, settings] = await Promise.all([
      this.tierOf(source.userId),
      this.rates(),
      this.paidOn(bookingId),
      this.bonus?.bonusBps(source.userId, new Date()) ?? 0,
      // Read here too: the booking's own refund total may not be updated yet when the refund event reaches us.
      this.prisma.refund.aggregate({ where: { bookingId, status: 'PROCESSED' }, _sum: { amountPaise: true } }),
      this.settings(),
    ]);
    const refundedPaise = Math.max(source.refundedPaise, refunds._sum.amountPaise ?? 0);
    const base = earnableBase({ totalPaise: source.totalPaise, paidPaise: source.paidPaise, refundedPaise, pointsPaidPaise, ...taxesOf(source.breakdown, source.tcsPaise) });
    const rate = rates[source.category ?? 'packages'] ?? LOYALTY.PAISE_PER_POINT;
    return { userId: source.userId, ref: source.ref, points: pointsFor(base, tier as TierName, rate, bonusBps, settings.tiers) };
  }

  /** Rupees paid with Fly Points on a booking and not given back (paise). */
  async paidOn(bookingId: string, client: Tx | PrismaService = this.prisma): Promise<number> {
    const [out, back] = await Promise.all([
      client.loyaltyEntry.aggregate({ where: { bookingId, kind: 'SPEND' }, _sum: { valuePaise: true } }),
      client.loyaltyEntry.aggregate({ where: { bookingId, kind: 'RETURN' }, _sum: { valuePaise: true } }),
    ]);
    return Math.max(0, (out._sum.valuePaise ?? 0) - (back._sum.valuePaise ?? 0));
  }

  /** Points spent on a payment and not given back. */
  async pointsOnOrder(orderId: string, client: Tx | PrismaService = this.prisma): Promise<number> {
    const r = await client.loyaltyEntry.aggregate({ where: { orderId, kind: { in: ['SPEND', 'RETURN'] } }, _sum: { points: true } });
    return Math.max(0, -(r._sum.points ?? 0));
  }

  /**
   * How much Fly Points can pay on a payment right now: the share of the booking left, what is due now and the balance,
   * with each point at its own value, oldest first. Also the value of a given number of points.
   */
  async spendRoom(a: { userId: string; bookingId: string; bookingTotalPaise: number; dueNowPaise: number; points?: number }) {
    const [settings, lots, already, acc] = await Promise.all([this.settings(), this.lotsOf(a.userId), this.paidOn(a.bookingId), this.prisma.loyaltyAccount.findUnique({ where: { userId: a.userId } })]);
    const balance = Math.max(0, acc?.points ?? 0);
    const limitPaise = spendLimitPaise({ bookingTotalPaise: a.bookingTotalPaise, alreadyPaise: already, dueNowPaise: a.dueNowPaise, maxShareBps: settings.maxShareBps });
    const max = pointsWithin(lots, limitPaise);
    const ok = max.points >= settings.minRedeemPoints;
    const halfPoints = Math.max(settings.minRedeemPoints, Math.floor(max.points / 2));
    return {
      balance,
      minPoints: settings.minRedeemPoints,
      maxSharePercent: settings.maxShareBps / 100,
      maxPoints: ok ? max.points : 0,
      maxValuePaise: ok ? max.valuePaise : 0,
      halfPoints: ok && halfPoints < max.points ? halfPoints : 0,
      halfValuePaise: ok && halfPoints < max.points ? takeFromLots(lots, halfPoints).valuePaise : 0,
      valuePaise: a.points ? takeFromLots(lots, a.points).valuePaise : undefined,
    };
  }

  /** The value of a number of points for this customer right now (oldest first, each at its own value). */
  async valueOfPoints(userId: string, points: number): Promise<number> {
    return takeFromLots(await this.lotsOf(userId), points).valuePaise;
  }

  // -- earning -----------------------------------------------------------------------

  /** Called when a trip completes. Returns the points awarded (0 on replay or nothing kept). */
  async earnForBooking(bookingId: string): Promise<number> {
    const due = await this.pointsDue(bookingId);
    if (due.points <= 0) return 0;
    try {
      await this.prisma.inTransaction(async (tx) => {
        await this.credit(tx, due.userId, due.points, { kind: 'EARN', reference: `loyalty:earn:${bookingId}`, bookingId, note: `Booking ${due.ref}` });
      });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') return 0; // already awarded
      throw err;
    }
    await this.refreshTier(due.userId);
    return due.points;
  }

  /**
   * A refund after the points were awarded: takes back what the booking no longer earns. The balance may go below zero
   * (then nothing can be spent until later trips cover it), so points cannot be kept by spending them first.
   */
  async reverseAfterRefund(bookingId: string, refundRef: string): Promise<number> {
    const earned = await this.prisma.loyaltyEntry.aggregate({ where: { bookingId, kind: { in: ['EARN', 'REVERSAL'] } }, _sum: { points: true } });
    const held = earned._sum.points ?? 0;
    if (held <= 0) return 0;
    const due = await this.pointsDue(bookingId);
    const back = held - Math.max(0, due.points);
    if (back <= 0) return 0;
    try {
      await this.prisma.inTransaction(async (tx) => {
        const lots = await this.lockLots(tx, due.userId);
        const { used } = takeFromLots(lots, back);
        for (const u of used) await tx.loyaltyEntry.update({ where: { id: u.id }, data: { remaining: { decrement: u.points } } });
        await tx.loyaltyAccount.update({ where: { userId: due.userId }, data: { points: { decrement: back }, lifetimePoints: { decrement: back } } });
        await tx.loyaltyEntry.create({ data: { id: uuid7(), userId: due.userId, kind: 'REVERSAL', points: -back, reference: `loyalty:reverse:${bookingId}:${refundRef}`, bookingId, note: `Refund on booking ${due.ref}`, lots: used as unknown as Prisma.InputJsonValue } });
      });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') return 0;
      throw err;
    }
    await this.refreshTier(due.userId);
    return back;
  }

  /**
   * Points in: a new lot, worth today's point value unless given (points given back keep theirs). A negative balance
   * (after a reversal) is paid off first.
   */
  private async credit(tx: Tx, userId: string, points: number, e: { kind: string; reference: string; bookingId?: string; orderId?: string; note: string; expiresAt?: Date; lifetime?: boolean; paisePer100Points?: number; valuePaise?: number; lots?: unknown }) {
    const settings = await this.settings();
    const before = (await tx.loyaltyAccount.findUnique({ where: { userId } }))?.points ?? 0;
    const remaining = Math.max(0, points - Math.max(0, -before));
    const lifetime = e.lifetime === false ? 0 : points;
    await tx.loyaltyEntry.create({
      data: {
        id: uuid7(),
        userId,
        kind: e.kind,
        points,
        reference: e.reference,
        bookingId: e.bookingId,
        orderId: e.orderId,
        note: e.note,
        remaining,
        expiresAt: e.expiresAt ?? addMonths(new Date(), settings.expiryMonths),
        paisePer100Points: e.paisePer100Points ?? settings.paisePer100Points,
        valuePaise: e.valuePaise,
        lots: e.lots === undefined ? undefined : (e.lots as Prisma.InputJsonValue),
      },
    });
    await tx.loyaltyAccount.upsert({ where: { userId }, create: { userId, points, lifetimePoints: lifetime }, update: { points: { increment: points }, lifetimePoints: { increment: lifetime } } });
  }

  /** The customer's unexpired lots, locked so two spends cannot use the same points. */
  private async lockLots(tx: Tx, userId: string): Promise<Lot[]> {
    await tx.$queryRaw`SELECT id FROM loyalty_entries WHERE "userId" = ${userId}::uuid AND remaining > 0 FOR UPDATE`;
    return this.lotsOf(userId, tx);
  }

  /** Points out of the balance and its lots, oldest expiry first; the guarded decrement stops parallel spends. */
  private async debit(tx: Tx, userId: string, points: number, notEnough: string) {
    const { count } = await tx.loyaltyAccount.updateMany({ where: { userId, points: { gte: points } }, data: { points: { decrement: points } } });
    if (count !== 1) throw new AppError('VALIDATION_FAILED', notEnough);
    const { used, short, valuePaise } = takeFromLots(await this.lockLots(tx, userId), points);
    if (short > 0) throw new AppError('VALIDATION_FAILED', notEnough);
    for (const u of used) await tx.loyaltyEntry.update({ where: { id: u.id }, data: { remaining: { decrement: u.points } } });
    return { used, valuePaise };
  }

  // -- spending (called by payments, inside its transaction) ----------------------------

  /**
   * Pays `points` of a payment, oldest first, each at its own value; refused if they are worth more than the share left
   * on the booking (checked here, with the booking locked, so two payments at once cannot both pass). The value moves from
   * our loyalty expense to the "spent" account: no wallet cash. `expectValuePaise` is what the customer was shown; if the
   * points are now worth something else, nothing is spent. Returns the rupee value paid.
   */
  async spend(tx: Tx, a: { userId: string; points: number; bookingId: string; orderId: string; ref: string; bookingTotalPaise: number; dueNowPaise: number; expectValuePaise?: number }): Promise<number> {
    const settings = await this.settings();
    if (!Number.isInteger(a.points) || a.points < settings.minRedeemPoints) throw new AppError('VALIDATION_FAILED', `Use at least ${settings.minRedeemPoints} Fly Points`);
    await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${a.bookingId}::uuid FOR UPDATE`;
    const limit = spendLimitPaise({ bookingTotalPaise: a.bookingTotalPaise, alreadyPaise: await this.paidOn(a.bookingId, tx), dueNowPaise: a.dueNowPaise, maxShareBps: settings.maxShareBps });
    const { used, valuePaise } = await this.debit(tx, a.userId, a.points, 'You do not have that many Fly Points');
    if (valuePaise < 1) throw new AppError('VALIDATION_FAILED', 'Those Fly Points are worth less than a paise. Use more points.');
    if (valuePaise > limit) throw new AppError('VALIDATION_FAILED', limit > 0 ? `Fly Points can pay up to ${settings.maxShareBps / 100}% of a booking. Use fewer points.` : `Fly Points can pay up to ${settings.maxShareBps / 100}% of a booking, and that is already used`);
    if (a.expectValuePaise !== undefined && valuePaise !== a.expectValuePaise) throw new AppError('CONFLICT', 'Your Fly Points changed. Please reload and try again.');
    // Points can be taken off a payment and put on again: each time is its own entry.
    const n = await tx.loyaltyEntry.count({ where: { orderId: a.orderId, kind: 'SPEND' } });
    const reference = `loyalty:spend:${a.orderId}:${n + 1}`;
    await tx.loyaltyEntry.create({ data: { id: uuid7(), userId: a.userId, kind: 'SPEND', points: -a.points, valuePaise, reference, bookingId: a.bookingId, orderId: a.orderId, note: `Paid ${inr(valuePaise)} of booking ${a.ref}`, lots: used as unknown as Prisma.InputJsonValue } });
    await this.ledger.post({ type: 'LOYALTY_SPEND', reference, description: `Fly Points on booking ${a.ref}`, lines: [{ accountCode: SYSTEM_LOYALTY_EXPENSE, direction: 'DEBIT', amountPaise: valuePaise }, { accountCode: LEDGER_ACCOUNTS.WALLET_SPENT, direction: 'CREDIT', amountPaise: valuePaise }] }, tx);
    return valuePaise;
  }

  /**
   * Gives spent points back (the payment closed unpaid, or that part was refunded): all of what is still out on the order,
   * or as many points as `valuePaise` is worth, latest-expiring first. Each comes back as a lot with the value and expiry it
   * had (at least 30 days left). Never more than was spent; a replay of the same reference returns nothing. Returns the points.
   */
  async giveBack(tx: Tx, a: { orderId: string; valuePaise?: number; reference: string }): Promise<number> {
    const spends = await tx.loyaltyEntry.findMany({ where: { orderId: a.orderId, kind: 'SPEND' }, orderBy: { createdAt: 'asc' } });
    if (!spends.length) return 0;
    if (await tx.loyaltyEntry.findUnique({ where: { reference: a.reference } })) return 0;
    const returns = await tx.loyaltyEntry.findMany({ where: { orderId: a.orderId, kind: 'RETURN' } });
    // What is still out, per original lot.
    const out = new Map<string, UsedLot>();
    for (const s of spends)
      for (const l of (s.lots ?? []) as unknown as UsedLot[]) {
        const prev = out.get(l.id);
        out.set(l.id, { ...l, paisePer100Points: l.paisePer100Points ?? DEFAULT_SETTINGS.paisePer100Points, points: (prev?.points ?? 0) + l.points });
      }
    for (const r of returns)
      for (const l of (r.lots ?? []) as unknown as ReturnedLot[]) {
        const o = out.get(l.from);
        if (o) o.points -= l.points;
      }
    const open = [...out.values()].filter((l) => l.points > 0).sort((x, y) => new Date(y.expiresAt).getTime() - new Date(x.expiresAt).getTime());
    // Rupee value still out on the order, as recorded when it was spent.
    const outPaise = spends.reduce((s, e) => s + (e.valuePaise ?? 0), 0) - returns.reduce((s, e) => s + (e.valuePaise ?? 0), 0);
    // Worked in hundredths of a paise, so points worth less than a paise each come back exactly.
    let budget = a.valuePaise === undefined ? Number.MAX_SAFE_INTEGER : a.valuePaise * 100;
    const giving: Array<{ from: UsedLot; points: number }> = [];
    for (const l of open) {
      const take = Math.min(l.points, Math.floor(budget / l.paisePer100Points));
      if (take <= 0) continue;
      giving.push({ from: l, points: take });
      budget -= take * l.paisePer100Points;
    }
    if (!giving.length) return 0;
    const all = giving.length === open.length && giving.every((g, i) => g.points === open[i]!.points);
    const units = giving.reduce((s, g) => s + g.points * g.from.paisePer100Points, 0);
    // Everything back: exactly what was paid, so the ledger nets to zero. Part of it: rounded down, never more than is out.
    const value = Math.max(0, all ? outPaise : Math.min(outPaise, Math.floor(units / 100)));
    const userId = spends[0]!.userId;
    const bookingId = spends[0]!.bookingId ?? undefined;
    let total = 0;
    let given = 0;
    for (const [i, g] of giving.entries()) {
      const expiresAt = new Date(Math.max(new Date(g.from.expiresAt).getTime(), Date.now() + 30 * DAY));
      // Each entry's share of the value; the last one takes what rounding left over.
      const v = i === giving.length - 1 ? value - given : Math.min(value - given, Math.floor((g.points * g.from.paisePer100Points) / 100));
      given += v;
      await this.credit(tx, userId, g.points, {
        kind: 'RETURN',
        reference: i === 0 ? a.reference : `${a.reference}#${i + 1}`,
        bookingId,
        orderId: a.orderId,
        note: 'Fly Points given back',
        expiresAt,
        lifetime: false,
        paisePer100Points: g.from.paisePer100Points,
        valuePaise: v,
        lots: [{ from: g.from.id, points: g.points, expiresAt: g.from.expiresAt, paisePer100Points: g.from.paisePer100Points }],
      });
      total += g.points;
    }
    if (value > 0)
      await this.ledger.post({ type: 'LOYALTY_RETURN', reference: a.reference, description: 'Fly Points given back', lines: [{ accountCode: LEDGER_ACCOUNTS.WALLET_SPENT, direction: 'DEBIT', amountPaise: value }, { accountCode: SYSTEM_LOYALTY_EXPENSE, direction: 'CREDIT', amountPaise: value }] }, tx);
    return total;
  }

  // -- the old wallet redemption (off unless LOYALTY_WALLET_REDEEM_ENABLED) ----------------

  /** Points become wallet credit. Off by default: wallet credit has no share limit, so it would bypass it. */
  async redeem(userId: string, points: number) {
    const settings = await this.settings();
    if (!this.cfg.LOYALTY_WALLET_REDEEM_ENABLED) throw new AppError('CONFLICT', `Fly Points are now used when you pay for a booking, for up to ${settings.maxShareBps / 100}% of it`);
    const acc = await this.prisma.loyaltyAccount.findUnique({ where: { userId } });
    const issue = redeemIssue(points, acc?.points ?? 0, settings.minRedeemPoints);
    if (issue) throw new AppError('VALIDATION_FAILED', issue);
    const entryId = uuid7();
    let credited = 0;
    await this.prisma.inTransaction(async (tx) => {
      const { used, valuePaise } = await this.debit(tx, userId, points, 'You do not have that many points');
      credited = valuePaise;
      await tx.loyaltyEntry.create({ data: { id: entryId, userId, kind: 'REDEEM', points: -points, valuePaise, reference: `loyalty:redeem:${entryId}`, note: `Redeemed for ${inr(valuePaise)} wallet credit`, lots: used as unknown as Prisma.InputJsonValue } });
      await this.ledger.post(
        {
          type: 'LOYALTY_REDEEM',
          reference: `loyalty:redeem:${entryId}`,
          description: `Loyalty redemption of ${points} points`,
          lines: [
            { accountCode: SYSTEM_LOYALTY_EXPENSE, direction: 'DEBIT', amountPaise: valuePaise },
            { accountCode: userAccount(userId), direction: 'CREDIT', amountPaise: valuePaise },
          ],
        },
        tx,
      );
    });
    return { redeemedPoints: points, walletCreditPaise: credited, ...(await this.summary(userId)) };
  }

  // -- expiry ----------------------------------------------------------------------------

  /** Nightly: lots past their expiry lose what is left of them. */
  async expirePoints(now = new Date(), limit = 5_000): Promise<number> {
    const due = await this.prisma.loyaltyEntry.findMany({ where: { remaining: { gt: 0 }, expiresAt: { lte: now } }, select: { id: true }, take: limit });
    let n = 0;
    for (const { id } of due) {
      const done = await this.prisma.inTransaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM loyalty_entries WHERE id = ${id}::uuid FOR UPDATE`;
        const lot = await tx.loyaltyEntry.findUnique({ where: { id } });
        if (!lot?.remaining || !lot.expiresAt || lot.expiresAt > now) return false;
        const pv = lot.paisePer100Points ?? DEFAULT_SETTINGS.paisePer100Points;
        await tx.loyaltyEntry.update({ where: { id }, data: { remaining: 0 } });
        await tx.loyaltyAccount.update({ where: { userId: lot.userId }, data: { points: { decrement: lot.remaining } } });
        await tx.loyaltyEntry.create({ data: { id: uuid7(), userId: lot.userId, kind: 'EXPIRE', points: -lot.remaining, valuePaise: Math.floor((lot.remaining * pv) / 100), reference: `loyalty:expire:${id}`, note: 'Fly Points expired', lots: [{ id, points: lot.remaining, expiresAt: lot.expiresAt.toISOString(), paisePer100Points: pv }] as unknown as Prisma.InputJsonValue } });
        return true;
      });
      if (done) n++;
    }
    return n;
  }

  /** Once per lot, before it expires (days set in settings): one message per customer with the total and the first date. */
  async remindExpiring(now = new Date()): Promise<number> {
    const settings = await this.settings();
    const lots = await this.prisma.loyaltyEntry.findMany({ where: { remaining: { gt: 0 }, expiryNotifiedAt: null, expiresAt: { gt: now, lte: new Date(now.getTime() + settings.expiryNoticeDays * DAY) } }, take: 5_000 });
    const byUser = new Map<string, typeof lots>();
    for (const l of lots) byUser.set(l.userId, [...(byUser.get(l.userId) ?? []), l]);
    for (const [userId, mine] of byUser) {
      const points = mine.reduce((s, l) => s + (l.remaining ?? 0), 0);
      const on = new Date(Math.min(...mine.map((l) => l.expiresAt!.getTime())));
      const valuePaise = valueOf(mine.map((l) => ({ points: l.remaining ?? 0, paisePer100Points: l.paisePer100Points ?? DEFAULT_SETTINGS.paisePer100Points })));
      const job: NotificationJob = { kind: 'event', event: 'loyalty.points_expiring', userId, data: { points, on: on.toISOString().slice(0, 10), value: inr(valuePaise), sharePercent: settings.maxShareBps / 100 } };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'loyalty.points_expiring', job);
      await this.prisma.loyaltyEntry.updateMany({ where: { id: { in: mine.map((l) => l.id) } }, data: { expiryNotifiedAt: now } });
    }
    return byUser.size;
  }

  // -- tiers -----------------------------------------------------------------------------

  /** Recomputes one customer's tier from their rolling points. Returns the new tier if it changed. */
  async refreshTier(userId: string, now = new Date()): Promise<TierName | undefined> {
    const acc = await this.prisma.loyaltyAccount.findUnique({ where: { userId } });
    if (!acc) return undefined;
    const { tiers } = await this.settings();
    const tier = tierFor(await this.qualifying(userId, now), tiers);
    if (tier === acc.tier) return undefined;
    await this.prisma.loyaltyAccount.update({ where: { userId }, data: { tier, tierSince: now } });
    const up = tiers.findIndex((t) => t.tier === tier) > tiers.findIndex((t) => t.tier === acc.tier);
    if (up) {
      const job: NotificationJob = { kind: 'event', event: 'loyalty.tier_up', userId, data: { tier: tiers.find((t) => t.tier === tier)!.label } };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'loyalty.tier_up', job);
    }
    return tier;
  }

  /** Nightly: promotes, and demotes anyone whose qualifying points have aged out. */
  async recalculateTiers(now = new Date()): Promise<number> {
    const accounts = await this.prisma.loyaltyAccount.findMany({ select: { userId: true }, take: 100_000 });
    let changed = 0;
    for (const a of accounts) if (await this.refreshTier(a.userId, now)) changed++;
    return changed;
  }

  // -- admin -----------------------------------------------------------------------------

  async adjust(actor: AuthUser, userId: string, points: number, note: string) {
    if (!Number.isInteger(points) || points === 0) throw new AppError('VALIDATION_FAILED', 'Points must be a non-zero whole number');
    if (!(await this.prisma.user.findUnique({ where: { id: userId } }))) throw new AppError('NOT_FOUND', 'Customer not found');
    const reference = `loyalty:adjust:${uuid7()}`;
    await this.prisma.inTransaction(async (tx) => {
      if (points < 0) {
        const { used } = await this.debit(tx, userId, -points, 'The customer does not have that many points to remove').catch(() => {
          throw new AppError('CONFLICT', 'The customer does not have that many points to remove');
        });
        await tx.loyaltyEntry.create({ data: { id: uuid7(), userId, kind: 'ADJUST', points, reference, note, lots: used as unknown as Prisma.InputJsonValue } });
      } else {
        await this.credit(tx, userId, points, { kind: 'ADJUST', reference, note });
      }
    });
    await this.audit.record({ actorId: actor.sub, action: 'loyalty.adjust', entityType: 'loyalty_account', entityId: userId, after: { points, note } });
    return this.summary(userId);
  }

  async listAccounts(q: { tier?: string; search?: string }) {
    const where: Prisma.LoyaltyAccountWhereInput = q.tier ? { tier: q.tier } : {};
    const rows = await this.prisma.loyaltyAccount.findMany({ where, orderBy: { points: 'desc' }, take: 200 });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true, phone: true, email: true } });
    const by = new Map(users.map((u) => [u.id, u]));
    const term = q.search?.trim().toLowerCase();
    return rows
      .map((r) => ({ ...r, user: by.get(r.userId) ?? null }))
      .filter((r) => !term || [r.user?.name, r.user?.phone, r.user?.email].some((v) => v?.toLowerCase().includes(term)));
  }

  /** What the outstanding points would cost if all were used, each lot at its own value: the audit finance can run. */
  async liability() {
    const [accounts, sums] = await Promise.all([
      this.prisma.loyaltyAccount.count({ where: { points: { gt: 0 } } }),
      this.prisma.$queryRaw<Array<{ points: bigint | null; value: bigint | null }>>`
        SELECT SUM(remaining) AS points, SUM(remaining * COALESCE("paisePer100Points", 2500)) / 100 AS value
        FROM loyalty_entries WHERE remaining > 0 AND "expiresAt" > now()`,
    ]);
    return { accounts, outstandingPoints: Number(sums[0]?.points ?? 0), outstandingValuePaise: Number(sums[0]?.value ?? 0) };
  }
}
