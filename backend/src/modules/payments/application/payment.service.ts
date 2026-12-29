import { Inject, Injectable, Logger } from '@nestjs/common';
import { PaymentOrder, Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { countBusinessEvent } from '../../../common/observability/metrics';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { BookingFacade, PayableBooking } from '../../booking';
import { IdentityDirectory } from '../../identity';
import { OffersService } from '../../offers';
import { FxService, LockedCharge } from '../../currency';
import { LedgerService, walletEntries } from '../../wallet';
import { LoyaltyService } from '../../loyalty';
import { GatewayName, GatewayPayment } from '../domain/gateway';
import { planPayment, PlanPolicy } from '../domain/payment-plan';
import { GatewayRegistry } from '../infrastructure/gateway-registry';
import { RefundService } from './refund.service';

export interface CreateOrderInput {
  bookingId: string;
  /** FULL or a TOKEN deposit (only offered for trips far enough away). */
  plan?: 'FULL' | 'TOKEN';
  /** Currency to charge in (default: the booking's). */
  currency?: string;
}

export interface PaymentOrderView {
  orderId: string;
  gateway: string;
  gatewayOrderId: string;
  amountPaise: number;
  currency: string;
  purpose: string;
  checkout: Record<string, string>;
  /** Present when the customer pays in a foreign currency: what the gateway actually charges. */
  charge?: { currency: string; amountMinor: number };
  /** Set once wallet balance has been applied: amountPaise stays the full amount due, the gateway is asked for remainingPaise. */
  wallet?: { appliedPaise: number; remainingPaise: number };
  /** Set when Fly Points pay part of it (then `wallet` holds their value, so the gateway is asked for the rest). */
  points?: { points: number; valuePaise: number };
  plan: { kind: 'FULL' | 'TOKEN'; payNowPaise: number; balancePaise: number; balanceDueAt?: string };
}

type OrderMeta = {
  plan?: { kind: 'FULL' | 'TOKEN'; payNowPaise: number; balancePaise: number; balanceDueAt?: string };
  totalPaise?: number;
  bankOfferIds?: string[];
  checkout?: Record<string, string>;
  /** Locked FX conversion. `amountPaise`/`currency` on the order stay INR; the gateway sees this. */
  charge?: LockedCharge;
  modificationId?: string;
  /** Wallet balance spent on this order (debited when applied, returned if the order is never paid). */
  wallet?: { appliedPaise: number };
  /** Fly Points behind `wallet` instead of wallet balance: given back as points, never as wallet cash. */
  points?: { points: number };
  /** Set on split-pay share orders. */
  shareId?: string;
};

const ORDER_REUSE_MS = 20 * 60_000;

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly bookings: BookingFacade,
    private readonly directory: IdentityDirectory,
    private readonly offers: OffersService,
    private readonly refunds: RefundService,
    private readonly ledger: LedgerService,
    private readonly fx: FxService,
    private readonly outbox: OutboxService,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly loyalty: LoyaltyService,
  ) {}

  private get policy(): PlanPolicy {
    return {
      tokenBps: this.cfg.TOKEN_PAYMENT_BPS,
      tokenMinDaysBeforeTrip: this.cfg.TOKEN_MIN_DAYS_BEFORE_TRIP,
      balanceDueDaysBeforeTrip: this.cfg.BALANCE_DUE_DAYS_BEFORE_TRIP,
    };
  }

  // -- create -----------------------------------------------------------------

  /**
   * Creates (or re-uses) the gateway order for a booking. The amount comes from
   * the booking's signed quote, never from the client. Fails over to the
   * secondary gateway if the primary cannot create an order.
   */
  async createOrder(userId: string, input: CreateOrderInput): Promise<PaymentOrderView> {
    const booking = await this.bookings.beginPayment(input.bookingId, userId);
    const { purpose, amountPaise, plan, modificationId } = await this.decideCharge(booking, input.plan ?? 'FULL');

    const currency = (input.currency ?? booking.currency).toUpperCase();
    const reusable = await this.prisma.paymentOrder.findFirst({
      where: { bookingId: booking.id, userId, purpose, amountPaise, gateway: { not: 'razorpay' }, status: 'CREATED', createdAt: { gt: new Date(Date.now() - ORDER_REUSE_MS) } },
      orderBy: { createdAt: 'desc' },
    });
    // A reused order keeps its locked rate, so only reuse one charged in the currency asked for now.
    if (reusable && ((reusable.meta as OrderMeta | null)?.charge?.currency ?? reusable.currency) === currency) return this.toView(reusable);

    return this.openOrder(userId, booking, purpose, amountPaise, { plan, totalPaise: booking.totalPaise, bankOfferIds: booking.bankOfferIds, modificationId }, currency);
  }

  /** Creates the gateway order and our row for it, failing over to the secondary gateway. Callers decide purpose and amount. */
  private async openOrder(userId: string, booking: PayableBooking, purpose: string, amountPaise: number, base: OrderMeta, payIn?: string): Promise<PaymentOrderView> {
    const id = uuid7();
    // Bookings, invoices and refunds stay in the booking currency (INR); only the gateway charge is converted, at a locked rate.
    const charge = payIn && payIn !== booking.currency && booking.currency === 'INR' ? await this.fx.lock(amountPaise, payIn) : undefined;
    if (payIn && payIn !== booking.currency && !charge) throw new AppError('VALIDATION_FAILED', `Payments in ${payIn} are not available for this booking`);
    if (this.cfg.PAYMENT_PRIMARY_GATEWAY !== 'mock' && amountPaise > this.cfg.PAYMENT_MAX_ORDER_PAISE) {
      const inr = (p: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(p / 100);
      throw new AppError(
        'VALIDATION_FAILED',
        `This payment of ${inr(amountPaise)} is above the ${inr(this.cfg.PAYMENT_MAX_ORDER_PAISE)} limit for a single online payment. Please choose a smaller cabin or sailing, pay in parts with "Split this payment", or contact us to pay by bank transfer.`,
      );
    }
    const customer = await this.directory.getContact(userId);
    let lastError: unknown;
    const gateways = this.gateways.customerGateways();
    if (!gateways.length) throw new AppError('SERVICE_UNAVAILABLE', 'Online payments are unavailable. Please contact support.');
    for (const gw of gateways) {
      try {
        const order = await this.gateways.call(gw.name, (g, signal) =>
          g.createOrder(
            {
              amountPaise: charge?.amountMinor ?? amountPaise,
              currency: charge?.currency ?? booking.currency,
              receipt: id,
              customer: { id: userId, phone: customer?.phone, email: customer?.email },
              notes: { bookingRef: booking.ref, purpose },
            },
            signal,
          ),
        );
        const meta: OrderMeta = { ...base, checkout: order.checkout, charge };
        const row = await this.prisma.paymentOrder.create({
          data: {
            id,
            bookingId: booking.id,
            userId,
            gateway: gw.name,
            gatewayOrderId: order.gatewayOrderId,
            purpose,
            amountPaise,
            currency: booking.currency,
            receipt: id,
            meta: meta as Prisma.InputJsonValue,
          },
        });
        return this.toView(row);
      } catch (err) {
        lastError = err;
        this.logger.warn(`createOrder failed on ${gw.name} for booking ${booking.ref}: ${(err as Error).message}`);
      }
    }
    this.logger.error(`all gateways failed for booking ${booking.ref}: ${(lastError as Error)?.message}`);
    throw new AppError('PAY_ORDER_FAILED');
  }

  // -- on account (corporate credit) and split-pay shares ---------------------------------------

  /**
   * Settles the whole booking against a company credit line. The capture goes through the same idempotent handler as a
   * card payment, so confirmation, invoicing and fulfilment behave exactly as usual. The caller (corporate) has already
   * checked policy and credit; this only moves the booking.
   */
  async chargeOnAccount(userId: string, bookingId: string): Promise<{ orderId: string; amountPaise: number }> {
    const booking = await this.bookings.beginPayment(bookingId, userId);
    const prior = await this.prisma.paymentOrder.findFirst({ where: { bookingId, gateway: 'account', status: 'CAPTURED' } });
    if (prior) return { orderId: prior.id, amountPaise: prior.amountPaise };
    if (!this.gateways.has('account')) throw new AppError('SERVICE_UNAVAILABLE', 'On-account payment is not available');
    if (booking.outstandingPaise <= 0 || booking.paidPaise > 0) throw new AppError('CONFLICT', 'This booking cannot be charged to the company account');
    const id = uuid7();
    const gw = this.gateways.get('account');
    const order = await gw.createOrder({ amountPaise: booking.totalPaise, currency: booking.currency, receipt: id });
    const meta: OrderMeta = { plan: { kind: 'FULL', payNowPaise: booking.totalPaise, balancePaise: 0 }, totalPaise: booking.totalPaise, bankOfferIds: [], checkout: order.checkout };
    await this.prisma.paymentOrder.create({ data: { id, bookingId, userId, gateway: 'account', gatewayOrderId: order.gatewayOrderId, purpose: 'BOOKING_FULL', amountPaise: booking.totalPaise, currency: booking.currency, receipt: id, meta: meta as Prisma.InputJsonValue } });
    await this.capture(id, { gatewayPaymentId: `acct_pay_${id}`, gatewayOrderId: order.gatewayOrderId, status: 'CAPTURED', amountPaise: booking.totalPaise, method: 'account' });
    return { orderId: id, amountPaise: booking.totalPaise };
  }

  /**
   * One member's share of a group booking. The order belongs to the organiser (the booking owner) but is tagged with
   * the share, so the booking confirms only when every share has been captured.
   */
  async createShareOrder(args: { organiserId: string; bookingId: string; shareId: string; amountPaise: number }): Promise<PaymentOrderView> {
    const booking = await this.bookings.payable(args.bookingId);
    if (booking.userId !== args.organiserId) throw new AppError('PAY_NOT_FOUND');
    if (!['HELD', 'PAYMENT_PENDING'].includes(booking.status)) throw new AppError('CONFLICT', 'This booking is no longer waiting for payment');
    if (booking.holdExpiresAt && booking.holdExpiresAt.getTime() <= Date.now()) throw new AppError('INV_HOLD_EXPIRED', 'The time to pay for this booking has run out');
    const reusable = await this.prisma.paymentOrder.findFirst({ where: { bookingId: booking.id, purpose: 'GROUP_SHARE', amountPaise: args.amountPaise, gateway: { not: 'razorpay' }, status: 'CREATED', createdAt: { gt: new Date(Date.now() - ORDER_REUSE_MS) }, meta: { path: ['shareId'], equals: args.shareId } } });
    if (reusable) return this.toView(reusable);
    return this.openOrder(args.organiserId, booking, 'GROUP_SHARE', args.amountPaise, { shareId: args.shareId, totalPaise: booking.totalPaise, plan: { kind: 'FULL', payNowPaise: args.amountPaise, balancePaise: 0 } });
  }

  private async decideCharge(booking: PayableBooking, requested: 'FULL' | 'TOKEN') {
    if (['HELD', 'PAYMENT_PENDING'].includes(booking.status)) {
      const plan = planPayment(requested, booking.totalPaise, booking.tripStartDate, new Date(), this.policy);
      return {
        purpose: plan.kind === 'TOKEN' ? 'TOKEN' : 'BOOKING_FULL',
        amountPaise: plan.payNowPaise,
        plan: { kind: plan.kind, payNowPaise: plan.payNowPaise, balancePaise: plan.balancePaise, balanceDueAt: plan.balanceDueAt?.toISOString() },
        modificationId: undefined as string | undefined,
      };
    }
    const mod = await this.bookings.pendingModification(booking.id);
    if (mod) {
      return { purpose: 'MODIFICATION', amountPaise: mod.deltaPaise, plan: { kind: 'FULL' as const, payNowPaise: mod.deltaPaise, balancePaise: 0 }, modificationId: mod.id };
    }
    if (booking.outstandingPaise > 0) {
      return { purpose: 'BALANCE', amountPaise: booking.outstandingPaise, plan: { kind: 'FULL' as const, payNowPaise: booking.outstandingPaise, balancePaise: 0 }, modificationId: undefined };
    }
    throw new AppError('CONFLICT', 'Nothing is due on this booking');
  }

  // -- verify (client callback) --------------------------------------------------

  /**
   * Client callback after checkout. We never trust it: the signature is
   * checked, then the payment is fetched from the gateway server-side and only
   * a captured payment for exactly this order's amount counts.
   */
  async verify(userId: string, input: { orderId: string; gatewayPaymentId?: string; signature?: string }) {
    const order = await this.prisma.paymentOrder.findFirst({ where: { id: input.orderId, userId } });
    if (!order) throw new AppError('PAY_NOT_FOUND');
    if (order.status === 'CAPTURED') return { status: 'CAPTURED' as const, orderId: order.id };

    const gw = this.gateways.get(order.gateway);
    // Cashfree's checkout does not hand the page a payment id: the server looks the order's payments up itself.
    if (!input.gatewayPaymentId && gw.name !== 'cashfree') throw new AppError('VALIDATION_FAILED', 'gatewayPaymentId is required');
    const ref = { gatewayOrderId: order.gatewayOrderId, gatewayPaymentId: input.gatewayPaymentId ?? '', signature: input.signature };
    if (!gw.verifySignature(ref)) throw new AppError('PAY_SIGNATURE_INVALID');

    const payment = await this.gateways.call(gw.name, (g, signal) => g.fetchPayment(ref, signal));
    if (payment.gatewayOrderId !== order.gatewayOrderId) throw new AppError('PAY_SIGNATURE_INVALID', 'Payment belongs to a different order');

    if (payment.status === 'CAPTURED') {
      await this.capture(order.id, payment);
      return { status: 'CAPTURED' as const, orderId: order.id };
    }
    if (payment.status === 'FAILED') {
      await this.recordFailure(order.id, payment);
      return { status: 'FAILED' as const, orderId: order.id, reason: payment.failureReason };
    }
    return { status: 'PENDING' as const, orderId: order.id }; // the webhook will finish the job
  }

  // -- the one idempotent capture handler -------------------------------------------

  /**
   * Client "verify" and the gateway webhook BOTH end up here. It is safe to
   * call any number of times, concurrently: the order row is locked, the
   * attempt is unique per (order, payment) and the event is published once.
   */
  async capture(orderId: string, payment: GatewayPayment, outerTx?: Tx): Promise<{ applied: boolean }> {
    let bankOfferViolation = false;
    let applied = false;
    let failed = false;

    const body = async (tx: Tx): Promise<void> => {
      const order = await this.lockOrder(tx, orderId);
      const meta = (order.meta ?? {}) as OrderMeta;

      if (order.status === 'CAPTURED') {
        await this.ensureAttempt(tx, order, payment, 'CAPTURED');
        return;
      }
      // What the gateway was asked to charge: the converted amount for foreign-currency orders.
      // A part-wallet order asks the gateway only for what the wallet did not cover.
      const expected = meta.charge?.amountMinor ?? order.amountPaise - (meta.wallet?.appliedPaise ?? 0);
      const expectedCurrency = meta.charge?.currency ?? order.currency;
      if (payment.amountPaise !== expected || (payment.currency && payment.currency !== expectedCurrency)) {
        // Money moved but not the amount we asked for: never confirm on a mismatch.
        await this.ensureAttempt(tx, order, payment, 'FAILED', `AMOUNT_MISMATCH expected ${expected} ${expectedCurrency} got ${payment.amountPaise} ${payment.currency ?? ''}`);
        await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'FAILED', failureReason: 'AMOUNT_MISMATCH' } });
        await this.outbox.publish(tx, {
          name: 'payment.failed',
          payload: { paymentOrderId: order.id, bookingId: order.bookingId, userId: order.userId, reason: 'AMOUNT_MISMATCH' },
          aggregateType: 'booking',
          aggregateId: order.bookingId,
        });
        failed = true;
        this.logger.error(`AMOUNT MISMATCH order=${order.id} expected=${expected} ${expectedCurrency} got=${payment.amountPaise} ${payment.currency ?? ''}`);
        return;
      }

      // Bank offers were priced in: the card must really belong to that issuer.
      if (meta.bankOfferIds?.length && payment.method === 'card') {
        try {
          if (!payment.cardBin) throw new AppError('PRC_COUPON_INVALID');
          for (const id of meta.bankOfferIds) await this.offers.assertBankOfferValid(id, payment.cardBin);
        } catch {
          bankOfferViolation = true;
          failed = true;
          await this.ensureAttempt(tx, order, payment, 'CAPTURED', 'BANK_OFFER_INELIGIBLE');
          await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'FAILED', failureReason: 'BANK_OFFER_INELIGIBLE' } });
          await this.outbox.publish(tx, {
            name: 'payment.failed',
            payload: { paymentOrderId: order.id, bookingId: order.bookingId, userId: order.userId, reason: 'BANK_OFFER_INELIGIBLE' },
            aggregateType: 'booking',
            aggregateId: order.bookingId,
          });
          return;
        }
      }

      await this.ensureAttempt(tx, order, payment, 'CAPTURED');
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'CAPTURED', capturedAt: new Date(), method: payment.method, cardBin: payment.cardBin, failureReason: null },
      });
      if (order.purpose === 'TOKEN' && meta.plan?.balanceDueAt) {
        await tx.paymentSchedule.upsert({
          where: { bookingId: order.bookingId },
          create: {
            id: uuid7(),
            bookingId: order.bookingId,
            totalPaise: meta.totalPaise ?? order.amountPaise + meta.plan.balancePaise,
            tokenPaise: order.amountPaise,
            balancePaise: meta.plan.balancePaise,
            balanceDueAt: new Date(meta.plan.balanceDueAt),
          },
          update: {},
        });
      }
      if (order.purpose === 'BALANCE') {
        await tx.paymentSchedule.updateMany({ where: { bookingId: order.bookingId }, data: { status: 'PAID' } });
      }
      await this.outbox.publish(tx, {
        name: 'payment.captured',
        payload: {
          paymentOrderId: order.id,
          bookingId: order.bookingId,
          userId: order.userId,
          amountPaise: order.amountPaise,
          gateway: order.gateway,
          purpose: order.purpose as 'BOOKING_FULL' | 'TOKEN' | 'BALANCE' | 'MODIFICATION' | 'GROUP_SHARE',
          cardBin: payment.cardBin,
          cardCountry: payment.cardCountry,
        },
        aggregateType: 'booking',
        aggregateId: order.bookingId,
      });
      applied = true;
    };
    await (outerTx ? body(outerTx) : this.prisma.inTransaction(body));

    if (applied) countBusinessEvent('payment_captured');
    if (failed) countBusinessEvent('payment_failed');
    if (bankOfferViolation) {
      // The customer paid with a card that does not qualify for the discount they were quoted: give it back.
      await this.refunds.refundCapturedPayment(orderId, (await this.prisma.paymentOrder.findUniqueOrThrow({ where: { id: orderId } })).amountPaise, `${orderId}:bank-offer`, 'Card not eligible for the bank offer applied');
    }
    return { applied };
  }

  /** A failed attempt does not kill the order: the customer can try another card until it expires. */
  async recordFailure(orderId: string, payment: GatewayPayment): Promise<void> {
    let recorded = false;
    await this.prisma.inTransaction(async (tx) => {
      const order = await this.lockOrder(tx, orderId);
      if (order.status === 'CAPTURED') return;
      const created = await this.ensureAttempt(tx, order, payment, 'FAILED', payment.failureReason);
      if (!created) return; // this failure was already recorded
      recorded = true;
      await this.outbox.publish(tx, {
        name: 'payment.failed',
        payload: { paymentOrderId: order.id, bookingId: order.bookingId, userId: order.userId, reason: payment.failureReason ?? 'payment failed' },
        aggregateType: 'booking',
        aggregateId: order.bookingId,
      });
    });
    if (recorded) countBusinessEvent('payment_failed');
  }

  /** Orders nobody paid within the window are closed. */
  async expireStaleOrders(now = new Date()): Promise<number> {
    const stale = await this.prisma.paymentOrder.findMany({ where: { status: 'CREATED', createdAt: { lt: new Date(now.getTime() - 60 * 60_000) } }, select: { id: true, meta: true }, take: 500 });
    let n = 0;
    for (const o of stale) {
      // A payment link stays payable for days: it closes at its own expiry, not after the checkout hour.
      const link = (o.meta as { link?: { expiresAt?: string } } | null)?.link;
      if (link?.expiresAt && new Date(link.expiresAt) > now) continue;
      if (await this.expireOrder(o.id)) n++;
    }
    return n;
  }

  /** Closes one unpaid order and gives any wallet balance it was holding back, in the same transaction. */
  async expireOrder(orderId: string): Promise<boolean> {
    return this.prisma.inTransaction(async (tx) => {
      const order = await this.lockOrder(tx, orderId);
      if (order.status !== 'CREATED') return false;
      await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'EXPIRED' } });
      await this.releaseWallet(tx, order);
      return true;
    });
  }

  /** Orders still waiting for payment on a booking that no longer wants them (expired or abandoned). */
  async expireOpenOrdersOf(bookingId: string): Promise<number> {
    const open = await this.prisma.paymentOrder.findMany({ where: { bookingId, status: 'CREATED' }, select: { id: true } });
    let n = 0;
    for (const o of open) if (await this.expireOrder(o.id)) n++;
    return n;
  }

  // -- Cashfree payment window (K7) --------------------------------------------------

  /** What the Cashfree JS checkout needs to open for this order. Only the order's owner, only while it is still open. */
  async cashfreeSession(userId: string, orderId: string): Promise<{ orderId: string; paymentSessionId: string; environment: 'sandbox' | 'production'; amountPaise: number; currency: string }> {
    const order = await this.prisma.paymentOrder.findFirst({ where: { id: orderId, userId } });
    if (!order) throw new AppError('PAY_NOT_FOUND');
    if (order.gateway !== 'cashfree') throw new AppError('CONFLICT', 'This payment is not on Cashfree');
    if (order.status !== 'CREATED') throw new AppError('CONFLICT', 'This payment is no longer open');
    const meta = (order.meta ?? {}) as OrderMeta;
    const paymentSessionId = meta.checkout?.paymentSessionId;
    if (!paymentSessionId) throw new AppError('CONFLICT', 'This payment has nothing left to pay at Cashfree');
    return { orderId: order.id, paymentSessionId, environment: this.cfg.CASHFREE_ENV, amountPaise: meta.charge?.amountMinor ?? order.amountPaise - (meta.wallet?.appliedPaise ?? 0), currency: meta.charge?.currency ?? order.currency };
  }

  // -- wallet at checkout (K6) --------------------------------------------------------

  /**
   * Pays part (or all) of an open order from the customer's wallet. The ledger debit and the order update are ONE
   * transaction, so the money is never taken without the order knowing, nor recorded without being taken. Applying
   * again returns the same result (no second debit). When the wallet covers everything the order is captured right
   * there, in the same transaction, and the gateway is never involved.
   */
  async applyWallet(userId: string, orderId: string, requestedPaise = 0): Promise<{ appliedPaise: number; remainingPaise: number; captured: boolean; order: PaymentOrderView }> {
    const first = await this.prisma.paymentOrder.findFirst({ where: { id: orderId, userId } });
    if (!first) throw new AppError('PAY_NOT_FOUND');
    const done = (o: PaymentOrder) => {
      const w = ((o.meta ?? {}) as OrderMeta).wallet;
      return { appliedPaise: w?.appliedPaise ?? 0, remainingPaise: o.amountPaise - (w?.appliedPaise ?? 0), captured: o.status === 'CAPTURED', order: this.toView(o) };
    };
    if (first.status === 'CAPTURED' && ((first.meta ?? {}) as OrderMeta).wallet) return done(first);
    if (first.gateway === 'razorpay' || first.status !== 'CREATED') throw new AppError('CONFLICT', 'This payment is no longer open');
    if (first.purpose === 'GROUP_SHARE') throw new AppError('VALIDATION_FAILED', 'The wallet cannot be used for a share of a group payment');
    if (((first.meta ?? {}) as OrderMeta).wallet) return done(first);

    const balance = await this.ledger.balance(userId);
    const want = requestedPaise > 0 ? requestedPaise : Number.MAX_SAFE_INTEGER;
    let applied = Math.min(want, balance, first.amountPaise);
    if (applied <= 0) throw new AppError('WAL_INSUFFICIENT_FUNDS', 'Your wallet has no balance to use');
    // Gateways will not take less than INR 1: leave that much for them rather than failing at checkout.
    const MIN_GATEWAY_PAISE = 100;
    let remaining = first.amountPaise - applied;
    if (remaining > 0 && remaining < MIN_GATEWAY_PAISE) {
      if (requestedPaise > 0) throw new AppError('VALIDATION_FAILED', 'Use all of the amount due from the wallet, or leave at least INR 1 for the card');
      applied = first.amountPaise - MIN_GATEWAY_PAISE;
      remaining = MIN_GATEWAY_PAISE;
      if (applied <= 0) throw new AppError('VALIDATION_FAILED', 'This amount is too small to split between the wallet and a card');
    }

    // The gateway order for what is left is created first (it is a network call); if the transaction below
    // loses a race the extra gateway order is simply never paid.
    const meta0 = (first.meta ?? {}) as OrderMeta;
    let replacement: { gatewayOrderId: string; checkout: Record<string, string>; charge?: LockedCharge } | undefined;
    if (remaining > 0) {
      const charge = meta0.charge ? await this.fx.lock(remaining, meta0.charge.currency) : undefined;
      const customer = await this.directory.getContact(userId);
      const created = await this.gateways.call(first.gateway as GatewayName, (g, signal) =>
        g.createOrder({ amountPaise: charge?.amountMinor ?? remaining, currency: charge?.currency ?? first.currency, receipt: first.id, customer: { id: userId, phone: customer?.phone, email: customer?.email }, notes: { purpose: first.purpose, wallet: 'partial' } }, signal),
      );
      replacement = { gatewayOrderId: created.gatewayOrderId, checkout: created.checkout, charge };
    }

    await this.prisma.inTransaction(async (tx) => {
      const order = await this.lockOrder(tx, orderId);
      if (order.status !== 'CREATED' || ((order.meta ?? {}) as OrderMeta).wallet) return; // a concurrent twin got here first
      await this.ledger.post({ type: 'SPEND', reference: `wallet-spend:${order.id}`, description: `Booking payment ${order.id.slice(0, 8)}`, lines: walletEntries.spend(userId, applied) }, tx);
      const meta: OrderMeta = { ...((order.meta ?? {}) as OrderMeta), wallet: { appliedPaise: applied } };
      if (replacement) {
        meta.checkout = replacement.checkout;
        meta.charge = replacement.charge;
      } else {
        meta.charge = undefined; // nothing is charged at the gateway
        meta.checkout = {};
      }
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: { meta: meta as unknown as Prisma.InputJsonValue, ...(replacement ? { gatewayOrderId: replacement.gatewayOrderId } : {}) },
      });
      if (!replacement) {
        await this.capture(order.id, { gatewayPaymentId: `wallet_${order.id}`, gatewayOrderId: order.gatewayOrderId, status: 'CAPTURED', amountPaise: 0, method: 'wallet' }, tx);
      }
    });
    return done(await this.prisma.paymentOrder.findUniqueOrThrow({ where: { id: orderId } }));
  }

  /** Takes the wallet off an open order (the customer changed their mind): the balance returns and the gateway is asked for the full amount again. */
  async removeWallet(userId: string, orderId: string): Promise<PaymentOrderView> {
    const first = await this.prisma.paymentOrder.findFirst({ where: { id: orderId, userId } });
    if (!first) throw new AppError('PAY_NOT_FOUND');
    if (first.gateway === 'razorpay' || first.status !== 'CREATED') throw new AppError('CONFLICT', 'This payment is no longer open');
    const meta0 = (first.meta ?? {}) as OrderMeta;
    if (!meta0.wallet) return this.toView(first);
    const charge = meta0.charge ? await this.fx.lock(first.amountPaise, meta0.charge.currency) : undefined;
    const customer = await this.directory.getContact(userId);
    const created = await this.gateways.call(first.gateway as GatewayName, (g, signal) =>
      g.createOrder({ amountPaise: charge?.amountMinor ?? first.amountPaise, currency: charge?.currency ?? first.currency, receipt: first.id, customer: { id: userId, phone: customer?.phone, email: customer?.email } }, signal),
    );
    await this.prisma.inTransaction(async (tx) => {
      const order = await this.lockOrder(tx, orderId);
      if (order.status !== 'CREATED') throw new AppError('CONFLICT', 'This payment is no longer open');
      await this.releaseWallet(tx, order);
      const meta: OrderMeta = { ...((order.meta ?? {}) as OrderMeta), wallet: undefined, points: undefined, checkout: created.checkout, charge };
      await tx.paymentOrder.update({ where: { id: order.id }, data: { gatewayOrderId: created.gatewayOrderId, meta: meta as unknown as Prisma.InputJsonValue } });
    });
    return this.toView(await this.prisma.paymentOrder.findUniqueOrThrow({ where: { id: orderId } }));
  }

  /** The open order and its booking, if the customer may put Fly Points on it. */
  private async pointsOrder(userId: string, orderId: string) {
    const first = await this.prisma.paymentOrder.findFirst({ where: { id: orderId, userId } });
    if (!first) throw new AppError('PAY_NOT_FOUND');
    if (first.gateway === 'razorpay' || first.status !== 'CREATED') throw new AppError('CONFLICT', 'This payment is no longer open');
    if (first.purpose === 'GROUP_SHARE') throw new AppError('VALIDATION_FAILED', 'Fly Points cannot pay a share of a group payment');
    const meta = (first.meta ?? {}) as OrderMeta;
    if (meta.charge) throw new AppError('VALIDATION_FAILED', 'Fly Points can be used on payments in rupees');
    const b = await this.bookings.linkBooking({ id: first.bookingId });
    if (!b || b.userId !== userId) throw new AppError('PAY_NOT_FOUND');
    if (b.category === 'club') throw new AppError('VALIDATION_FAILED', 'Fly Points cannot pay for a club membership');
    return { first, meta, b };
  }

  /** How many Fly Points the customer can use on this payment and what they are worth (each point at its own value). */
  async flyPointsRoom(userId: string, orderId: string, points?: number) {
    const { first, b } = await this.pointsOrder(userId, orderId);
    return this.loyalty.spendRoom({ userId, bookingId: b.id, bookingTotalPaise: b.totalPaise, dueNowPaise: first.amountPaise, points });
  }

  /**
   * Pays part of an open order with Fly Points: the customer's own order only, never a group share, a foreign-currency
   * payment or a club membership, and never more than the share of the booking set in Fly Points settings, across all
   * its payments. The share is checked again inside the transaction with the booking locked.
   */
  async applyFlyPoints(userId: string, orderId: string, points: number): Promise<PaymentOrderView> {
    const { first, meta: meta0, b } = await this.pointsOrder(userId, orderId);
    if (meta0.wallet) throw new AppError('CONFLICT', 'Your wallet or Fly Points are already on this payment. Remove them first.');
    const room = await this.loyalty.spendRoom({ userId, bookingId: b.id, bookingTotalPaise: b.totalPaise, dueNowPaise: first.amountPaise, points });
    if (!Number.isInteger(points) || points < room.minPoints) throw new AppError('VALIDATION_FAILED', `Use at least ${room.minPoints} Fly Points`);
    if (points > room.balance) throw new AppError('VALIDATION_FAILED', 'You do not have that many Fly Points');
    if (points > room.maxPoints) throw new AppError('VALIDATION_FAILED', room.maxPoints ? `You can use up to ${room.maxPoints} Fly Points on this payment` : `Fly Points can pay up to ${room.maxSharePercent}% of a booking, and that is already used`);
    const valuePaise = room.valuePaise ?? 0;
    const remaining = first.amountPaise - valuePaise;
    if (remaining < 100) throw new AppError('VALIDATION_FAILED', 'That is more than this payment');

    const customer = await this.directory.getContact(userId);
    const created = await this.gateways.call(first.gateway as GatewayName, (g, signal) =>
      g.createOrder({ amountPaise: remaining, currency: first.currency, receipt: first.id, customer: { id: userId, phone: customer?.phone, email: customer?.email }, notes: { purpose: first.purpose } }, signal),
    );

    await this.prisma.inTransaction(async (tx) => {
      const order = await this.lockOrder(tx, orderId);
      if (order.status !== 'CREATED' || ((order.meta ?? {}) as OrderMeta).wallet) throw new AppError('CONFLICT', 'This payment changed. Please reload and try again.');
      await this.loyalty.spend(tx, { userId, points, bookingId: order.bookingId, orderId: order.id, ref: b.ref, bookingTotalPaise: b.totalPaise, dueNowPaise: order.amountPaise, expectValuePaise: valuePaise });
      const meta: OrderMeta = { ...((order.meta ?? {}) as OrderMeta), wallet: { appliedPaise: valuePaise }, points: { points }, checkout: created.checkout };
      await tx.paymentOrder.update({ where: { id: order.id }, data: { gatewayOrderId: created.gatewayOrderId, meta: meta as unknown as Prisma.InputJsonValue } });
    });
    return this.toView(await this.prisma.paymentOrder.findUniqueOrThrow({ where: { id: orderId } }));
  }

  /** Credits back what an unpaid order had taken from the wallet. Idempotent on the ledger reference. */
  async releaseWallet(tx: Tx, order: PaymentOrder): Promise<void> {
    const applied = ((order.meta ?? {}) as OrderMeta).wallet?.appliedPaise ?? 0;
    if (applied <= 0) return;
    if (((order.meta ?? {}) as OrderMeta).points) {
      // Fly Points come back as points (with their expiry), never as wallet balance.
      const n = await tx.loyaltyEntry.count({ where: { orderId: order.id, kind: 'SPEND' } });
      await this.loyalty.giveBack(tx, { orderId: order.id, reference: `loyalty:release:${order.id}:${n}` });
      return;
    }
    const r = await this.ledger.post({ type: 'REFUND', reference: `wallet-release:${order.id}`, description: 'Unused wallet balance returned', lines: walletEntries.refund(order.userId, applied) }, tx);
    if (!r.replayed) await this.outbox.publish(tx, { name: 'wallet.credited', payload: { userId: order.userId, amountPaise: applied, reason: 'refund' }, aggregateType: 'user', aggregateId: order.userId });
  }

  async getForUser(userId: string, orderId: string) {
    const o = await this.prisma.paymentOrder.findFirst({ where: { id: orderId, userId } });
    if (!o) throw new AppError('PAY_NOT_FOUND');
    return { orderId: o.id, status: o.status, amountPaise: o.amountPaise, purpose: o.purpose, capturedAt: o.capturedAt };
  }

  // -- helpers ------------------------------------------------------------------

  async lockOrder(tx: Tx, orderId: string): Promise<PaymentOrder> {
    await tx.$queryRaw`SELECT id FROM payment_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.paymentOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new AppError('PAY_NOT_FOUND');
    return order;
  }

  /** @returns true if a new attempt row was written, false if it already existed. */
  private async ensureAttempt(tx: Tx, order: PaymentOrder, p: GatewayPayment, status: 'CAPTURED' | 'FAILED', error?: string): Promise<boolean> {
    try {
      await tx.paymentAttempt.create({
        data: {
          id: uuid7(),
          orderId: order.id,
          gatewayPaymentId: p.gatewayPaymentId,
          status,
          method: p.method,
          amountPaise: p.amountPaise,
          error,
          raw: p as unknown as Prisma.InputJsonValue,
        },
      });
      return true;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') return false;
      throw err;
    }
  }

  private toView(o: PaymentOrder): PaymentOrderView {
    const meta = (o.meta ?? {}) as OrderMeta;
    return {
      orderId: o.id,
      gateway: o.gateway,
      gatewayOrderId: o.gatewayOrderId,
      amountPaise: o.amountPaise,
      currency: o.currency,
      purpose: o.purpose,
      checkout: meta.checkout ?? {},
      charge: meta.charge ? { currency: meta.charge.currency, amountMinor: meta.charge.amountMinor } : undefined,
      wallet: meta.wallet ? { appliedPaise: meta.wallet.appliedPaise, remainingPaise: o.amountPaise - meta.wallet.appliedPaise } : undefined,
      points: meta.points && meta.wallet ? { points: meta.points.points, valuePaise: meta.wallet.appliedPaise } : undefined,
      plan: meta.plan ?? { kind: 'FULL', payNowPaise: o.amountPaise, balancePaise: 0 },
    };
  }

  /** Surfaces a payment the system cannot resolve on its own to the finance/ops queue. */
  async flagForFinance(kind: string, data: Record<string, unknown>): Promise<void> {
    await this.queues.add(QUEUES.OPS_FALLBACK, kind, { ...data, at: new Date().toISOString() }, { attempts: 1 });
  }
}
