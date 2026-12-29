/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { hashPassword } from '../common/crypto/hash';
import { uuid7 } from '../common/ids/uuid7';
import { InventoryService } from '../modules/inventory';
import { BookingLifecycleService } from '../modules/booking/application/booking-lifecycle.service';
import { BookingFacade } from '../modules/booking';
import { LedgerService } from '../modules/wallet';
import { TaxRatesService } from '../modules/pricing';
import { CashfreeGateway } from '../modules/payments/infrastructure/cashfree.gateway';
import { RazorpayGateway } from '../modules/payments/infrastructure/razorpay.gateway';
import type { GatewayPayment, VerifyPaymentInput } from '../modules/payments/domain/gateway';
import { GatewayRegistry, MockGateway } from '../modules/payments';
import { createTestApp, TestApp } from '../testing/app-harness';

// No outside calls: a settings change asks the rate provider for fresh rates, and the tests set the rates themselves.
process.env.FX_RATES_URL = 'http://127.0.0.1:9/rates';

const API = '/api/v1';
const DAY = 86_400_000;

/** Dev 2 - Payments and Finance, end to end on real PostgreSQL. */
describe('payments and finance (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let inventory: InventoryService;
  let ledger: LedgerService;
  let gateway: MockGateway;
  let destinationId: string;
  let admin: string;

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    inventory = t.app.get(InventoryService);
    ledger = t.app.get(LedgerService);
    gateway = t.app.get(GatewayRegistry).get('mock') as MockGateway;

    const longAgo = new Date('2020-01-01');
    destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `goa-${randomUUID().slice(0, 8)}`, name: 'Goa', country: 'India', status: 'PUBLISHED' } });
    await t.prisma.markupRule.updateMany({ where: { effectiveTo: null }, data: { effectiveTo: new Date() } });
    await t.prisma.taxRule.updateMany({ where: { effectiveTo: null }, data: { effectiveTo: new Date() } });
    await t.prisma.markupRule.create({ data: { id: uuid7(), name: 'default', scope: 'GLOBAL', kind: 'PERCENT', valueBps: 1000, effectiveFrom: longAgo } });
    await t.prisma.taxRule.create({ data: { id: uuid7(), code: 'GST', name: 'GST packages', productType: 'PACKAGE', region: 'ALL', rateBps: 500, effectiveFrom: longAgo } });
    admin = await staffToken(['ADMIN']);
  });

  afterAll(async () => t.close());

  // -- helpers ---------------------------------------------------------------

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function staffToken(roles: string[]) {
    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name: 'Staff', roles: roles as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    return (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken as string;
  }

  async function signUp() {
    const phone = `9${randomInt(100_000_000, 999_999_999)}`;
    const otp = await http.post(`${API}/auth/otp/request`).send({ phone }).expect(200);
    const login = await http.post(`${API}/auth/otp/verify`).send({ phone, code: otp.body.devCode }).expect(200);
    return { phone, token: login.body.accessToken as string, userId: login.body.user.id as string };
  }

  async function newDeparture(total = 5, daysAhead = 60) {
    const pkg = uuid7();
    await t.prisma.package.create({ data: { id: pkg, slug: `goa-${randomUUID().slice(0, 10)}`, title: 'Goa 4N/5D', destinationId, durationDays: 5, durationNights: 4, basePricePaise: 1_000_000, status: 'PUBLISHED' } });
    const dep = await inventory.createDeparture({ itemType: 'PACKAGE', itemId: pkg, date: new Date(Date.now() + daysAhead * DAY), total });
    return { pkg, dep };
  }

  /** Held booking for `adults` people: 1,155,000 paise each (10,000 + 10% + 5% GST). */
  async function heldBooking(user: { token: string; phone: string }, adults = 2) {
    const { pkg, dep } = await newDeparture();
    const items = [{ productType: 'PACKAGE', productId: pkg, departureId: dep.id, adults }];
    const q = (await http.post(`${API}/pricing/quote`).set(auth(user.token)).send({ items }).expect(200)).body;
    await http.delete(`${API}/cart`).set(auth(user.token)).expect(200);
    await http.post(`${API}/cart/items`).set(auth(user.token)).send(items[0]).expect(201);
    const res = await http
      .post(`${API}/bookings`)
      .set(auth(user.token))
      .set('Idempotency-Key', randomUUID())
      .send({ quoteId: q.quoteId, travellers: Array.from({ length: adults }, (_, i) => ({ firstName: `Asha${i}`, lastName: 'Rao', dob: '1990-05-01' })), contact: { phone: user.phone } })
      .expect(201);
    return { booking: res.body, dep };
  }

  const openOrder = async (user: { token: string }, bookingId: string, extra: Record<string, unknown> = {}) =>
    (await http.post(`${API}/payments/orders`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ bookingId, plan: 'FULL', ...extra }).expect(201)).body;

  async function payAtGateway(user: { token: string }, order: { orderId: string; gatewayOrderId: string }) {
    const { payment, signature } = gateway.simulatePayment(order.gatewayOrderId);
    await http.post(`${API}/payments/verify`).set(auth(user.token)).send({ orderId: order.orderId, gatewayPaymentId: payment.gatewayPaymentId, signature }).expect(200);
    await t.drain();
    return payment;
  }

  const topUp = async (userId: string, amountPaise: number) => {
    await http.post(`${API}/admin/wallet/adjust`).set(auth(admin)).set('Idempotency-Key', randomUUID()).send({ userId, amountPaise, direction: 'CREDIT', reason: 'test credit' }).expect(201);
  };
  const getBooking = async (token: string, ref: string) => (await http.get(`${API}/bookings/${ref}`).set(auth(token)).expect(200)).body;
  const wallet = (userId: string) => ledger.balance(userId);
  const walletCall = (user: { token: string }, orderId: string, amountPaise?: number) => http.post(`${API}/checkout/${orderId}/wallet`).set(auth(user.token)).send(amountPaise === undefined ? {} : { amountPaise });

  // -- D2-1: wallet at checkout -----------------------------------------------------

  describe('wallet at checkout', () => {
    it('pays part of an order from the wallet and the rest at the gateway', async () => {
      const user = await signUp();
      await topUp(user.userId, 500_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);
      expect(order.amountPaise).toBe(2_310_000);

      const res = await walletCall(user, order.orderId, 0).expect(200);
      expect(res.body).toMatchObject({ appliedPaise: 500_000, remainingPaise: 1_810_000, captured: false });
      expect(res.body.order).toMatchObject({ amountPaise: 2_310_000, wallet: { appliedPaise: 500_000, remainingPaise: 1_810_000 } });
      expect(await wallet(user.userId)).toBe(0);

      // the gateway is asked for exactly what is left
      const payment = await payAtGateway(user, res.body.order);
      expect(payment.amountPaise).toBe(1_810_000);
      const after = await getBooking(user.token, booking.ref);
      expect(after).toMatchObject({ status: 'FULFILLED', paidPaise: 2_310_000 });
      expect((await ledger.verifyIntegrity()).problems).toEqual([]);
    }, 90_000);

    it('uses only the amount asked for, and applying twice (or at the same moment) debits once', async () => {
      const user = await signUp();
      await topUp(user.userId, 1_000_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);

      const [a, b, c] = await Promise.all([walletCall(user, order.orderId, 300_000), walletCall(user, order.orderId, 300_000), walletCall(user, order.orderId, 300_000)]);
      for (const r of [a, b, c]) expect(r.body).toMatchObject({ appliedPaise: 300_000, remainingPaise: 2_010_000 });
      expect(await wallet(user.userId)).toBe(700_000);
      expect(await t.prisma.ledgerTransaction.count({ where: { reference: `wallet-spend:${order.orderId}` } })).toBe(1);
      // a later call, even asking for more, replays the first result
      expect((await walletCall(user, order.orderId, 900_000).expect(200)).body.appliedPaise).toBe(300_000);
      expect(await wallet(user.userId)).toBe(700_000);
    }, 90_000);

    it('a full-wallet order skips the gateway entirely and confirms the booking', async () => {
      const user = await signUp();
      await topUp(user.userId, 3_000_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);

      const res = await walletCall(user, order.orderId).expect(200);
      expect(res.body).toMatchObject({ appliedPaise: 2_310_000, remainingPaise: 0, captured: true });
      await t.drain();
      expect(await wallet(user.userId)).toBe(690_000);
      const after = await getBooking(user.token, booking.ref);
      expect(after).toMatchObject({ status: 'FULFILLED', paidPaise: 2_310_000 });
      const row = await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: order.orderId }, include: { attempts: true } });
      expect(row).toMatchObject({ status: 'CAPTURED', method: 'wallet' });
      expect(row.attempts).toHaveLength(1);
      expect(row.attempts[0]!.gatewayPaymentId).toBe(`wallet_${order.orderId}`);
      expect((await ledger.verifyIntegrity()).problems).toEqual([]);
    }, 90_000);

    it('refuses an empty wallet and someone else\'s order', async () => {
      const user = await signUp();
      const other = await signUp();
      await topUp(other.userId, 100_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);
      const empty = await walletCall(user, order.orderId);
      expect(empty.status).toBeGreaterThanOrEqual(400);
      expect(empty.body.code).toBe('WAL_INSUFFICIENT_FUNDS');
      await walletCall(other, order.orderId).expect(404);
      expect(await wallet(other.userId)).toBe(100_000);
    }, 90_000);

    it('returns the wallet balance when the customer takes it off the order', async () => {
      const user = await signUp();
      await topUp(user.userId, 500_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);
      const applied = (await walletCall(user, order.orderId).expect(200)).body;
      expect(await wallet(user.userId)).toBe(0);

      const back = (await http.delete(`${API}/checkout/${order.orderId}/wallet`).set(auth(user.token)).expect(200)).body;
      expect(back.wallet).toBeUndefined();
      expect(back.gatewayOrderId).not.toBe(applied.order.gatewayOrderId);
      expect(await wallet(user.userId)).toBe(500_000);
      const payment = await payAtGateway(user, back); // the card now pays the full amount
      expect(payment.amountPaise).toBe(2_310_000);
      expect((await ledger.verifyIntegrity()).problems).toEqual([]);
    }, 90_000);

    it('gives the held wallet money back when the booking lapses unpaid', async () => {
      const user = await signUp();
      await topUp(user.userId, 400_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);
      await walletCall(user, order.orderId).expect(200);
      expect(await wallet(user.userId)).toBe(0);

      await t.app.get(BookingLifecycleService).expireOne(booking.id, 'HOLD_LAPSED');
      await t.drain();
      expect(await wallet(user.userId)).toBe(400_000);
      expect((await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: order.orderId } })).status).toBe('EXPIRED');
      // and only once
      await t.app.get(BookingLifecycleService).expireOne(booking.id, 'HOLD_LAPSED');
      await t.drain();
      expect(await wallet(user.userId)).toBe(400_000);
      expect((await ledger.verifyIntegrity()).problems).toEqual([]);
    }, 90_000);

    it('refunds the card first and the rest back to the wallet, crediting exactly once', async () => {
      const user = await signUp();
      await topUp(user.userId, 500_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);
      const applied = (await walletCall(user, order.orderId).expect(200)).body;
      await payAtGateway(user, applied.order);

      // 60 days out: cancelling refunds 90% of 2,310,000 = 2,079,000. The card paid 1,810,000, so 269,000 returns to the wallet.
      await http.post(`${API}/bookings/${booking.ref}/cancel`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ scope: 'whole', reason: 'change of plans' }).expect(200);
      await t.drain();

      const refunds = await t.prisma.refund.findMany({ where: { bookingId: booking.id } });
      expect(refunds).toHaveLength(1);
      expect(refunds[0]).toMatchObject({ amountPaise: 2_079_000, walletPaise: 269_000, status: 'PROCESSED' });
      expect(await wallet(user.userId)).toBe(269_000);
      expect(await t.prisma.ledgerTransaction.count({ where: { reference: `refund-wallet:${refunds[0]!.id}` } })).toBe(1);
      expect((await getBooking(user.token, booking.ref)).status).toBe('REFUNDED');
      expect((await ledger.verifyIntegrity()).problems).toEqual([]);
    }, 90_000);

    it('refunds a full-wallet order entirely to the wallet, without touching a gateway', async () => {
      const user = await signUp();
      await topUp(user.userId, 2_310_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);
      await walletCall(user, order.orderId).expect(200);
      await t.drain();
      expect(await wallet(user.userId)).toBe(0);

      await http.post(`${API}/bookings/${booking.ref}/cancel`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ scope: 'whole', reason: 'change of plans' }).expect(200);
      await t.drain();
      const refund = await t.prisma.refund.findFirstOrThrow({ where: { bookingId: booking.id } });
      expect(refund).toMatchObject({ amountPaise: 2_079_000, walletPaise: 2_079_000, status: 'PROCESSED' });
      expect(refund.gatewayRefundId).toBe(`wallet:${refund.id}`);
      expect(await wallet(user.userId)).toBe(2_079_000);
      expect((await ledger.verifyIntegrity()).problems).toEqual([]);
    }, 90_000);
  });
  // -- D2-2: Cashfree ----------------------------------------------------------------------

  describe('Cashfree', () => {
    const SECRET = 'cashfree-test-secret';
    /** Cashfree with the two network calls replaced: what the "server-side lookup" finds is set by the test. */
    class StubCashfree extends CashfreeGateway {
      lookup: Partial<GatewayPayment> = { status: 'PENDING', amountPaise: 0 };
      override async fetchPayment(input: VerifyPaymentInput): Promise<GatewayPayment> {
        return { gatewayPaymentId: 'cf_lookup', gatewayOrderId: input.gatewayOrderId, status: 'PENDING', amountPaise: 0, ...this.lookup } as GatewayPayment;
      }
    }
    let cf: StubCashfree;
    beforeAll(() => {
      cf = new StubCashfree('app', SECRET, 'sandbox');
      (t.app.get(GatewayRegistry) as any).gateways.set('cashfree', cf);
    });

    async function cashfreeOrder(charge?: { currency: string; amountMinor: number; rate: number; basePaise: number }) {
      const user = await signUp();
      const { booking } = await heldBooking(user);
      await t.app.get(BookingFacade).beginPayment(booking.id, user.userId);
      const id = uuid7();
      await t.prisma.paymentOrder.create({
        data: {
          id,
          bookingId: booking.id,
          userId: user.userId,
          gateway: 'cashfree',
          gatewayOrderId: id,
          purpose: 'BOOKING_FULL',
          amountPaise: booking.totalPaise,
          currency: 'INR',
          receipt: id,
          meta: { plan: { kind: 'FULL', payNowPaise: booking.totalPaise, balancePaise: 0 }, totalPaise: booking.totalPaise, checkout: { paymentSessionId: `session_${id.slice(0, 8)}` }, charge },
        },
      });
      return { user, booking, orderId: id };
    }

    const webhook = (type: string, order: string, payment: { id: string; status: string; amountPaise: number }, eventTime = new Date().toISOString()) => {
      const raw = JSON.stringify({
        type,
        event_time: eventTime,
        data: { order: { order_id: order }, payment: { cf_payment_id: payment.id, order_id: order, payment_status: payment.status, payment_amount: payment.amountPaise / 100, payment_group: 'credit_card' } },
      });
      const ts = String(Date.now());
      return { raw, headers: { 'x-webhook-timestamp': ts, 'x-webhook-signature': createHmac('sha256', SECRET).update(ts + raw).digest('base64'), 'content-type': 'application/json' } };
    };
    const deliver = (w: { raw: string; headers: Record<string, string> }) => http.post(`${API}/webhooks/cashfree`).set(w.headers).send(w.raw);

    it('hands the payment window its session, only to the order\'s owner and only while the order is open', async () => {
      const { user, orderId } = await cashfreeOrder();
      const res = await http.post(`${API}/payments/cashfree/session`).set(auth(user.token)).send({ orderId }).expect(200);
      expect(res.body).toMatchObject({ orderId, paymentSessionId: `session_${orderId.slice(0, 8)}`, environment: 'sandbox', currency: 'INR' });
      const stranger = await signUp();
      await http.post(`${API}/payments/cashfree/session`).set(auth(stranger.token)).send({ orderId }).expect(404);
      await t.prisma.paymentOrder.update({ where: { id: orderId }, data: { status: 'EXPIRED' } });
      await http.post(`${API}/payments/cashfree/session`).set(auth(user.token)).send({ orderId }).expect(409);

      const { booking } = await heldBooking(user);
      const mockOrder = await openOrder(user, booking.id);
      await http.post(`${API}/payments/cashfree/session`).set(auth(user.token)).send({ orderId: mockOrder.orderId }).expect(409); // not a Cashfree order
    }, 90_000);

    it('confirms the booking on a signed success webhook, exactly once however often it is delivered', async () => {
      const { user, booking, orderId } = await cashfreeOrder();
      const w = webhook('PAYMENT_SUCCESS_WEBHOOK', orderId, { id: '9001', status: 'SUCCESS', amountPaise: booking.totalPaise });
      for (let i = 0; i < 3; i++) expect((await deliver(w)).status).toBe(200);
      await t.drain();
      expect(await t.prisma.outboxEvent.count({ where: { name: 'payment.captured', aggregateId: booking.id } })).toBe(1);
      expect(await t.prisma.webhookInbox.count({ where: { gateway: 'cashfree', eventType: 'PAYMENT_SUCCESS_WEBHOOK' } })).toBeGreaterThanOrEqual(1);
      expect(await getBooking(user.token, booking.ref)).toMatchObject({ status: 'FULFILLED', paidPaise: booking.totalPaise });
      // a second delivery id for the same payment (Cashfree re-sends with a new timestamp) still changes nothing
      await deliver(webhook('PAYMENT_SUCCESS_WEBHOOK', orderId, { id: '9001', status: 'SUCCESS', amountPaise: booking.totalPaise }, new Date(Date.now() + 5_000).toISOString())).expect(200);
      await t.drain();
      expect(await t.prisma.outboxEvent.count({ where: { name: 'payment.captured', aggregateId: booking.id } })).toBe(1);
      expect((await getBooking(user.token, booking.ref)).paidPaise).toBe(booking.totalPaise);
    }, 90_000);

    it('rejects a webhook that is not signed with the secret, and changes nothing', async () => {
      const { user, booking, orderId } = await cashfreeOrder();
      const w = webhook('PAYMENT_SUCCESS_WEBHOOK', orderId, { id: '9002', status: 'SUCCESS', amountPaise: booking.totalPaise });
      await deliver({ ...w, headers: { ...w.headers, 'x-webhook-signature': 'AAAA' + w.headers['x-webhook-signature'].slice(4) } }).expect(400);
      await deliver({ ...w, headers: { 'content-type': 'application/json' } }).expect(400); // no signature at all
      await deliver({ raw: w.raw.replace('SUCCESS', 'SUCCEED'), headers: w.headers }).expect(400); // body tampered after signing
      await t.drain();
      expect((await getBooking(user.token, booking.ref)).status).toBe('PAYMENT_PENDING');
    }, 90_000);

    it('keeps the order payable after a failed attempt, and a later success confirms it', async () => {
      const { user, booking, orderId } = await cashfreeOrder();
      await deliver(webhook('PAYMENT_FAILED_WEBHOOK', orderId, { id: '9010', status: 'FAILED', amountPaise: booking.totalPaise })).expect(200);
      await t.drain();
      expect((await getBooking(user.token, booking.ref)).status).toBe('PAYMENT_PENDING');
      expect(await t.prisma.paymentAttempt.count({ where: { orderId, status: 'FAILED' } })).toBe(1);
      expect((await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe('CREATED');

      await deliver(webhook('PAYMENT_SUCCESS_WEBHOOK', orderId, { id: '9011', status: 'SUCCESS', amountPaise: booking.totalPaise })).expect(200);
      await t.drain();
      expect((await getBooking(user.token, booking.ref)).status).toBe('FULFILLED');
    }, 90_000);

    it('treats a customer closing the payment window as neither paid nor failed', async () => {
      const { user, booking, orderId } = await cashfreeOrder();
      for (let i = 0; i < 4; i++) {
        await deliver(webhook('PAYMENT_USER_DROPPED_WEBHOOK', orderId, { id: `95${i}`, status: 'USER_DROPPED', amountPaise: booking.totalPaise })).expect(200);
      }
      await t.drain();
      expect(await t.prisma.paymentAttempt.count({ where: { orderId } })).toBe(0);
      expect((await getBooking(user.token, booking.ref)).status).toBe('PAYMENT_PENDING'); // a few drops never end the checkout
      expect(await t.prisma.outboxEvent.count({ where: { name: 'payment.failed', aggregateId: booking.id } })).toBe(0);
    }, 90_000);

    it('never confirms on a different amount than the order asked for', async () => {
      const { user, booking, orderId } = await cashfreeOrder();
      await deliver(webhook('PAYMENT_SUCCESS_WEBHOOK', orderId, { id: '9020', status: 'SUCCESS', amountPaise: booking.totalPaise - 100 })).expect(200);
      await t.drain();
      expect((await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: orderId } })).failureReason).toBe('AMOUNT_MISMATCH');
      expect((await getBooking(user.token, booking.ref)).status).not.toBe('FULFILLED');
    }, 90_000);

    it('verifies from the server side when the page has no payment id: success, still pending, and failed', async () => {
      const { user, booking, orderId } = await cashfreeOrder();
      cf.lookup = { status: 'PENDING', amountPaise: 0 };
      expect((await http.post(`${API}/payments/verify`).set(auth(user.token)).send({ orderId }).expect(200)).body.status).toBe('PENDING');
      cf.lookup = { gatewayPaymentId: '9030', status: 'FAILED', amountPaise: booking.totalPaise, failureReason: 'card declined' };
      expect((await http.post(`${API}/payments/verify`).set(auth(user.token)).send({ orderId }).expect(200)).body).toMatchObject({ status: 'FAILED', reason: 'card declined' });
      cf.lookup = { gatewayPaymentId: '9031', status: 'CAPTURED', amountPaise: booking.totalPaise };
      expect((await http.post(`${API}/payments/verify`).set(auth(user.token)).send({ orderId }).expect(200)).body.status).toBe('CAPTURED');
      await t.drain();
      expect((await getBooking(user.token, booking.ref)).status).toBe('FULFILLED');
      // other gateways still need the payment id
      const { booking: b2 } = await heldBooking(user);
      const mockOrder = await openOrder(user, b2.id);
      await http.post(`${API}/payments/verify`).set(auth(user.token)).send({ orderId: mockOrder.orderId }).expect(400);
    }, 90_000);

    // -- D2-3 / D2-8: settlement reconciliation ---------------------------------------------------

    describe('settlement reconciliation', () => {
      const HEADER = 'Order ID,CF Payment ID,Event Type,Event Amount,Service Charge,Service Tax,Settlement UTR,Event Time,Order Currency';
      const rupees = (paise: number) => (paise / 100).toFixed(2);
      const now = () => new Date().toISOString();
      let finance: string;
      beforeAll(async () => {
        finance = await staffToken(['FINANCE']);
      });

      async function captured(id: string, charge?: { currency: string; amountMinor: number; rate: number; basePaise: number }) {
        const o = await cashfreeOrder(charge);
        const amount = charge ? charge.amountMinor : o.booking.totalPaise;
        await deliver(webhook('PAYMENT_SUCCESS_WEBHOOK', o.orderId, { id, status: 'SUCCESS', amountPaise: amount })).expect(200);
        await t.drain();
        return { ...o, amount };
      }

      it('matches what we recorded, explains every line that does not, and exports them', async () => {
        const unique = String(Date.now()).slice(-6);
        const idA = `71${unique}`;
        const idUsd = `72${unique}`;
        const idLate = `73${unique}`;
        const idGhost = `79${unique}`;
        const a = await captured(idA);
        const usd = await captured(idUsd, { currency: 'USD', amountMinor: 4_500, rate: 0.012, basePaise: 375_000 });
        const late = await captured(idLate); // captured by us, not in the report yet
        // a processed refund of 400.00 against the rupee payment
        await t.prisma.refund.create({ data: { id: uuid7(), requestRef: `recon-${unique}`, orderId: a.orderId, bookingId: a.booking.id, amountPaise: 40_000, status: 'PROCESSED', reason: 'test', processedAt: new Date() } });

        const csv = [
          HEADER,
          `${a.orderId},${idA},PAYMENT,${rupees(a.amount)},20.00,3.60,UTR1,${now()},INR`,
          `${a.orderId},${idA},REFUND,400.00,0,0,UTR1,${now()},INR`,
          `${usd.orderId},${idUsd},PAYMENT,45.00,1.50,0,UTR1,${now()},USD`,
          `order_x,${idGhost},PAYMENT,10.00,0,0,UTR1,${now()},INR`,
          `${a.orderId},${idA},PAYMENT,${rupees(a.amount)},20.00,3.60,UTR1,${now()},INR`,
          `${a.orderId},${idA},PAYMENT,not-a-number,0,0,UTR1,${now()},INR`,
        ].join('\n');

        const res = await http.post(`${API}/admin/payments/reconcile`).set(auth(finance)).send({ gateway: 'cashfree', csv }).expect(200);
        const r = res.body;
        expect(r.matched).toBe(3); // rupee payment, its refund, the USD payment
        expect(r.summary).toMatchObject({ lines: 6, matched: 3, unmatched: 3, status: 'MISMATCH' });
        expect(r.summary.byCurrency.INR).toMatchObject({ grossPaise: a.amount - 40_000, feesPaise: 2_360, matched: 2 });
        expect(r.summary.byCurrency.USD).toMatchObject({ grossPaise: 4_500, feesPaise: 150, matched: 1 });
        const byKind = Object.fromEntries(r.unmatched.map((u: any) => [u.kind, u]));
        expect(byKind.UNKNOWN_PAYMENT).toMatchObject({ gatewayPaymentId: idGhost, reportedPaise: 1_000, note: 'Gateway settled a payment we have no record of' });
        expect(byKind.DUPLICATE_IN_REPORT).toMatchObject({ gatewayPaymentId: idA, row: 6 });
        expect(byKind.UNREADABLE_ROW).toMatchObject({ row: 7 });
        expect(r.unmatched.every((u: any) => typeof u.note === 'string' && u.note.length > 0)).toBe(true);
        expect(r.notInReport.map((n: any) => n.gatewayPaymentId)).toContain(idLate);

        // exporting
        const csvOut = await http.get(`${API}/admin/payments/reconcile/${r.id}/export`).set(auth(finance)).expect(200);
        expect(csvOut.headers['content-type']).toContain('text/csv');
        expect(csvOut.headers['content-disposition']).toContain('attachment');
        const lines = csvOut.text.trim().split('\r\n');
        expect(lines[0]).toBe('section,reason,explanation,gateway_payment_id,gateway_order_id,currency,expected_amount,reported_amount,file_line,settlement_ref');
        expect(lines.some((l) => l.startsWith('UNMATCHED,UNKNOWN_PAYMENT,Gateway settled a payment we have no record of,' + idGhost))).toBe(true);
        expect(lines.some((l) => l.startsWith('NOT_IN_REPORT') && l.includes(idLate))).toBe(true);

        // the run is stored and the same file updates it instead of adding another
        const again = await http.post(`${API}/admin/payments/reconcile`).set(auth(finance)).send({ gateway: 'cashfree', csv }).expect(200);
        expect(again.body.id).toBe(r.id);
        const detail = await http.get(`${API}/admin/payments/reconcile/${r.id}`).set(auth(finance)).expect(200);
        expect(detail.body.unmatched).toHaveLength(3);
        const listed = (await http.get(`${API}/admin/payments/reconcile`).query({ gateway: 'cashfree' }).set(auth(finance)).expect(200)).body;
        expect(listed.find((x: any) => x.id === r.id)).toMatchObject({ status: 'MISMATCH' });
      }, 120_000);

      it('settles a foreign-currency payment reported in rupees when the gateway rate is close, and flags it when it is not', async () => {
        const id = `74${String(Date.now()).slice(-6)}`;
        const usd = await captured(id, { currency: 'USD', amountMinor: 4_500, rate: 0.012, basePaise: 375_000 });
        const report = (inr: number) => [HEADER, `${usd.orderId},${id},PAYMENT,${rupees(inr)},0,0,UTR2,${now()},INR`].join('\n');
        const close = (await http.post(`${API}/admin/payments/reconcile`).set(auth(finance)).send({ gateway: 'cashfree', csv: report(3_720_00 / 1) }).expect(200)).body;
        expect(close.summary).toMatchObject({ matched: 1, unmatched: 0, fxVariances: 1, status: 'MATCHED' });
        const far = (await http.post(`${API}/admin/payments/reconcile`).set(auth(finance)).send({ gateway: 'cashfree', csv: report(3_400_00 / 1) }).expect(200)).body;
        expect(far.unmatched[0]).toMatchObject({ kind: 'AMOUNT_DIFFERS', expectedPaise: 375_000 });
      }, 120_000);

      it('is for finance only and refuses what is not a settlement report', async () => {
        const ops = await staffToken(['OPS_MANAGER']);
        await http.post(`${API}/admin/payments/reconcile`).set(auth(ops)).send({ gateway: 'cashfree', csv: HEADER }).expect(403);
        await http.get(`${API}/admin/payments/reconcile`).set(auth(ops)).expect(403);
        expect((await http.post(`${API}/admin/payments/reconcile`).set(auth(finance)).send({ gateway: 'cashfree', csv: 'foo,bar\n1,2' })).status).toBe(400);
        expect((await http.post(`${API}/admin/payments/reconcile`).set(auth(finance)).send({ gateway: 'mock', csv: HEADER })).status).toBe(400);
        expect((await http.post(`${API}/admin/payments/reconcile`).set(auth(finance)).send({ gateway: 'cashfree' })).status).toBe(400);
      }, 60_000);
    });
  });

  // -- D2-4 / D2-8: currency settings --------------------------------------------------------

  describe('currency settings', () => {
    let finance: string;
    beforeAll(async () => {
      finance = await staffToken(['FINANCE']);
    });
    const setRate = (currency: string, perInr: number, hoursOld = 0) =>
      t.prisma.fxRate.upsert({
        where: { currency },
        create: { currency, perInr, source: 'test', fetchedAt: new Date(Date.now() - hoursOld * 3_600_000) },
        update: { perInr, source: 'test', fetchedAt: new Date(Date.now() - hoursOld * 3_600_000) },
      });
    const put = (token: string, body: Record<string, unknown>) => http.put(`${API}/admin/currency/settings`).set(auth(token)).send(body);

    it('is for finance only', async () => {
      const ops = await staffToken(['OPS_MANAGER']);
      const support = await staffToken(['SUPPORT_AGENT']);
      const customer = await signUp();
      for (const token of [ops, support, customer.token]) {
        await http.get(`${API}/admin/currency/settings`).set(auth(token)).expect(403);
        await put(token, { fxMarginBps: 100 }).expect(403);
      }
      await http.get(`${API}/admin/currency/settings`).expect(401);
      await http.get(`${API}/admin/currency/settings`).set(auth(finance)).expect(200);
    }, 60_000);

    it('changes the margin and the enabled currencies for the next payment, and audits who did it', async () => {
      await setRate('USD', 0.012);
      await put(finance, { fxMarginBps: 200, staleHours: 72, enabledCurrencies: ['USD'] }).expect(200);
      let view = (await http.get(`${API}/admin/currency/settings`).set(auth(finance)).expect(200)).body;
      expect(view).toMatchObject({ fxMarginBps: 200, staleHours: 72, enabledCurrencies: ['USD'], source: 'database', chargeable: ['INR', 'USD'] });
      expect(view.rates.find((r: any) => r.currency === 'USD')).toMatchObject({ stale: false });

      const user = await signUp();
      const { booking } = await heldBooking(user);
      const at2pc = await openOrder(user, booking.id, { currency: 'USD' });
      // INR 23,100 x 0.012 x 1.02 = USD 282.74
      expect(at2pc.charge).toEqual({ currency: 'USD', amountMinor: 28_274 });

      view = (await put(finance, { fxMarginBps: 500 }).expect(200)).body;
      expect(view.fxMarginBps).toBe(500);
      expect(view.enabledCurrencies).toEqual(['USD']); // untouched fields stay
      const { booking: b2 } = await heldBooking(user);
      const at5pc = await openOrder(user, b2.id, { currency: 'USD' });
      expect(at5pc.charge).toEqual({ currency: 'USD', amountMinor: 29_106 }); // x 1.05
      // the order opened earlier keeps the rate it locked
      expect((await openOrder(user, booking.id, { currency: 'USD' })).charge.amountMinor).toBe(28_274);

      const audit = await t.prisma.auditLog.findMany({ where: { action: 'currency.settings.update' }, orderBy: { createdAt: 'desc' }, take: 1 });
      expect(audit[0]).toMatchObject({ entityType: 'currency_settings', before: { fxMarginBps: 200 }, after: { fxMarginBps: 500, enabledCurrencies: ['USD'] } });
      expect(audit[0]!.actorId).toBeTruthy();
    }, 90_000);

    it('stops offering a currency whose rate is older than the staleness limit, and when it is switched off', async () => {
      await setRate('USD', 0.012, 5);
      await put(finance, { staleHours: 4, enabledCurrencies: ['USD'] }).expect(200);
      let view = (await http.get(`${API}/admin/currency/settings`).set(auth(finance)).expect(200)).body;
      expect(view.chargeable).toEqual(['INR']);
      expect(view.rates.find((r: any) => r.currency === 'USD')).toMatchObject({ stale: true });
      const user = await signUp();
      const { booking } = await heldBooking(user);
      const refused = await http.post(`${API}/payments/orders`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ bookingId: booking.id, plan: 'FULL', currency: 'USD' });
      expect(refused.status).toBe(400);

      await setRate('USD', 0.012);
      await put(finance, { staleHours: 72 }).expect(200);
      expect((await http.get(`${API}/admin/currency/settings`).set(auth(finance))).body.chargeable).toEqual(['INR', 'USD']);
      await put(finance, { enabledCurrencies: [] }).expect(200);
      expect((await http.get(`${API}/admin/currency/settings`).set(auth(finance))).body.chargeable).toEqual(['INR']);
      view = (await http.get(`${API}/currency/detect`).expect(200)).body;
      expect(view.supported).toEqual(['INR']);
    }, 90_000);

    it('refuses values that would be unsafe or that we cannot charge in', async () => {
      await put(finance, { fxMarginBps: -1 }).expect(400);
      await put(finance, { fxMarginBps: 5_000 }).expect(400);
      await put(finance, { staleHours: 0 }).expect(400);
      await put(finance, { enabledCurrencies: ['XYZ'] }).expect(400);
      await put(finance, { enabledCurrencies: ['usd', 'EUR', 'USD'] }).expect(200); // case-insensitive, de-duplicated
      expect((await http.get(`${API}/admin/currency/settings`).set(auth(finance))).body.enabledCurrencies).toEqual(['USD', 'EUR']);
    }, 60_000);
  });

  // -- D2-5: tax rates ----------------------------------------------------------------------------

  describe('tax rates', () => {
    let finance: string;
    beforeAll(async () => {
      finance = await staffToken(['FINANCE']);
    });
    const post = (token: string, body: Record<string, unknown>) => http.post(`${API}/admin/tax/rates`).set(auth(token)).send(body);
    const list = async () => (await http.get(`${API}/admin/tax/rates`).set(auth(finance)).expect(200)).body;
    const dayFromNow = (n: number) => new Date(Date.now() + n * DAY).toISOString();

    it('is for finance only', async () => {
      const ops = await staffToken(['OPS_MANAGER']);
      const customer = await signUp();
      for (const token of [ops, customer.token]) {
        await http.get(`${API}/admin/tax/rates`).set(auth(token)).expect(403);
        await post(token, { productType: 'CRUISE', sac: '996422', ratePct: 18 }).expect(403);
      }
    }, 60_000);

    it('sets the cruise SAC and rate, and a newer row replaces it without rewriting history', async () => {
      const first = (await post(finance, { productType: 'CRUISE', sac: '996422', ratePct: 18, description: 'Confirmed by the adviser' }).expect(201)).body.rows[0];
      expect(first).toMatchObject({ kind: 'GST', productType: 'CRUISE', sac: '996422', rateBps: 1800, ratePct: 18, status: 'CURRENT' });
      expect(await t.prisma.taxRule.count({ where: { id: first.taxRuleId, code: 'GST', productType: 'CRUISE', rateBps: 1800, effectiveTo: null } })).toBe(1);

      const second = (await post(finance, { productType: 'CRUISE', sac: '996423', ratePct: 5, effectiveFrom: dayFromNow(10) }).expect(201)).body.rows[0];
      expect(second.status).toBe('SCHEDULED');
      let view = await list();
      const byId = Object.fromEntries(view.rates.map((r: any) => [r.id, r]));
      expect(byId[first.id]).toMatchObject({ status: 'CURRENT' }); // still in force today
      expect(new Date(byId[first.id].effectiveTo).getTime()).toBe(new Date(second.effectiveFrom).getTime()); // and closes when the new one starts
      expect(view.current.sac.CRUISE).toBe('996422');

      // the price engine reads the same dates: today 18%, from the new date 5%
      const rules = await t.prisma.taxRule.findMany({ where: { code: 'GST', productType: 'CRUISE' }, orderBy: { effectiveFrom: 'asc' } });
      expect(rules.map((r) => r.rateBps)).toContain(1800);
      expect(rules.find((r) => r.id === second.taxRuleId)!.effectiveFrom.getTime()).toBe(new Date(second.effectiveFrom).getTime());

      const audit = await t.prisma.auditLog.findMany({ where: { action: 'tax.rate.create', entityId: { in: [first.id, second.id] } } });
      expect(audit).toHaveLength(2);
      expect(audit.every((a) => !!a.actorId)).toBe(true);
      view = await list();
      expect(view.placeholders.some((p: any) => p.field === 'GST and SAC for CRUISE')).toBe(false); // no longer a stand-in
    }, 60_000);

    it('refuses rates that are in the past, malformed, or incomplete', async () => {
      await post(finance, { productType: 'CRUISE', sac: '996422', ratePct: 18, effectiveFrom: dayFromNow(-2) }).expect(400);
      await post(finance, { productType: 'CRUISE', sac: '99', ratePct: 18 }).expect(400);
      await post(finance, { sac: '996422', ratePct: 18 }).expect(400); // a SAC belongs to a product
      await post(finance, { productType: 'CRUISE', sac: '996422' }).expect(400); // a SAC needs its rate
      await post(finance, { productType: 'CRUISE', ratePct: 18.005 }).expect(400);
      await post(finance, { productType: 'CRUISE', ratePct: 140 }).expect(400);
      await post(finance, { productType: 'SPACESHIP', ratePct: 18 }).expect(400);
      await post(finance, { tcs: { lowPct: 5, highPct: 2 } }).expect(400);
      await post(finance, { gstin: 'NOT-A-GSTIN' }).expect(400);
      await post(finance, { gstin: '29AAAAA0000A1Z5' }).expect(400); // the stand-in
      await post(finance, {}).expect(400);
    }, 60_000);

    it('records the supplier GSTIN and the TCS policy, each effective from its date', async () => {
      const made = (await post(finance, { gstin: '27AAPFU0939F1ZV', tcs: { lowPct: 5, highPct: 20, thresholdPaise: 700_000_00 } }).expect(201)).body.rows;
      expect(made.map((r: any) => r.kind).sort()).toEqual(['GSTIN', 'TCS']);
      const service = t.app.get(TaxRatesService);
      expect(await service.supplierGstin()).toBe('27AAPFU0939F1ZV');
      expect(await service.tcsPolicy()).toEqual({ thresholdPaise: 700_000_00, highBps: 2000 });
      // an invoice issued yesterday would still have been printed with the GSTIN of its day
      expect(await service.supplierGstin(new Date(Date.now() - 365 * DAY))).not.toBe('27AAPFU0939F1ZV');
      const view = await list();
      expect(view.current.gstin).toBe('27AAPFU0939F1ZV');
      expect(view.placeholders.some((p: any) => p.field === 'Supplier GSTIN')).toBe(false);
      expect(view.placeholders.some((p: any) => p.field === 'TCS')).toBe(false);
    }, 60_000);

    it('a changed GST rate prices the very next quote, and the invoice carries that SAC', async () => {
      const user = await signUp();
      const { pkg, dep } = await newDeparture();
      const quote = async () => (await http.post(`${API}/pricing/quote`).set(auth(user.token)).send({ items: [{ productType: 'PACKAGE', productId: pkg, departureId: dep.id, adults: 1 }] }).expect(200)).body;
      expect((await quote()).totalPaise).toBe(1_155_000); // 5%

      await post(finance, { productType: 'PACKAGE', sac: '998559', ratePct: 12 }).expect(201);
      try {
        expect((await quote()).totalPaise).toBe(1_232_000); // 10,000 + 10% = 11,000, plus 12% GST

        const items = [{ productType: 'PACKAGE', productId: pkg, departureId: dep.id, adults: 1 }];
        const q = await quote();
        await http.delete(`${API}/cart`).set(auth(user.token)).expect(200);
        await http.post(`${API}/cart/items`).set(auth(user.token)).send(items[0]).expect(201);
        const booking = (await http.post(`${API}/bookings`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ quoteId: q.quoteId, travellers: [{ firstName: 'Asha', lastName: 'Rao', dob: '1990-05-01' }], contact: { phone: user.phone } }).expect(201)).body;
        const order = await openOrder(user, booking.id);
        await payAtGateway(user, order);
        const invoice = await t.prisma.invoice.findFirstOrThrow({ where: { bookingId: booking.id } });
        expect((invoice.lines as any[])[0]).toMatchObject({ sac: '998559', gstRateBps: 1200 });
        expect(invoice.totalPaise).toBe(1_232_000);
      } finally {
        // put the package rate back: everything else in this file prices at 5%
        await post(finance, { productType: 'PACKAGE', sac: '998555', ratePct: 5 }).expect(201);
      }
      expect((await quote()).totalPaise).toBe(1_155_000);
    }, 90_000);
  });

  // -- D2-7: Razorpay in rupees and in another currency ---------------------------------------------

  describe('Razorpay', () => {
    const KEY_SECRET = 'rzp-key-secret';
    const HOOK_SECRET = 'rzp-webhook-secret';
    /** The real signature and webhook handling; only the call out to Razorpay is replaced. */
    class StubRazorpay extends RazorpayGateway {
      lookup: Partial<GatewayPayment> = {};
      override async fetchPayment(input: VerifyPaymentInput): Promise<GatewayPayment> {
        return { gatewayPaymentId: input.gatewayPaymentId, gatewayOrderId: input.gatewayOrderId, status: 'CAPTURED', amountPaise: 0, ...this.lookup } as GatewayPayment;
      }
    }
    let rz: StubRazorpay;
    beforeAll(() => {
      rz = new StubRazorpay('rzp_test_abc', KEY_SECRET, HOOK_SECRET);
      (t.app.get(GatewayRegistry) as any).gateways.set('razorpay', rz);
    });

    async function razorpayOrder(charge?: { currency: string; amountMinor: number; rate: number; basePaise: number }) {
      const user = await signUp();
      const { booking } = await heldBooking(user);
      await t.app.get(BookingFacade).beginPayment(booking.id, user.userId);
      const id = uuid7();
      const gatewayOrderId = `order_${id.slice(0, 12)}`;
      await t.prisma.paymentOrder.create({
        data: { id, bookingId: booking.id, userId: user.userId, gateway: 'razorpay', gatewayOrderId, purpose: 'BOOKING_FULL', amountPaise: booking.totalPaise, currency: 'INR', receipt: id, meta: { plan: { kind: 'FULL', payNowPaise: booking.totalPaise, balancePaise: 0 }, totalPaise: booking.totalPaise, checkout: { key: 'rzp_test_abc', orderId: gatewayOrderId }, charge } },
      });
      return { user, booking, orderId: id, gatewayOrderId };
    }

    const hook = (event: string, payment: object, secret = HOOK_SECRET) => {
      const raw = JSON.stringify({ event, payload: { payment: { entity: payment } } });
      return { raw, headers: { 'x-razorpay-signature': createHmac('sha256', secret).update(raw).digest('hex'), 'x-razorpay-event-id': `evt_${randomUUID()}`, 'content-type': 'application/json' } };
    };
    const send = (h: { raw: string; headers: Record<string, string> }) => http.post(`${API}/webhooks/razorpay`).set(h.headers).send(h.raw);

    it('completes a test payment in rupees through the webhook, once', async () => {
      const o = await razorpayOrder();
      const h = hook('payment.captured', { id: 'pay_inr1', order_id: o.gatewayOrderId, status: 'captured', amount: o.booking.totalPaise, currency: 'INR', method: 'card', card: { iin: '411111' } });
      await send(h).expect(200);
      await send(h).expect(200); // the same delivery again
      await t.drain();
      expect(await t.prisma.outboxEvent.count({ where: { name: 'payment.captured', aggregateId: o.booking.id } })).toBe(1);
      expect(await getBooking(o.user.token, o.booking.ref)).toMatchObject({ status: 'FULFILLED', paidPaise: o.booking.totalPaise });
    }, 90_000);

    it('completes a test payment in a foreign currency: the gateway amount is the converted one, the booking is credited in rupees', async () => {
      const o = await razorpayOrder({ currency: 'USD', amountMinor: 28_274, rate: 0.01224, basePaise: 2_310_000 });
      await send(hook('payment.captured', { id: 'pay_usd1', order_id: o.gatewayOrderId, status: 'captured', amount: 28_274, currency: 'USD', method: 'card', card: { iin: '424242', international: true } })).expect(200);
      await t.drain();
      expect(await getBooking(o.user.token, o.booking.ref)).toMatchObject({ status: 'FULFILLED', paidPaise: 2_310_000 });
      const row = await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: o.orderId }, include: { attempts: true } });
      expect(row.attempts[0]).toMatchObject({ gatewayPaymentId: 'pay_usd1', amountPaise: 28_274 }); // what the gateway took, in cents
      // the customer sees the charge in the currency they paid in
      expect((await getBooking(o.user.token, o.booking.ref)).charges).toEqual([{ currency: 'USD', amountMinor: 28_274, basePaise: 2_310_000 }]);
    }, 90_000);

    it('does not confirm a foreign order when Razorpay reports the rupee amount, or another currency', async () => {
      const o = await razorpayOrder({ currency: 'USD', amountMinor: 28_274, rate: 0.01224, basePaise: 2_310_000 });
      await send(hook('payment.captured', { id: 'pay_bad1', order_id: o.gatewayOrderId, status: 'captured', amount: 2_310_000, currency: 'INR' })).expect(200);
      await send(hook('payment.captured', { id: 'pay_bad2', order_id: o.gatewayOrderId, status: 'captured', amount: 28_274, currency: 'EUR' })).expect(200);
      await t.drain();
      expect((await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe('FAILED');
      expect((await getBooking(o.user.token, o.booking.ref)).status).toBe('PAYMENT_PENDING');
    }, 90_000);

    it('takes the browser callback only with the right signature, in either currency', async () => {
      for (const charge of [undefined, { currency: 'USD', amountMinor: 28_274, rate: 0.01224, basePaise: 2_310_000 }]) {
        const o = await razorpayOrder(charge);
        rz.lookup = { gatewayPaymentId: 'pay_cb', status: 'CAPTURED', amountPaise: charge ? 28_274 : o.booking.totalPaise, currency: charge ? 'USD' : 'INR' };
        const good = createHmac('sha256', KEY_SECRET).update(`${o.gatewayOrderId}|pay_cb`).digest('hex');
        await http.post(`${API}/payments/verify`).set(auth(o.user.token)).send({ orderId: o.orderId, gatewayPaymentId: 'pay_cb', signature: 'f'.repeat(64) }).expect(400);
        await http.post(`${API}/payments/verify`).set(auth(o.user.token)).send({ orderId: o.orderId, gatewayPaymentId: 'pay_cb', signature: good }).expect(200);
        await t.drain();
        expect((await getBooking(o.user.token, o.booking.ref)).status).toBe('FULFILLED');
      }
    }, 90_000);

    it('rejects a webhook signed with the API secret instead of the webhook secret', async () => {
      const o = await razorpayOrder();
      await send(hook('payment.captured', { id: 'pay_forged', order_id: o.gatewayOrderId, status: 'captured', amount: o.booking.totalPaise, currency: 'INR' }, KEY_SECRET)).expect(400);
      await t.drain();
      expect((await getBooking(o.user.token, o.booking.ref)).status).toBe('PAYMENT_PENDING');
    }, 60_000);

    it('takes a consultant booking from advance link to fully paid through payment_link.paid, once per delivery', async () => {
      const registry = t.app.get(GatewayRegistry) as any;
      const primary = registry.cfg.PAYMENT_PRIMARY_GATEWAY;
      let n = 0;
      rz.createPaymentLink = async () => ({ linkId: `plink_${randomUUID().slice(0, 8)}_${++n}`, shortUrl: 'https://rzp.io/i/test' });
      rz.cancelPaymentLink = async () => undefined;
      registry.cfg.PAYMENT_PRIMARY_GATEWAY = 'razorpay';
      try {
        const { pkg } = await newDeparture();
        const owner = await signUp();
        const lead = await t.prisma.lead.create({ data: { id: uuid7(), phone: (await t.prisma.user.findUniqueOrThrow({ where: { id: owner.userId } })).phone!, name: 'Link test', source: 'MANUAL' } });
        const travelFrom = new Date(Date.now() + 60 * DAY).toISOString().slice(0, 10);
        const conf = (await http.post(`${API}/ops/leads/${lead.id}/confirm-booking`).set(auth(admin)).send({ productType: 'PACKAGE', productId: pkg, travelFrom, adults: 2, pricePaise: 2_000_000, advancePercent: 25, sendAdvanceLink: true }).expect(200)).body;
        const payments = async () => (await http.get(`${API}/ops/bookings/${conf.ref}/payments`).set(auth(admin)).expect(200)).body;
        expect((await payments()).stage).toBe('QUOTED');

        const paid = async (amount: number) => {
          const open = (await payments()).links.find((l: any) => l.status === 'CREATED');
          const order = await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: open.orderId } });
          expect(order).toMatchObject({ gateway: 'razorpay', amountPaise: amount });
          const raw = JSON.stringify({
            event: 'payment_link.paid',
            payload: {
              payment_link: { entity: { id: order.gatewayOrderId, reference_id: order.id, status: 'paid' } },
              payment: { entity: { id: `pay_${randomUUID().slice(0, 10)}`, order_id: 'order_x', status: 'captured', amount, currency: 'INR', method: 'upi' } },
            },
          });
          const h = { raw, headers: { 'x-razorpay-signature': createHmac('sha256', HOOK_SECRET).update(raw).digest('hex'), 'x-razorpay-event-id': `evt_${randomUUID()}`, 'content-type': 'application/json' } };
          await send(h).expect(200);
          await send(h).expect(200); // Razorpay redelivers: the inbox drops the copy
          await t.drain();
        };

        await paid(500_000);
        let ov = await payments();
        expect(ov).toMatchObject({ stage: 'ADVANCE_PAID', paidPaise: 500_000 });

        await http.post(`${API}/ops/bookings/${conf.ref}/payment-links`).set(auth(admin)).send({ kind: 'BALANCE' }).expect(200);
        await paid(1_500_000);
        ov = await payments();
        expect(ov).toMatchObject({ stage: 'FULLY_PAID', paidPaise: 2_000_000 });
        const booking = await t.prisma.booking.findUniqueOrThrow({ where: { ref: conf.ref } });
        expect(await t.prisma.outboxEvent.count({ where: { name: 'payment.captured', aggregateId: booking.id } })).toBe(2);
        // nothing left to collect
        await http.post(`${API}/ops/bookings/${conf.ref}/payment-links`).set(auth(admin)).send({ kind: 'BALANCE' }).expect(409);
        // the customer sees their own payments and papers; anyone else gets nothing
        await http.get(`${API}/me/bookings/${conf.ref}/payments`).set(auth(owner.token)).expect(200);
        await http.get(`${API}/me/bookings/${conf.ref}/documents`).set(auth(owner.token)).expect(200);
        const stranger = await signUp();
        await http.get(`${API}/me/bookings/${conf.ref}/payments`).set(auth(stranger.token)).expect(404);
        await http.get(`${API}/me/bookings/${conf.ref}/documents`).set(auth(stranger.token)).expect(404);
      } finally {
        registry.cfg.PAYMENT_PRIMARY_GATEWAY = primary;
      }
    }, 120_000);

    it('tells finance which gateways are live and whether webhooks have their own secret', async () => {
      const finance = await staffToken(['FINANCE']);
      const ops = await staffToken(['OPS_MANAGER']);
      const list = (await http.get(`${API}/admin/payments/gateways`).set(auth(finance)).expect(200)).body;
      expect(list.find((g: any) => g.name === 'mock')).toMatchObject({ mode: 'mock', primary: true });
      await http.get(`${API}/admin/payments/gateways`).set(auth(ops)).expect(403);
    }, 60_000);
  });

  // -- K9: refunds for other services ----------------------------------------------------------------

  describe('POST /internal/refunds', () => {
    it('refunds by booking reference once per Idempotency-Key, card first and the wallet part to the wallet', async () => {
      const finance = await staffToken(['FINANCE']);
      const user = await signUp();
      await topUp(user.userId, 500_000);
      const { booking } = await heldBooking(user);
      const order = await openOrder(user, booking.id);
      const applied = (await walletCall(user, order.orderId).expect(200)).body;
      await payAtGateway(user, applied.order);

      const key = randomUUID();
      const call = (k: string, amountPaise: number) => http.post(`${API}/internal/refunds`).set(auth(finance)).set('Idempotency-Key', k).send({ bookingRef: booking.ref, amountPaise, reason: 'goodwill' });
      const first = (await call(key, 2_000_000).expect(200)).body;
      expect(first).toMatchObject({ status: 'PROCESSED', refunds: [{ amountPaise: 2_000_000, walletPaise: 190_000, status: 'PROCESSED' }] });
      expect(await wallet(user.userId)).toBe(190_000);

      const again = (await call(key, 2_000_000).expect(200)).body;
      expect(again.refundId).toBe(first.refundId); // a retry returns the same refund
      expect(await t.prisma.refund.count({ where: { bookingId: booking.id } })).toBe(1);
      expect(await wallet(user.userId)).toBe(190_000);

      // only what is left can be refunded: 2,310,000 paid, 2,000,000 already gone
      expect((await call(randomUUID(), 400_000)).status).toBe(400);
      await call(randomUUID(), 310_000).expect(200);
      expect((await ledger.verifyIntegrity()).problems).toEqual([]);
    }, 90_000);

    it('needs a finance login, a known booking and an Idempotency-Key', async () => {
      const finance = await staffToken(['FINANCE']);
      const ops = await staffToken(['OPS_MANAGER']);
      const body = { bookingRef: 'AF-26-NOSUCH', amountPaise: 100, reason: 'x' };
      await http.post(`${API}/internal/refunds`).set(auth(ops)).set('Idempotency-Key', randomUUID()).send(body).expect(403);
      await http.post(`${API}/internal/refunds`).set(auth(finance)).set('Idempotency-Key', randomUUID()).send(body).expect(404);
      await http.post(`${API}/internal/refunds`).set(auth(finance)).send(body).expect(400);
      await http.post(`${API}/internal/refunds`).set(auth(finance)).set('Idempotency-Key', randomUUID()).send({ ...body, amountPaise: 0 }).expect(400);
    }, 60_000);
  });
});
