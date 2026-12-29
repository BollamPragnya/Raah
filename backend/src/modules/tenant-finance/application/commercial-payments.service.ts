import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CommercialPayment, Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { AuditService } from '../../../common/audit/audit.service';
import { SYSTEM_ACTOR_ID } from '../../../common/audit/system-actor';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { GatewayRegistry, WebhookService, type GatewayPayment, type ParsedWebhook, type WebhookSink } from '../../payments';
import { COMMERCIAL_PAYMENT_TYPES, paymentTypeForInvoice, splitInclusive, taxOn, type CommercialPaymentType } from '../domain/finance';
import { FranchiseService } from './franchise.service';
import { SubscriptionsService } from './subscriptions.service';

const MIN = 60_000;
const ORDER_LIFETIME_MS = 60 * MIN;

export interface OrderRequest {
  type: CommercialPaymentType;
  /** The installment (joining fee) or invoice being paid. Not needed for the security deposit. */
  targetId?: string;
}

interface Target {
  type: CommercialPaymentType;
  amountPaise: number;
  targetType: 'INSTALLMENT' | 'DEPOSIT' | 'INVOICE';
  targetId: string | null;
  invoiceId: string | null;
  description: string;
}

/** What a client may see of a payment. Gateway internals stay on the server. */
const view = (p: CommercialPayment) => ({
  id: p.id, tenantId: p.tenantId, type: p.type, direction: p.direction, method: p.method, status: p.status, amountPaise: p.amountPaise, currency: p.currency,
  reference: p.reference, gateway: p.gateway, failureReason: p.failureReason, targetType: p.targetType, targetId: p.targetId, invoiceId: p.invoiceId, refundOfId: p.refundOfId, note: p.note,
  paidAt: p.paidAt, createdAt: p.createdAt,
});

/**
 * Online (and recorded) payment of commercial fees: franchise joining fee and security deposit, white-label setup and
 * subscription invoices, renewals and additional service fees. The amount is always worked out on the server from the
 * invoice or schedule, a payment only counts once the gateway itself confirms it (client callback or signed webhook,
 * never the browser's say-so), and each gateway payment settles its target exactly once.
 * Payment records live in commercial_payments, apart from the accounting ledger.
 */
@Injectable()
export class CommercialPaymentsService implements OnModuleInit, WebhookSink {
  private readonly logger = new Logger(CommercialPaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gateways: GatewayRegistry,
    private readonly webhooks: WebhookService,
    private readonly franchise: FranchiseService,
    private readonly subs: SubscriptionsService,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.webhooks.registerSink(this);
  }

  // -- creating an order ------------------------------------------------------------------------------

  /** What is being paid and how much, decided from our own records. */
  private async target(tenantId: string, req: OrderRequest): Promise<Target> {
    if (!(COMMERCIAL_PAYMENT_TYPES as readonly string[]).includes(req.type)) throw new AppError('VALIDATION_FAILED', 'Unknown payment type');
    if (req.type === 'FRANCHISE_JOINING_FEE') {
      if (!req.targetId) throw new AppError('VALIDATION_FAILED', 'Choose the payment to make');
      await this.franchise.ensure(tenantId);
      const inst = await this.prisma.franchiseFeeInstallment.findFirst({ where: { id: req.targetId, tenantId } });
      if (!inst) throw new AppError('NOT_FOUND', 'Payment not found');
      if (inst.status !== 'PENDING') throw new AppError('CONFLICT', `This payment is already ${inst.status.toLowerCase()}`);
      return { type: req.type, amountPaise: inst.amountPaise, targetType: 'INSTALLMENT', targetId: inst.id, invoiceId: null, description: `Franchise joining fee, payment ${inst.seq}` };
    }
    if (req.type === 'FRANCHISE_SECURITY_DEPOSIT') {
      const profile = await this.franchise.ensure(tenantId);
      const owed = profile.depositPaise - (await this.franchise.depositBalance(tenantId));
      if (owed <= 0) throw new AppError('CONFLICT', 'There is no security deposit due');
      return { type: req.type, amountPaise: owed, targetType: 'DEPOSIT', targetId: null, invoiceId: null, description: 'Franchise security deposit' };
    }
    if (!req.targetId) throw new AppError('VALIDATION_FAILED', 'Choose the invoice to pay');
    const inv = await this.prisma.tenantInvoice.findFirst({ where: { id: req.targetId, tenantId } });
    if (!inv) throw new AppError('NOT_FOUND', 'Invoice not found');
    if (inv.status !== 'ISSUED') throw new AppError('CONFLICT', inv.status === 'PAID' ? 'This invoice is already paid' : 'This invoice is void');
    const sub = inv.subscriptionId ? await this.prisma.tenantSubscription.findUnique({ where: { id: inv.subscriptionId }, select: { status: true } }) : null;
    const type = paymentTypeForInvoice(inv.kind, sub?.status === 'PENDING' || sub?.status === 'TRIALING');
    if (!type || type !== req.type) throw new AppError('VALIDATION_FAILED', `This invoice is paid as ${type ?? 'a different payment type'}`);
    return { type, amountPaise: inv.totalPaise, targetType: 'INVOICE', targetId: inv.id, invoiceId: inv.id, description: `Invoice ${inv.number}` };
  }

