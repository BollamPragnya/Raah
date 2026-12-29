import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { scopeWhere } from '../../../common/tenant/tenant-scope';
import { toCsv } from '../../../common/format/csv';
import { AuditService } from '../../../common/audit/audit.service';
import { SYSTEM_ACTOR_ID } from '../../../common/audit/system-actor';
import { AppError } from '../../../common/errors/app-error';
import { canAdvance, partialCancelAdjustment, type CommissionBasis, type CommissionLifecycle } from '../domain/commission';
import { Earnings } from '../domain/finance';
import { adjustForRefund } from '../domain/partner-pricing';
import { LedgerService } from './ledger.service';

export interface CommissionInput {
  tenantId: string;
  bookingId: string;
  service: string;
  basePaise: number;
  sellingPaise: number;
  commissionBps: number;
  markupShareBps: number;
  earnings: Earnings;
  /** The rule the commission was worked out from, frozen on the booking. */
  rule?: { ruleId: string | null; kind: 'PERCENT' | 'FIXED'; fixedPaise: number | null; basis: CommissionBasis; eligiblePaise: number; settlementDelayDays: number | null };
}

const DAY = 86_400_000;

/** What each tenant booking earns: recorded at sale, credited when the trip completes, taken back if it is cancelled. */
@Injectable()
export class EarningsService {
  private readonly logger = new Logger(EarningsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  async record(tx: Tx, c: CommissionInput) {
    const row = await tx.bookingCommission.create({
      data: {
        id: uuid7(), bookingId: c.bookingId, tenantId: c.tenantId, service: c.service, basePaise: c.basePaise, sellingPaise: c.sellingPaise, markupPaise: c.earnings.markupPaise, commissionBps: c.commissionBps, markupShareBps: c.markupShareBps,
        commissionPaise: c.earnings.commissionPaise, markupSharePaise: c.earnings.markupSharePaise, earningPaise: c.earnings.earningPaise,
        ruleId: c.rule?.ruleId ?? null, ruleKind: c.rule?.kind ?? 'PERCENT', fixedPaise: c.rule?.fixedPaise ?? null, basis: c.rule?.basis ?? 'PARTNER_PRICE', eligiblePaise: c.rule?.eligiblePaise ?? c.basePaise, settlementDelayDays: c.rule?.settlementDelayDays ?? null,
        lifecycle: 'PAYMENT_PENDING',
      },
    });
    await tx.commissionEvent.createMany({ data: [{ id: uuid7(), commissionId: row.id, bookingId: c.bookingId, tenantId: c.tenantId, lifecycle: 'BOOKING_CREATED' }, { id: uuid7(), commissionId: row.id, bookingId: c.bookingId, tenantId: c.tenantId, lifecycle: 'PAYMENT_PENDING' }] });
    return row;
  }

  /**
   * Moves a commission forward in its lifecycle and writes the history line, in the caller's transaction. A move that
   * is not forward (a replayed or late event) is ignored. Returns whether it moved.
   */
  private async advance(tx: Tx, c: { id: string; bookingId: string; tenantId: string; lifecycle: string }, to: CommissionLifecycle, note?: string, by?: string): Promise<boolean> {
    if (!canAdvance(c.lifecycle as CommissionLifecycle, to)) return false;
    const { count } = await tx.bookingCommission.updateMany({ where: { id: c.id, tenantId: c.tenantId, lifecycle: c.lifecycle }, data: { lifecycle: to } });
    if (count !== 1) return false;
    await tx.commissionEvent.create({ data: { id: uuid7(), commissionId: c.id, bookingId: c.bookingId, tenantId: c.tenantId, lifecycle: to, note, createdBy: by } });
    c.lifecycle = to;
    return true;
  }

  /** The customer has paid enough to confirm the booking. */
  @OnDomainEvent('booking.confirmed')
  async onConfirmed(e: DomainEvent<'booking.confirmed'>): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const c = await tx.bookingCommission.findUnique({ where: { bookingId: e.payload.bookingId } });
      if (c) await this.advance(tx, c, 'PAYMENT_CONFIRMED');
    });
  }

  /** Earned commissions whose settlement delay has passed become available. Run on a schedule; safe to repeat. */
  async release(now = new Date()): Promise<number> {
    const due = await this.prisma.bookingCommission.findMany({ where: { lifecycle: 'COMMISSION_PENDING', availableAt: { lte: now } }, take: 500 });
    let moved = 0;
    for (const c of due) moved += await this.prisma.inTransaction(async (tx) => ((await this.advance(tx, c, 'COMMISSION_AVAILABLE', 'Settlement delay passed')) ? 1 : 0));
    return moved;
  }

  /** The trip is over: the earnings become the tenant's. Retried or replayed events change nothing the second time. */
  @OnDomainEvent('booking.completed')
  async onCompleted(e: DomainEvent<'booking.completed'>): Promise<void> {
    await this.earn(e.payload.bookingId);
  }

  @OnDomainEvent('booking.cancelled')
  async onCancelled(e: DomainEvent<'booking.cancelled'>): Promise<void> {
    if (e.payload.scope === 'whole') await this.cancelled(e.payload.bookingId, e.payload.refundPaise);
    else await this.partialCancel(e.payload);
  }

  @OnDomainEvent('booking.expired')
  async onExpired(e: DomainEvent<'booking.expired'>): Promise<void> {
    await this.reverse(e.payload.bookingId);
  }

  async earn(bookingId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const c = await tx.bookingCommission.findUnique({ where: { bookingId } });
      if (!c || c.status !== 'PENDING') return;
      // Part of the booking may already have been cancelled: only what is left is earned.
      const net = c.earningPaise + c.adjustmentPaise;
      const delay = c.settlementDelayDays ?? 0;
      const now = new Date();
      if (net > 0) await this.ledger.post({ tenantId: c.tenantId, type: 'EARNING', amountPaise: net, reference: `earn:${bookingId}`, bookingId, note: 'Booking completed' }, tx);
      await tx.bookingCommission.update({ where: { id: c.id, tenantId: c.tenantId }, data: { status: 'EARNED', earnedAt: now, availableAt: new Date(now.getTime() + delay * DAY) } });
      await this.advance(tx, c, 'TRIP_COMPLETED');
      await this.advance(tx, c, delay > 0 ? 'COMMISSION_PENDING' : 'COMMISSION_AVAILABLE', delay > 0 ? `Available in ${delay} days` : undefined);
    });
  }

  /**
   * A whole booking was cancelled. A lead-based partner keeps (and AnytymFly keeps) a share of the margin matching the
   * share of the payment that was NOT refunded (a cancellation charge); a full refund gives it all up. Every other
   * model reverses the whole commission, as before.
   */
  async cancelled(bookingId: string, refundPaise: number): Promise<void> {
    const bd = await this.prisma.bookingPricingBreakdown.findUnique({ where: { bookingId } });
    if (!bd) return this.reverse(bookingId);
    const [c, booking] = await Promise.all([this.prisma.bookingCommission.findUnique({ where: { bookingId } }), this.prisma.booking.findUnique({ where: { id: bookingId }, select: { paidPaise: true } })]);
    if (!c || c.status === 'REVERSED' || !booking) return;
    const adj = adjustForRefund({ partnerMarginPaise: c.earningPaise + c.adjustmentPaise, anytymflyMarginPaise: bd.anytymflyMarkupPaise, paidPaise: booking.paidPaise, refundPaise });
    if (adj.retainedBps === 0) return this.reverse(bookingId);

    await this.prisma.inTransaction(async (tx) => {
      const fresh = await tx.bookingCommission.findUnique({ where: { bookingId } });
      if (!fresh || fresh.status === 'REVERSED') return;
      if (await tx.bookingPricingAdjustment.findFirst({ where: { bookingId, kind: 'CANCELLATION' }, select: { id: true } })) return; // a replayed event
      await tx.bookingPricingAdjustment.create({ data: { id: uuid7(), bookingId, tenantId: fresh.tenantId, kind: 'CANCELLATION', refundPaise, retainedBps: adj.retainedBps, partnerDeltaPaise: adj.partnerDeltaPaise, anytymflyDeltaPaise: adj.anytymflyDeltaPaise, note: 'Cancelled with a partial refund' } });
      if (fresh.status === 'PENDING') {
        // The trip will not happen, so the share kept is earned now rather than on completion.
        if (adj.partnerKeepPaise > 0) await this.ledger.post({ tenantId: fresh.tenantId, type: 'EARNING', amountPaise: adj.partnerKeepPaise, reference: `earn-cancel:${bookingId}`, bookingId, note: 'Cancellation charge kept' }, tx);
        await tx.bookingCommission.update({ where: { id: fresh.id, tenantId: fresh.tenantId }, data: { status: 'EARNED', earnedAt: new Date(), availableAt: new Date(Date.now() + (fresh.settlementDelayDays ?? 0) * DAY), adjustmentPaise: fresh.adjustmentPaise + adj.partnerDeltaPaise } });
      } else {
        if (adj.partnerDeltaPaise < 0) await this.ledger.post({ tenantId: fresh.tenantId, type: 'CLAWBACK', amountPaise: adj.partnerDeltaPaise, reference: `claw-partial:${bookingId}`, bookingId, note: 'Part of the booking was refunded', allowOverdraw: true }, tx);
        await tx.bookingCommission.update({ where: { id: fresh.id, tenantId: fresh.tenantId }, data: { adjustmentPaise: fresh.adjustmentPaise + adj.partnerDeltaPaise } });
      }
      await this.advance(tx, fresh, 'CANCELLED', 'Cancelled with a cancellation charge kept');
    });
  }

  async reverse(bookingId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const c = await tx.bookingCommission.findUnique({ where: { bookingId } });
      if (!c || c.status === 'REVERSED') return;
      // Whatever a partial cancellation already took back is not taken twice.
      const net = c.earningPaise + c.adjustmentPaise;
      if (c.status === 'EARNED' && net > 0) await this.ledger.post({ tenantId: c.tenantId, type: 'CLAWBACK', amountPaise: -net, reference: `claw:${bookingId}`, bookingId, note: 'Booking cancelled after earnings were credited', allowOverdraw: true }, tx);
      await tx.bookingCommission.update({ where: { id: c.id, tenantId: c.tenantId }, data: { status: 'REVERSED', reversedAt: new Date() } });
      // Money that was credited is REVERSED; a commission that was never credited is simply CANCELLED.
      await this.advance(tx, c, c.status === 'EARNED' ? 'REVERSED' : 'CANCELLED');
      this.logger.log(`reversed commission for booking ${bookingId}`);
    });
  }

  /**
   * One traveller (or one item) was cancelled. The commission given up is the commission of that part x the share of it
   * refunded, measured on the booking's real line values; a cancellation fee the business keeps keeps its commission.
   * Nothing recorded earlier is edited: the take-back is a new adjustment row and, if the money was already credited, a
   * new ledger entry. Replaying the event changes nothing.
   */
  async partialCancel(p: DomainEvent<'booking.cancelled'>['payload']): Promise<void> {
    if (p.bookingValuePaise === undefined || p.cancelledValuePaise === undefined || p.seq === undefined) {
      this.logger.warn(`partial cancellation of ${p.ref} carries no values; commission unchanged`);
      return;
    }
    await this.prisma.inTransaction(async (tx) => {
      // Two deliveries of the same event queue up on the commission row; the second then finds the first's adjustment.
      await tx.$executeRaw`SELECT 1 FROM booking_commissions WHERE "bookingId" = ${p.bookingId}::uuid FOR UPDATE`;
      const c = await tx.bookingCommission.findUnique({ where: { bookingId: p.bookingId } });
      if (!c || c.status === 'REVERSED') return;
      const reference = `partial:${p.bookingId}:${p.seq}`;
      if (await tx.commissionAdjustment.findUnique({ where: { reference }, select: { id: true } })) return;
      const paidSlice = p.paidSlicePaise ?? 0;
      const r = partialCancelAdjustment({ earningPaise: c.earningPaise, priorAdjustmentPaise: c.adjustmentPaise, bookingValuePaise: p.bookingValuePaise!, cancelledValuePaise: p.cancelledValuePaise!, paidSlicePaise: paidSlice, refundPaise: p.refundPaise });
      const cumulative = c.adjustmentPaise + r.deltaPaise;
      await tx.commissionAdjustment.create({
        data: { id: uuid7(), commissionId: c.id, bookingId: c.bookingId, tenantId: c.tenantId, kind: p.scope === 'traveller' ? 'TRAVELLER_CANCEL' : 'ITEM_CANCEL', travellerId: p.travellerId, itemId: p.itemId, reference, bookingValuePaise: p.bookingValuePaise!, cancelledValuePaise: p.cancelledValuePaise!, paidSlicePaise: paidSlice, refundPaise: p.refundPaise, feePaise: p.feePaise ?? Math.max(paidSlice - p.refundPaise, 0), valueBps: r.valueBps, refundedBps: r.refundedBps, deltaPaise: r.deltaPaise, cumulativePaise: cumulative, note: p.reason },
      });
      const bd = await tx.bookingPricingBreakdown.findUnique({ where: { bookingId: p.bookingId } });
      if (bd) {
        const anytymflyDelta = -Math.round((bd.anytymflyMarkupPaise * r.valueBps * r.refundedBps) / 1e8);
        await tx.bookingPricingAdjustment.create({ data: { id: uuid7(), bookingId: p.bookingId, tenantId: c.tenantId, kind: p.scope === 'traveller' ? 'TRAVELLER_CANCEL' : 'ITEM_CANCEL', refundPaise: p.refundPaise, retainedBps: 10_000 - r.refundedBps, partnerDeltaPaise: r.deltaPaise, anytymflyDeltaPaise: anytymflyDelta, note: p.reason } });
      }
      if (r.deltaPaise < 0 && c.status === 'EARNED') {
        await this.ledger.post({ tenantId: c.tenantId, type: 'CLAWBACK', amountPaise: r.deltaPaise, reference: `claw-partial:${p.bookingId}:${p.seq}`, bookingId: p.bookingId, note: 'Part of the booking was cancelled', allowOverdraw: true }, tx);
      }
      await tx.bookingCommission.update({ where: { id: c.id, tenantId: c.tenantId }, data: { adjustmentPaise: cumulative } });

      // The last traveller left: the trip will not happen, so what is left (cancellation fees kept) is earned now.
      const booking = await tx.booking.findUnique({ where: { id: p.bookingId }, select: { status: true } });
      if (booking?.status === 'CANCELLED' && c.status === 'PENDING') {
        const net = c.earningPaise + cumulative;
        const now = new Date();
        if (net > 0) await this.ledger.post({ tenantId: c.tenantId, type: 'EARNING', amountPaise: net, reference: `earn-cancel:${p.bookingId}`, bookingId: p.bookingId, note: 'Cancellation charges kept' }, tx);
        await tx.bookingCommission.update({ where: { id: c.id, tenantId: c.tenantId }, data: net > 0 ? { status: 'EARNED', earnedAt: now, availableAt: new Date(now.getTime() + (c.settlementDelayDays ?? 0) * DAY) } : { status: 'REVERSED', reversedAt: now } });
        await this.advance(tx, c, 'CANCELLED', 'Every traveller cancelled');
      }
      await this.audit.record({ actorId: SYSTEM_ACTOR_ID, action: 'tenant.commission.partial_cancel', entityType: 'BookingCommission', entityId: c.id, after: { bookingId: p.bookingId, deltaPaise: r.deltaPaise, valueBps: r.valueBps, refundedBps: r.refundedBps } }, tx);
    });
  }

  /** A commission's full history: lifecycle steps and every adjustment. For the business (its own bookings only) and for staff. */
  async history(bookingId: string, tenantId?: string) {
    const c = await this.prisma.bookingCommission.findFirst({ where: { bookingId, ...(tenantId ? { tenantId } : {}) } });
    if (!c) throw new AppError('NOT_FOUND', 'Commission not found');
    const [events, adjustments] = await Promise.all([
      this.prisma.commissionEvent.findMany({ where: { commissionId: c.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.commissionAdjustment.findMany({ where: { commissionId: c.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    return { commission: c, netPaise: c.earningPaise + c.adjustmentPaise, events, adjustments };
  }

  /** The business's view of a commission's history, limited to bookings the caller may see. */
  async historyFor(t: TenantContext, bookingId: string) {
    const visible = await this.prisma.booking.findFirst({ where: { id: bookingId, ...(scopeWhere(t, 'createdBy') as Prisma.BookingWhereInput) }, select: { id: true } });
    if (!visible) throw new AppError('NOT_FOUND', 'Commission not found');
    return this.history(bookingId, t.tenantId);
  }

  // -- reading ---------------------------------------------------------------------------------------------

  /** The tenant's commission lines, limited to what the caller may see (branch / own bookings). */
  async list(t: TenantContext, q: { status?: string; page?: number; pageSize?: number }) {
    const pageSize = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
    const skip = (Math.max(q.page ?? 1, 1) - 1) * pageSize;
    const where = await this.visible(t, q.status);
    const [rows, total] = await Promise.all([this.prisma.bookingCommission.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: pageSize }), this.prisma.bookingCommission.count({ where })]);
    const refs = await this.prisma.booking.findMany({ where: { id: { in: rows.map((r) => r.bookingId) }, tenantId: t.tenantId }, select: { id: true, ref: true } });
    return { items: rows.map((r) => ({ ...r, bookingRef: refs.find((b) => b.id === r.bookingId)?.ref ?? null })), total, page: skip / pageSize + 1, pageSize };
  }

  /** CSV of the caller's commission lines (same limits as the list). Recorded in the audit log. */
  async exportCsv(t: TenantContext): Promise<string> {
    const where = await this.visible(t);
    const rows = await this.prisma.bookingCommission.findMany({ where, orderBy: { createdAt: 'desc' }, take: 5000 });
    const refs = await this.prisma.booking.findMany({ where: { id: { in: rows.map((r) => r.bookingId) }, tenantId: t.tenantId }, select: { id: true, ref: true } });
    await this.audit.record({ actorId: t.userId, action: 'tenant.commission.export', entityType: 'Tenant', entityId: t.tenantId, after: { rows: rows.length } });
    return toCsv(rows.map((r) => ({ ...r, bookingRef: refs.find((b) => b.id === r.bookingId)?.ref ?? '' })) as unknown as Array<Record<string, unknown>>, [
      { key: 'createdAt', header: 'Created' }, { key: 'bookingRef', header: 'Booking' }, { key: 'service', header: 'Service' }, { key: 'basePaise', header: 'AnytymFly price (paise)' },
      { key: 'sellingPaise', header: 'Sold for (paise)' }, { key: 'commissionPaise', header: 'Commission (paise)' }, { key: 'markupPaise', header: 'Markup (paise)' },
      { key: 'markupSharePaise', header: 'Markup share (paise)' }, { key: 'earningPaise', header: 'You earn (paise)' }, { key: 'status', header: 'Status' },
    ]);
  }

  async summary(t: TenantContext) {
    const where = await this.visible(t);
    const rows = await this.prisma.bookingCommission.groupBy({ by: ['status'], where, _sum: { earningPaise: true, commissionPaise: true, markupPaise: true, markupSharePaise: true }, _count: { _all: true } });
    const by = (s: string) => rows.find((r) => r.status === s);
    const sum = (s: string, k: 'earningPaise' | 'commissionPaise' | 'markupPaise' | 'markupSharePaise') => by(s)?._sum[k] ?? 0;
    return {
      earnedPaise: sum('EARNED', 'earningPaise'),
      pendingPaise: sum('PENDING', 'earningPaise'),
      commissionEarnedPaise: sum('EARNED', 'commissionPaise'),
      markupEarnedPaise: sum('EARNED', 'markupPaise') - sum('EARNED', 'markupSharePaise'),
      bookings: rows.reduce((n, r) => n + r._count._all, 0),
    };
  }

  /** Commission rows follow the visibility of their booking: branch limits and "only my own sales" for agents. */
  private async visible(t: TenantContext, status?: string): Promise<Prisma.BookingCommissionWhereInput> {
    const where: Prisma.BookingCommissionWhereInput = { tenantId: t.tenantId, ...(status ? { status } : {}) };
    const scope = scopeWhere(t, 'createdBy');
    if (!('branchId' in scope) && !('createdBy' in scope)) return where;
    const ids = await this.prisma.booking.findMany({ where: scope as Prisma.BookingWhereInput, select: { id: true }, take: 50_000 });
    return { ...where, bookingId: { in: ids.map((b) => b.id) } };
  }
}
