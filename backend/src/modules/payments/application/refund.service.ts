import { Inject, Injectable, Logger } from '@nestjs/common';
import { Refund } from '@prisma/client';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { LockedCharge, refundMinor } from '../../currency';
import { LedgerService, walletEntries } from '../../wallet';
import { LoyaltyService } from '../../loyalty';
import { GatewayName } from '../domain/gateway';
import { allocateRefund } from '../domain/payment-plan';
import { GatewayRegistry } from '../infrastructure/gateway-registry';

const MAX_ATTEMPTS = 5;

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly outbox: OutboxService,
    private readonly queues: QueueService,
    private readonly policy: PolicyService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly loyalty: LoyaltyService,
  ) {}

  /**
   * Turns "refund X for this booking" into gateway refunds, spread across the
   * booking's captured payments (newest first). Idempotent on `requestRef`:
   * replaying the same request (event redelivery, retry) creates nothing new.
   */
  async request(args: { requestRef: string; bookingId: string; amountPaise: number; reason: string; requestedBy?: string; holdForApproval?: boolean }): Promise<Refund[]> {
    const existing = await this.prisma.refund.findUnique({ where: { requestRef: args.requestRef } });
    if (existing) return this.prisma.refund.findMany({ where: { OR: [{ requestRef: args.requestRef }, { requestRef: { startsWith: `${args.requestRef}#` } }] } });
    if (args.amountPaise <= 0) throw new AppError('VALIDATION_FAILED', 'Refund amount must be positive');

    const created = await this.prisma.inTransaction(async (tx) => {
      const orders = await tx.paymentOrder.findMany({ where: { bookingId: args.bookingId, status: 'CAPTURED' } });
      const pendingByOrder = await tx.refund.groupBy({
        by: ['orderId'],
        where: { bookingId: args.bookingId, status: { in: ['PENDING_APPROVAL', 'REQUESTED', 'PROCESSING'] } },
        _sum: { amountPaise: true },
      });
      const pending = new Map(pendingByOrder.map((p) => [p.orderId, p._sum.amountPaise ?? 0]));
      const { slices, unplacedPaise } = allocateRefund(
        orders.map((o) => ({
          orderId: o.id,
          capturedPaise: o.amountPaise,
          refundedPaise: o.refundedPaise + (pending.get(o.id) ?? 0),
          capturedAt: o.capturedAt ?? o.createdAt,
        })),
        args.amountPaise,
      );
      if (unplacedPaise > 0) {
        this.logger.error(`refund ${args.requestRef}: ${unplacedPaise} paise exceeds what was captured for booking ${args.bookingId}`);
        await this.queues.add(QUEUES.OPS_FALLBACK, 'refund-exceeds-captured', { ...args, unplacedPaise }, { attempts: 1 });
      }
      // An order part-paid from the wallet is refunded to the gateway first, up to what the gateway was actually paid;
      // whatever is left over goes back into the wallet.
      const sent = await tx.refund.findMany({ where: { bookingId: args.bookingId, status: { notIn: ['FAILED', 'REJECTED'] } }, select: { orderId: true, amountPaise: true, walletPaise: true } });
      const gatewaySent = new Map<string, number>();
      for (const r of sent) if (r.orderId) gatewaySent.set(r.orderId, (gatewaySent.get(r.orderId) ?? 0) + r.amountPaise - r.walletPaise);
      const orderOf = new Map(orders.map((o) => [o.id, o]));
      const rows: Refund[] = [];
      for (const [i, s] of slices.entries()) {
        const order = orderOf.get(s.orderId);
        const wallet = ((order?.meta ?? {}) as { wallet?: { appliedPaise: number } }).wallet?.appliedPaise ?? 0;
        const room = Math.max(0, (order?.amountPaise ?? 0) - wallet - (gatewaySent.get(s.orderId) ?? 0));
        const walletPaise = wallet > 0 ? Math.max(0, s.amountPaise - room) : 0;
        gatewaySent.set(s.orderId, (gatewaySent.get(s.orderId) ?? 0) + s.amountPaise - walletPaise);
        rows.push(
          await tx.refund.create({
            data: {
              id: uuid7(),
              requestRef: i === 0 ? args.requestRef : `${args.requestRef}#${i + 1}`,
              orderId: s.orderId,
              bookingId: args.bookingId,
              amountPaise: s.amountPaise,
              walletPaise,
              reason: args.reason,
              requestedBy: args.requestedBy,
              // Above the approval limit: nothing goes to the gateway until a second person approves.
              ...(args.holdForApproval ? { status: 'PENDING_APPROVAL' } : {}),
            },
          }),
        );
      }
      return rows;
    });

    if (!args.holdForApproval) for (const r of created) await this.process(r.id).catch((e) => this.logger.warn(`refund ${r.id} will be retried: ${e.message}`));
    return created;
  }

  /** Sends one refund to the gateway. Safe to call again for a refund that is not finished. */
  async process(refundId: string): Promise<void> {
    const refund = await this.prisma.refund.findUniqueOrThrow({ where: { id: refundId }, include: { order: { include: { attempts: true } } } });
    if (['PROCESSED', 'PROCESSING', 'PENDING_APPROVAL', 'REJECTED'].includes(refund.status)) return;
    if (refund.attempts >= MAX_ATTEMPTS) return;
    // Entirely a wallet refund: no gateway involved, the ledger credit happens as the refund is marked processed.
    const gatewayPaise = refund.amountPaise - refund.walletPaise;
    if (gatewayPaise <= 0) {
      await this.markProcessed(refund.id, `wallet:${refund.id}`);
      return;
    }
    const order = refund.order;
    const attempt = order?.attempts.find((a) => a.status === 'CAPTURED' && a.gatewayPaymentId);
    if (!order || !attempt) {
      await this.fail(refund, 'No captured payment found to refund against', true);
      return;
    }

    // Foreign-currency orders refund in the currency that was charged, at the rate locked when the order was opened.
    const charge = ((order.meta ?? {}) as { charge?: LockedCharge }).charge;
    await this.prisma.refund.update({ where: { id: refund.id }, data: { attempts: { increment: 1 } } });
    try {
      const res = await this.gateways.call(order.gateway as GatewayName, (g, signal) =>
        g.refund(
          { gatewayPaymentId: attempt.gatewayPaymentId!, gatewayOrderId: order.gatewayOrderId, amountPaise: charge ? refundMinor(charge, gatewayPaise) : gatewayPaise, refundId: refund.id, note: refund.reason },
          signal,
        ),
      );
      if (res.status === 'PROCESSED') await this.markProcessed(refund.id, res.gatewayRefundId);
      else await this.prisma.refund.update({ where: { id: refund.id }, data: { status: 'PROCESSING', gatewayRefundId: res.gatewayRefundId } });
    } catch (err) {
      const attempts = refund.attempts + 1;
      this.logger.warn(`refund ${refund.id} attempt ${attempts} failed: ${(err as Error).message}`);
      if (attempts >= MAX_ATTEMPTS) await this.fail(refund, (err as Error).message, true);
      else await this.prisma.refund.update({ where: { id: refund.id }, data: { failureReason: (err as Error).message } });
    }
  }

  /** A refund created against a specific captured payment (e.g. ineligible card), outside the normal allocation. */
  async refundCapturedPayment(orderId: string, amountPaise: number, requestRef: string, reason: string): Promise<void> {
    if (await this.prisma.refund.findUnique({ where: { requestRef } })) return;
    const order = await this.prisma.paymentOrder.findUniqueOrThrow({ where: { id: orderId } });
    const refund = await this.prisma.refund.create({
      data: { id: uuid7(), requestRef, orderId, bookingId: order.bookingId, amountPaise, reason },
    });
    await this.process(refund.id);
  }

  /** The gateway told us (webhook) how a refund ended. */
  async onGatewayRefund(gatewayRefundId: string, status: 'PROCESSED' | 'FAILED' | 'PENDING', reason?: string): Promise<void> {
    const refund = await this.prisma.refund.findFirst({ where: { gatewayRefundId } });
    if (!refund) {
      this.logger.warn(`webhook for unknown refund ${gatewayRefundId}`);
      return;
    }
    if (status === 'PROCESSED') await this.markProcessed(refund.id, gatewayRefundId);
    else if (status === 'FAILED') await this.fail(refund, reason ?? 'gateway reported failure', true);
  }

  /** Retry sweep: refunds that errored or never got sent. */
  async retryPending(now = new Date()): Promise<number> {
    const due = await this.prisma.refund.findMany({
      where: { status: 'REQUESTED', attempts: { lt: MAX_ATTEMPTS }, createdAt: { lt: new Date(now.getTime() - 60_000) } },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    for (const r of due) await this.process(r.id).catch(() => undefined);
    return due.length;
  }

  /**
   * K9: refund by booking reference, for other services (booking, support tooling). The Idempotency-Key makes a retry
   * return the refund it already made instead of making another. Refuses more than is still refundable.
   */
  async requestForBookingRef(args: { bookingRef: string; amountPaise: number; reason: string; idempotencyKey: string; requestedBy?: string }): Promise<{ refundId: string; status: string; refunds: Array<{ refundId: string; amountPaise: number; walletPaise: number; status: string }> }> {
    const booking = await this.prisma.booking.findUnique({ where: { ref: args.bookingRef }, select: { id: true } });
    if (!booking) throw new AppError('BKG_NOT_FOUND');
    const requestRef = `internal:${args.idempotencyKey}`;
    const existing = await this.prisma.refund.findFirst({ where: { OR: [{ requestRef }, { requestRef: { startsWith: `${requestRef}#` } }] }, orderBy: { createdAt: 'asc' } });
    if (!existing) {
      const [captured, refunded] = await Promise.all([
        this.prisma.paymentOrder.aggregate({ where: { bookingId: booking.id, status: 'CAPTURED' }, _sum: { amountPaise: true } }),
        this.prisma.refund.aggregate({ where: { bookingId: booking.id, status: { notIn: ['FAILED', 'REJECTED'] } }, _sum: { amountPaise: true } }),
      ]);
      const refundable = (captured._sum.amountPaise ?? 0) - (refunded._sum.amountPaise ?? 0);
      if (args.amountPaise > refundable) throw new AppError('VALIDATION_FAILED', `Only ${refundable} paise is left to refund on this booking`);
    }
    const rows = await this.request({ requestRef, bookingId: booking.id, amountPaise: args.amountPaise, reason: args.reason, requestedBy: args.requestedBy });
    const fresh = await this.prisma.refund.findMany({ where: { id: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: 'asc' } });
    const first = fresh[0];
    if (!first) throw new AppError('VALIDATION_FAILED', 'Nothing could be refunded on this booking');
    return { refundId: first.id, status: first.status, refunds: fresh.map((r) => ({ refundId: r.id, amountPaise: r.amountPaise, walletPaise: r.walletPaise, status: r.status })) };
  }

  /**
   * Staff-initiated refund (cancellation, goodwill, dispute), full or partial, with a reason. Needs the finance/admin
   * policy and is fully audited. Above REFUND_APPROVAL_LIMIT_PAISE it waits for a second finance/admin to approve.
   */
  async adminRefund(actor: AuthUser, args: { bookingId: string; amountPaise: number; reason: string; idempotencyKey: string }): Promise<Refund[]> {
    this.policy.assert(actor, 'refund');
    const [captured, reserved] = await Promise.all([
      this.prisma.paymentOrder.aggregate({ where: { bookingId: args.bookingId, status: 'CAPTURED' }, _sum: { amountPaise: true } }),
      this.prisma.refund.aggregate({ where: { bookingId: args.bookingId, status: { notIn: ['FAILED', 'REJECTED'] } }, _sum: { amountPaise: true } }),
    ]);
    const refundable = (captured._sum.amountPaise ?? 0) - (reserved._sum.amountPaise ?? 0);
    const replay = await this.prisma.refund.findUnique({ where: { requestRef: `admin:${args.idempotencyKey}` } });
    if (!replay && args.amountPaise > refundable) throw new AppError('VALIDATION_FAILED', `Only INR ${Math.floor(refundable / 100).toLocaleString('en-IN')} is left to refund on this booking`);
    const holdForApproval = args.amountPaise > this.cfg.REFUND_APPROVAL_LIMIT_PAISE;
    const rows = await this.request({ requestRef: `admin:${args.idempotencyKey}`, bookingId: args.bookingId, amountPaise: args.amountPaise, reason: args.reason, requestedBy: actor.sub, holdForApproval });
    await this.audit.record({ actorId: actor.sub, action: holdForApproval ? 'payments.refund.requested' : 'payments.refund.admin', entityType: 'booking', entityId: args.bookingId, after: { amountPaise: args.amountPaise, reason: args.reason, needsApproval: holdForApproval } });
    return rows;
  }

  /** A second finance/admin releases a refund held for approval; the person who asked for it cannot. */
  async approve(actor: AuthUser, refundId: string): Promise<Refund[]> {
    this.policy.assert(actor, 'refund');
    const first = await this.prisma.refund.findUnique({ where: { id: refundId } });
    if (!first || first.status !== 'PENDING_APPROVAL') throw new AppError('CONFLICT', 'This refund is not waiting for approval');
    if (first.requestedBy === actor.sub) throw new AppError('FORBIDDEN', 'A refund must be approved by someone other than the person who requested it');
    const base = first.requestRef.split('#')[0]!;
    const rows = await this.prisma.refund.findMany({ where: { OR: [{ requestRef: base }, { requestRef: { startsWith: `${base}#` } }], status: 'PENDING_APPROVAL' } });
    await this.prisma.refund.updateMany({ where: { id: { in: rows.map((r) => r.id) }, status: 'PENDING_APPROVAL' }, data: { status: 'REQUESTED', approvedBy: actor.sub, approvedAt: new Date() } });
    await this.audit.record({ actorId: actor.sub, action: 'payments.refund.approve', entityType: 'booking', entityId: first.bookingId, after: { refundIds: rows.map((r) => r.id), amountPaise: rows.reduce((s, r) => s + r.amountPaise, 0) } });
    for (const r of rows) await this.process(r.id).catch((e) => this.logger.warn(`refund ${r.id} will be retried: ${e.message}`));
    return this.prisma.refund.findMany({ where: { id: { in: rows.map((r) => r.id) } } });
  }

  async reject(actor: AuthUser, refundId: string, reason: string): Promise<void> {
    this.policy.assert(actor, 'refund');
    const first = await this.prisma.refund.findUnique({ where: { id: refundId } });
    if (!first || first.status !== 'PENDING_APPROVAL') throw new AppError('CONFLICT', 'This refund is not waiting for approval');
    const base = first.requestRef.split('#')[0]!;
    await this.prisma.refund.updateMany({ where: { OR: [{ requestRef: base }, { requestRef: { startsWith: `${base}#` } }], status: 'PENDING_APPROVAL' }, data: { status: 'REJECTED', approvedBy: actor.sub, approvedAt: new Date(), failureReason: reason.slice(0, 500) } });
    await this.audit.record({ actorId: actor.sub, action: 'payments.refund.reject', entityType: 'booking', entityId: first.bookingId, after: { refundId, reason } });
  }

  // -- internals ------------------------------------------------------------

  private async markProcessed(refundId: string, gatewayRefundId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.refund.updateMany({
        where: { id: refundId, status: { not: 'PROCESSED' } },
        data: { status: 'PROCESSED', gatewayRefundId, processedAt: new Date(), failureReason: null },
      });
      if (count === 0) return; // someone else (webhook vs sync response) already finished it
      const refund = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
      if (refund.orderId) await tx.paymentOrder.update({ where: { id: refund.orderId }, data: { refundedPaise: { increment: refund.amountPaise } } });
      const pointsOrder = refund.walletPaise > 0 && refund.orderId ? ((await tx.paymentOrder.findUniqueOrThrow({ where: { id: refund.orderId }, select: { meta: true } })).meta as { points?: unknown } | null)?.points : undefined;
      if (pointsOrder) {
        // The part paid with Fly Points goes back as points, never as wallet cash.
        await this.loyalty.giveBack(tx, { orderId: refund.orderId!, valuePaise: refund.walletPaise, reference: `loyalty:refund:${refund.id}` });
      } else if (refund.walletPaise > 0 && refund.orderId) {
        // Same transaction as the status flip, keyed by the refund: the customer is credited exactly once.
        const order = await tx.paymentOrder.findUniqueOrThrow({ where: { id: refund.orderId }, select: { userId: true } });
        const credit = await this.ledger.post({ type: 'REFUND', reference: `refund-wallet:${refund.id}`, description: 'Refund to wallet', lines: walletEntries.refund(order.userId, refund.walletPaise) }, tx);
        if (!credit.replayed) await this.outbox.publish(tx, { name: 'wallet.credited', payload: { userId: order.userId, amountPaise: refund.walletPaise, reason: 'refund' }, aggregateType: 'user', aggregateId: order.userId });
      }
      await this.outbox.publish(tx, {
        name: 'refund.processed',
        payload: { refundId, bookingId: refund.bookingId, amountPaise: refund.amountPaise, requestRef: refund.requestRef },
        aggregateType: 'booking',
        aggregateId: refund.bookingId,
      });
    });
  }

  private async fail(refund: Refund, reason: string, escalate: boolean): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.refund.updateMany({ where: { id: refund.id, status: { notIn: ['PROCESSED', 'FAILED'] } }, data: { status: 'FAILED', failureReason: reason } });
      if (count === 0) return;
      await this.outbox.publish(tx, {
        name: 'refund.failed',
        payload: { refundId: refund.id, bookingId: refund.bookingId, amountPaise: refund.amountPaise, reason },
        aggregateType: 'booking',
        aggregateId: refund.bookingId,
      });
    });
    if (escalate) await this.queues.add(QUEUES.OPS_FALLBACK, 'refund-failed', { refundId: refund.id, bookingId: refund.bookingId, amountPaise: refund.amountPaise, reason }, { attempts: 1 });
  }
}