  /**
   * Opens a payment at the gateway. The amount comes from our records, never from the request. Asking again for the
   * same thing while an order is open (or repeating an Idempotency-Key) returns that order instead of opening another.
   */
  async createOrder(by: { userId: string; tenantId: string }, req: OrderRequest, idempotencyKey?: string) {
    const t = await this.target(by.tenantId, req);
    const key = idempotencyKey ? `order:${by.tenantId}:${idempotencyKey.slice(0, 100)}` : undefined;
    if (key) {
      const same = await this.prisma.commercialPayment.findUnique({ where: { idempotencyKey: key } });
      if (same) return this.orderView(same, t);
    }
    const open = await this.prisma.commercialPayment.findFirst({
      where: { tenantId: by.tenantId, type: t.type, direction: 'IN', method: 'GATEWAY', targetType: t.targetType, targetId: t.targetId, status: 'PENDING', amountPaise: t.amountPaise, expiresAt: { gt: new Date() }, gatewayOrderId: { not: null } },
      orderBy: { createdAt: 'desc' },
    });
    if (open?.checkout) return this.orderView(open, t);

    const id = uuid7();
    try {
      await this.prisma.commercialPayment.create({ data: { id, tenantId: by.tenantId, type: t.type, method: 'GATEWAY', status: 'CREATED', amountPaise: t.amountPaise, idempotencyKey: key, targetType: t.targetType, targetId: t.targetId, invoiceId: t.invoiceId, createdBy: by.userId } });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002' && key) return this.orderView(await this.prisma.commercialPayment.findUniqueOrThrow({ where: { idempotencyKey: key } }), t);
      throw err;
    }

    let lastError: unknown;
    for (const gw of this.gateways.creationOrder()) {
      try {
        const order = await this.gateways.call(gw.name, (g, signal) => g.createOrder({ amountPaise: t.amountPaise, currency: 'INR', receipt: id, notes: { paymentId: id, tenantId: by.tenantId, type: t.type } }, signal));
        const row = await this.prisma.commercialPayment.update({ where: { id }, data: { status: 'PENDING', gateway: gw.name, gatewayOrderId: order.gatewayOrderId, checkout: order.checkout as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + ORDER_LIFETIME_MS) } });
        await this.audit.record({ actorId: by.userId, action: 'commercial.payment.order', entityType: 'CommercialPayment', entityId: id, after: { type: t.type, amountPaise: t.amountPaise, gateway: gw.name } });
        return this.orderView(row, t);
      } catch (err) {
        lastError = err;
        this.logger.warn(`create order on ${gw.name} failed: ${(err as Error).message}`);
      }
    }
    await this.prisma.commercialPayment.update({ where: { id }, data: { status: 'FAILED', failureReason: 'Could not open the payment at the gateway' } });
    throw lastError instanceof AppError ? lastError : new AppError('SERVICE_UNAVAILABLE', 'The payment gateway is not available right now. Try again in a moment.');
  }

  private orderView(p: CommercialPayment, t: Target) {
    return { paymentId: p.id, type: p.type, amountPaise: p.amountPaise, currency: p.currency, description: t.description, gateway: p.gateway, gatewayOrderId: p.gatewayOrderId, checkout: p.checkout, environment: this.cfg.CASHFREE_ENV === 'production' ? 'production' : 'sandbox', status: p.status };
  }

  // -- confirming a payment ---------------------------------------------------------------------------

  /**
   * The browser came back from checkout. Its word is not enough: the signature is checked, then the gateway is asked
   * for the payment itself, and only a captured payment for exactly this order and amount settles anything.
   */
  async verify(tenantId: string, paymentId: string, input: { gatewayPaymentId?: string; signature?: string }) {
    const row = await this.prisma.commercialPayment.findFirst({ where: { id: paymentId, tenantId, method: 'GATEWAY', direction: 'IN' } });
    if (!row || !row.gateway || !row.gatewayOrderId) throw new AppError('NOT_FOUND', 'Payment not found');
    if (row.status === 'SUCCEEDED') return view(row);
    const gw = this.gateways.get(row.gateway);
    if (!input.gatewayPaymentId && gw.name !== 'cashfree') throw new AppError('VALIDATION_FAILED', 'gatewayPaymentId is required');
    const ref = { gatewayOrderId: row.gatewayOrderId, gatewayPaymentId: input.gatewayPaymentId ?? '', signature: input.signature };
    if (!gw.verifySignature(ref)) throw new AppError('PAY_SIGNATURE_INVALID', 'The payment could not be verified');
    const gp = await this.gateways.call(gw.name, (g, signal) => g.fetchPayment(ref, signal));
    if (gp.gatewayOrderId !== row.gatewayOrderId) throw new AppError('PAY_SIGNATURE_INVALID', 'That payment belongs to a different order');
    if (gp.status === 'CAPTURED') return view(await this.capture(row.id, gp));
    if (gp.status === 'FAILED') return view(await this.recordFailure(row.id, gp));
    return view(row); // still in progress: the webhook finishes the job
  }

  /**
   * The one capture path (client verify and webhook both end here). Idempotent: the row is locked, a settled payment
   * is returned as is, and a gateway payment id can be attached to one row only (unique index).
   */
  async capture(paymentId: string, gp: GatewayPayment): Promise<CommercialPayment> {
    return this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM commercial_payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const row = await tx.commercialPayment.findUniqueOrThrow({ where: { id: paymentId } });
      if (row.status === 'SUCCEEDED' || row.status === 'REFUNDED') return row;
      if (row.direction !== 'IN' || row.gatewayOrderId !== gp.gatewayOrderId) throw new AppError('PAY_SIGNATURE_INVALID', 'Payment does not match the order');
      if (gp.status !== 'CAPTURED') throw new AppError('CONFLICT', 'The payment has not been captured');
      if (gp.amountPaise !== row.amountPaise || (gp.currency && gp.currency !== row.currency)) {
        // Money moved but not the amount we asked for: nothing is settled, finance reviews it (and refunds if needed).
        const bad = await tx.commercialPayment.update({ where: { id: row.id }, data: { status: 'FAILED', gatewayPaymentId: gp.gatewayPaymentId, failureReason: `MISMATCH: captured ${gp.amountPaise} ${gp.currency ?? 'INR'}, expected ${row.amountPaise} ${row.currency}` } });
        this.logger.error(`commercial payment ${row.id}: ${bad.failureReason}`);
        return bad;
      }
      const done = await tx.commercialPayment.update({ where: { id: row.id }, data: { status: 'SUCCEEDED', gatewayPaymentId: gp.gatewayPaymentId, paidAt: new Date(), failureReason: null } });
      await this.settle(tx, done);
      await this.audit.record({ actorId: SYSTEM_ACTOR_ID, action: 'commercial.payment.captured', entityType: 'CommercialPayment', entityId: done.id, after: { type: done.type, amountPaise: done.amountPaise, gateway: done.gateway } }, tx);
      return done;
    });
  }

  async recordFailure(paymentId: string, gp: GatewayPayment): Promise<CommercialPayment> {
    // A later successful attempt on the same order still settles it: only a payment that has not succeeded is marked failed.
    const { count } = await this.prisma.commercialPayment.updateMany({ where: { id: paymentId, status: { in: ['CREATED', 'PENDING'] } }, data: { status: 'FAILED', failureReason: (gp.failureReason ?? 'Payment failed').slice(0, 300), gatewayPaymentId: null } });
    if (count === 1) await this.audit.record({ actorId: SYSTEM_ACTOR_ID, action: 'commercial.payment.failed', entityType: 'CommercialPayment', entityId: paymentId, after: { reason: gp.failureReason } });
    return this.prisma.commercialPayment.findUniqueOrThrow({ where: { id: paymentId } });
  }

  /** Applies a settled payment to what it paid for, and issues its tax invoice or receipt. */
  private async settle(tx: Tx, pay: CommercialPayment): Promise<void> {
    if (pay.type === 'FRANCHISE_JOINING_FEE') {
      await this.franchise.settleInstallment(tx, pay.id);
      const paid = await tx.franchiseFeeInstallment.findFirst({ where: { paymentId: pay.id } });
      if (!paid) return this.flagDuplicate(tx, pay);
      await this.feeInvoice(tx, pay, 'JOINING_FEE', `Franchise joining fee, payment ${paid.seq}`, true);
    } else if (pay.type === 'FRANCHISE_SECURITY_DEPOSIT') {
      await this.franchise.settleDeposit(tx, pay.id);
      await this.feeInvoice(tx, pay, 'DEPOSIT_RECEIPT', 'Receipt for refundable security deposit', false);
    } else if (pay.invoiceId) {
      const inv = await tx.tenantInvoice.findUniqueOrThrow({ where: { id: pay.invoiceId } });
      if (inv.status !== 'ISSUED') return this.flagDuplicate(tx, pay);
      await this.subs.settleInvoice(tx, inv, SYSTEM_ACTOR_ID, { method: 'GATEWAY', reference: pay.gatewayPaymentId ?? undefined });
      await tx.tenantInvoice.update({ where: { id: inv.id }, data: { paymentId: pay.id } });
    }
    await this.outbox.publish(tx, { name: 'tenant.billing_settled', payload: { tenantId: pay.tenantId }, aggregateType: 'tenant', aggregateId: pay.tenantId });
  }

  /** The target was settled some other way first (for example staff recorded a bank transfer): the money must be refunded. */
  private async flagDuplicate(tx: Tx, pay: CommercialPayment): Promise<void> {
    await tx.commercialPayment.update({ where: { id: pay.id }, data: { note: 'DUPLICATE: what this paid for was already settled. Refund this payment.' } });
    this.logger.error(`commercial payment ${pay.id} duplicates an already-settled target`);
  }

  /** Joining-fee payments are GST invoices (the configured amount includes GST); a deposit gets a receipt with no tax. */
  private async feeInvoice(tx: Tx, pay: CommercialPayment, kind: 'JOINING_FEE' | 'DEPOSIT_RECEIPT', description: string, taxable: boolean): Promise<void> {
    if (await tx.tenantInvoice.findFirst({ where: { paymentId: pay.id }, select: { id: true } })) return;
    const at = pay.paidAt ?? new Date();
    const rate = taxable ? this.cfg.TENANT_SUBSCRIPTION_GST_BPS : 0;
    const { subtotalPaise, taxPaise } = taxable ? splitInclusive(pay.amountPaise, rate) : { subtotalPaise: pay.amountPaise, taxPaise: 0 };
    await tx.tenantInvoice.create({
      data: { id: uuid7(), tenantId: pay.tenantId, number: await this.subs.nextInvoiceNumber(tx, at.getUTCFullYear()), kind, status: 'PAID', periodStart: at, periodEnd: at, subtotalPaise, taxRateBps: rate, taxPaise, totalPaise: pay.amountPaise, items: [{ description, amountPaise: subtotalPaise }], paymentMethod: pay.method, paymentRef: pay.gatewayPaymentId ?? pay.reference, paymentId: pay.id, paidAt: at },
    });
  }

  // -- webhook (registered with the payments inbox: signature-checked, de-duplicated, retried) ----------

  async handle(gateway: string, e: ParsedWebhook): Promise<boolean> {
    if ((e.kind === 'PAYMENT_CAPTURED' || e.kind === 'PAYMENT_FAILED') && e.payment) {
      const row = await this.prisma.commercialPayment.findFirst({ where: { gateway, gatewayOrderId: e.payment.gatewayOrderId, direction: 'IN' } });
      if (!row) return false;
      if (e.kind === 'PAYMENT_CAPTURED') await this.capture(row.id, e.payment);
      else await this.recordFailure(row.id, e.payment);
      return true;
    }
    if ((e.kind === 'REFUND_PROCESSED' || e.kind === 'REFUND_FAILED') && e.refund) {
      const out = await this.prisma.commercialPayment.findFirst({ where: { gateway, gatewayRefundId: e.refund.gatewayRefundId, direction: 'OUT' } });
      if (!out) return false;
      await this.finishRefund(out.id, e.kind === 'REFUND_PROCESSED' ? 'PROCESSED' : 'FAILED');
      return true;
    }
    return false;
  }

  // -- refunds ----------------------------------------------------------------------------------------

  /**
   * Returns money to the payer through the gateway. Joining fees and deposits only when the franchise's terms make them
   * refundable (a deposit also only after termination); never more than was paid. The original payment is not edited:
   * the refund is its own record, linked to it.
   */
  async refund(actor: AuthUser, paymentId: string, amountPaise: number | undefined, reason: string) {
    if (!reason?.trim()) throw new AppError('VALIDATION_FAILED', 'A reason is required');
    const orig = await this.prisma.commercialPayment.findFirst({ where: { id: paymentId, direction: 'IN', method: 'GATEWAY', status: { in: ['SUCCEEDED', 'REFUNDED'] } } });
    if (!orig || !orig.gateway || !orig.gatewayPaymentId) throw new AppError('NOT_FOUND', 'Only a successful gateway payment can be refunded here');
    const prior = await this.prisma.commercialPayment.findMany({ where: { refundOfId: orig.id, status: { in: ['PENDING', 'SUCCEEDED'] } }, select: { amountPaise: true } });
    const left = orig.amountPaise - prior.reduce((n, r) => n + r.amountPaise, 0);
    const amount = amountPaise ?? left;
    if (!Number.isInteger(amount) || amount <= 0 || amount > left) throw new AppError('CONFLICT', `Up to ₹${left / 100} can still be refunded`);
    if (orig.type === 'FRANCHISE_JOINING_FEE' || orig.type === 'FRANCHISE_SECURITY_DEPOSIT') {
      const p = await this.franchise.ensure(orig.tenantId);
      if (orig.type === 'FRANCHISE_JOINING_FEE' && !p.joiningFeeRefundable && !orig.note?.startsWith('DUPLICATE')) throw new AppError('CONFLICT', 'The joining fee for this franchise is not refundable');
      if (orig.type === 'FRANCHISE_SECURITY_DEPOSIT' && !orig.note?.startsWith('DUPLICATE')) {
        if (!p.depositRefundable) throw new AppError('CONFLICT', 'The deposit for this franchise is not refundable');
        if (p.stage !== 'TERMINATED') throw new AppError('CONFLICT', 'The deposit can be refunded after the franchise is terminated');
      }
    }
    const outId = uuid7();
    const out = await this.prisma.commercialPayment.create({ data: { id: outId, tenantId: orig.tenantId, type: orig.type, direction: 'OUT', method: 'GATEWAY', status: 'PENDING', amountPaise: amount, gateway: orig.gateway, refundOfId: orig.id, targetType: orig.targetType, targetId: orig.targetId, invoiceId: orig.invoiceId, note: reason.trim(), idempotencyKey: `refund:${orig.id}:${outId}`, recordedBy: actor.sub } });
    let sent: { gatewayRefundId: string; status: 'PROCESSED' | 'PENDING' };
    try {
      sent = await this.gateways.call(orig.gateway as never, (g, signal) => g.refund({ gatewayPaymentId: orig.gatewayPaymentId!, gatewayOrderId: orig.gatewayOrderId ?? '', amountPaise: amount, refundId: out.id, note: reason }, signal));
    } catch (err) {
      await this.prisma.commercialPayment.update({ where: { id: out.id }, data: { status: 'FAILED', failureReason: (err as Error).message.slice(0, 300) } });
      throw new AppError('SERVICE_UNAVAILABLE', 'The gateway did not accept the refund. Nothing was refunded; try again.');
    }
    // The gateway has the refund now: from here the record is completed or retried by the webhook, never rolled back.
    await this.prisma.commercialPayment.update({ where: { id: out.id }, data: { gatewayRefundId: sent.gatewayRefundId } });
    await this.audit.record({ actorId: actor.sub, action: 'commercial.payment.refund', entityType: 'CommercialPayment', entityId: orig.id, after: { amountPaise: amount, reason } });
    if (sent.status === 'PROCESSED') await this.finishRefund(out.id, 'PROCESSED');
    return view(await this.prisma.commercialPayment.findUniqueOrThrow({ where: { id: out.id } }));
  }

  /** A refund finished (or failed) at the gateway. Idempotent. */
  async finishRefund(outId: string, outcome: 'PROCESSED' | 'FAILED'): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM commercial_payments WHERE id = ${outId}::uuid FOR UPDATE`;
      const out = await tx.commercialPayment.findUniqueOrThrow({ where: { id: outId } });
      if (out.status !== 'PENDING') return;
      if (outcome === 'FAILED') {
        await tx.commercialPayment.update({ where: { id: out.id }, data: { status: 'FAILED', failureReason: 'The gateway reported the refund as failed' } });
        return;
      }
      const done = await tx.commercialPayment.update({ where: { id: out.id }, data: { status: 'SUCCEEDED', paidAt: new Date() } });
      if (out.type === 'FRANCHISE_SECURITY_DEPOSIT' && !(await tx.commercialPayment.findUnique({ where: { id: out.refundOfId! } }))?.note?.startsWith('DUPLICATE')) await this.franchise.settleDepositRefund(tx, done.id);
      const refunded = await tx.commercialPayment.aggregate({ where: { refundOfId: out.refundOfId, status: 'SUCCEEDED' }, _sum: { amountPaise: true } });
      const orig = await tx.commercialPayment.findUniqueOrThrow({ where: { id: out.refundOfId! } });
      if ((refunded._sum.amountPaise ?? 0) >= orig.amountPaise) await tx.commercialPayment.update({ where: { id: orig.id }, data: { status: 'REFUNDED' } });
      await this.audit.record({ actorId: SYSTEM_ACTOR_ID, action: 'commercial.payment.refunded', entityType: 'CommercialPayment', entityId: out.id, after: { amountPaise: out.amountPaise } }, tx);
    });
  }

  // -- additional services ----------------------------------------------------------------------------

  /** Staff raise an invoice for an extra service (for example a custom integration). GST is added on top. */
  async createAdditionalFee(actor: AuthUser, tenantId: string, i: { description: string; amountPaise: number }) {
    const desc = i.description?.trim();
    if (!desc || desc.length > 160 || /[<>]/.test(desc)) throw new AppError('VALIDATION_FAILED', 'Describe the service in up to 160 characters');
    if (!Number.isInteger(i.amountPaise) || i.amountPaise < 100 || i.amountPaise % 100 !== 0) throw new AppError('VALIDATION_FAILED', 'The amount must be a whole-rupee amount');
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { type: true } });
    if (!t || t.type === 'PLATFORM') throw new AppError('NOT_FOUND', 'Business not found');
    return this.prisma.inTransaction(async (tx) => {
      const now = new Date();
      const tax = taxOn(i.amountPaise, this.cfg.TENANT_SUBSCRIPTION_GST_BPS);
      const inv = await tx.tenantInvoice.create({ data: { id: uuid7(), tenantId, number: await this.subs.nextInvoiceNumber(tx, now.getUTCFullYear()), kind: 'ADDITIONAL_SERVICE', periodStart: now, periodEnd: now, subtotalPaise: i.amountPaise, taxRateBps: this.cfg.TENANT_SUBSCRIPTION_GST_BPS, taxPaise: tax, totalPaise: i.amountPaise + tax, items: [{ description: desc, amountPaise: i.amountPaise }] } });
      await this.audit.record({ actorId: actor.sub, action: 'commercial.invoice.additional', entityType: 'TenantInvoice', entityId: inv.id, after: { tenantId, amountPaise: i.amountPaise, description: desc } }, tx);
      return inv;
    });
  }

  // -- history, reconciliation, housekeeping -----------------------------------------------------------

  async list(filter: { tenantId?: string; type?: string; status?: string; page?: number; pageSize?: number }) {
    const pageSize = Math.min(Math.max(filter.pageSize ?? 50, 1), 200);
    const skip = (Math.max(filter.page ?? 1, 1) - 1) * pageSize;
    const where: Prisma.CommercialPaymentWhereInput = { tenantId: filter.tenantId, type: filter.type, status: filter.status };
    const [rows, total] = await Promise.all([this.prisma.commercialPayment.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: pageSize }), this.prisma.commercialPayment.count({ where })]);
    const names = new Map((await this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return { items: rows.map((r) => ({ ...view(r), tenantName: names.get(r.tenantId) ?? null })), total, page: skip / pageSize + 1, pageSize };
  }

  /**
   * What finance must look at: gateway payments stuck in progress, amount mismatches, duplicates that need a refund,
   * and refunds the gateway has not confirmed. Read-only; every item names the payment to open.
   */
  async reconcile(now = new Date()) {
    const stale = new Date(now.getTime() - 30 * MIN);
    const [stuck, mismatches, duplicates, refunds] = await Promise.all([
      this.prisma.commercialPayment.findMany({ where: { method: 'GATEWAY', direction: 'IN', status: 'PENDING', createdAt: { lt: stale } }, orderBy: { createdAt: 'asc' }, take: 200 }),
      this.prisma.commercialPayment.findMany({ where: { status: 'FAILED', failureReason: { startsWith: 'MISMATCH' } }, orderBy: { createdAt: 'asc' }, take: 200 }),
      this.prisma.commercialPayment.findMany({ where: { status: 'SUCCEEDED', direction: 'IN', note: { startsWith: 'DUPLICATE' } }, orderBy: { createdAt: 'asc' }, take: 200 }),
      this.prisma.commercialPayment.findMany({ where: { direction: 'OUT', method: 'GATEWAY', status: 'PENDING', createdAt: { lt: stale } }, orderBy: { createdAt: 'asc' }, take: 200 }),
    ]);
    return { stuck: stuck.map(view), mismatches: mismatches.map(view), duplicates: duplicates.map(view), pendingRefunds: refunds.map(view), clean: !(stuck.length + mismatches.length + duplicates.length + refunds.length) };
  }

  /** Orders nobody paid within the window are closed. A late success on a closed order still settles (see capture). */
  async expireStale(now = new Date()): Promise<number> {
    const r = await this.prisma.commercialPayment.updateMany({ where: { method: 'GATEWAY', direction: 'IN', status: { in: ['CREATED', 'PENDING'] }, expiresAt: { lt: new Date(now.getTime() - 23 * 60 * MIN) } }, data: { status: 'CANCELLED', failureReason: 'No payment was made' } });
    return r.count;
  }
}
