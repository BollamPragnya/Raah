/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomInt, randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';
import { GatewayRegistry, MockGateway, PaymentService, RefundService } from '../payments';
import { LedgerService } from '../wallet';
import { LoyaltyService } from './application/loyalty.service';

// The old points-to-wallet button stays off here, whatever another test file in this worker set.
process.env.LOYALTY_WALLET_REDEEM_ENABLED = 'false';

const API = '/api/v1';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const DAY = 86_400_000;

/**
 * Fly Points end to end on a real database: earning on money kept, the 20% limit, parallel spending, points that come
 * back (unpaid payment, cancelled link, refund) as points and never as wallet cash, reversal after a refund, expiry.
 */
describe('Fly Points (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let loyalty: LoyaltyService;
  let payments: PaymentService;
  let ledger: LedgerService;
  let mock: MockGateway;
  let admin: string;
  let adminId: string;

  async function customer() {
    const phone = `9${randomInt(100_000_000, 999_999_999)}`;
    const otp = await http.post(`${API}/auth/otp/request`).send({ phone }).expect(200);
    const login = await http.post(`${API}/auth/otp/verify`).send({ phone, code: otp.body.devCode }).expect(200);
    return { token: login.body.accessToken as string, userId: login.body.user.id as string, phone: `+91${phone}` };
  }

  const give = (userId: string, points: number) => http.post(`${API}/admin/loyalty/adjust`).set(auth(admin)).send({ userId, points, note: 'Test balance' }).expect(200);
  const balance = async (userId: string) => (await t.prisma.loyaltyAccount.findUnique({ where: { userId } }))?.points ?? 0;

  /** A booking waiting for payment, priced with GST inside (consultant style), and one open website order on it. */
  async function booking(userId: string, totalPaise: number, extra: Record<string, unknown> = {}) {
    const id = uuid7();
    const ref = `AF-26-${randomUUID().slice(0, 6).toUpperCase()}`;
    const taxable = Math.round((totalPaise * 100) / 118);
    await t.prisma.booking.create({
      data: {
        id, ref, userId, status: 'PAYMENT_PENDING', totalPaise, category: 'packages', tripStartDate: new Date(Date.now() + 5 * DAY), contactPhone: '+919000000000', ...extra,
        items: { create: { id: uuid7(), productType: 'CUSTOM_PACKAGE', productId: `custom:${id}`, title: 'Test trip', qty: 1, unitPricePaise: totalPaise, totalPaise, meta: { consultantPrice: true, taxablePaise: taxable, gstPaise: totalPaise - taxable, gstRateBps: 1800 } } },
      },
    });
    return { id, ref };
  }

  async function order(userId: string, bookingId: string, amountPaise: number) {
    const id = uuid7();
    const gw = await mock.createOrder({ amountPaise, currency: 'INR', receipt: id });
    await t.prisma.paymentOrder.create({ data: { id, bookingId, userId, gateway: 'mock', gatewayOrderId: gw.gatewayOrderId, purpose: 'BOOKING_FULL', amountPaise, currency: 'INR', receipt: id, meta: { plan: { kind: 'FULL', payNowPaise: amountPaise, balancePaise: 0 }, totalPaise: amountPaise } } });
    return id;
  }

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    loyalty = t.app.get(LoyaltyService);
    payments = t.app.get(PaymentService);
    ledger = t.app.get(LedgerService);
    mock = t.app.get(GatewayRegistry).get('mock') as MockGateway;
    const email = `fp-${randomUUID().slice(0, 6)}@example.com`;
    adminId = uuid7();
    await t.prisma.user.create({ data: { id: adminId, kind: 'STAFF', email, roles: ['ADMIN'], staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    admin = (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken;
  });
  afterAll(async () => t.close());

  it('keeps the old points-to-wallet button off, so the 20% limit cannot be bypassed', async () => {
    const c = await customer();
    await give(c.userId, 1_000);
    await http.post(`${API}/me/loyalty/redeem`).set(auth(c.token)).set('Idempotency-Key', randomUUID()).send({ points: 500 }).expect(409);
    expect(await ledger.balance(c.userId)).toBe(0);
  });

  it('pays at most 20% of a booking, only for its owner, and parallel tries cannot both pass', async () => {
    const c = await customer();
    const other = await customer();
    await give(c.userId, 100_000);
    const b = await booking(c.userId, 1_000_000); // INR 10,000: up to INR 2,000 = 8,000 points
    const o1 = await order(c.userId, b.id, 1_000_000);
    const o2 = await order(c.userId, b.id, 1_000_000);

    await http.post(`${API}/checkout/${o1}/fly-points`).set(auth(other.token)).send({ points: 1_000 }).expect(404); // not theirs
    await http.post(`${API}/checkout/${o1}/fly-points`).set(auth(admin)).send({ points: 1_000 }).expect(404); // staff cannot spend it
    await http.post(`${API}/checkout/${o1}/fly-points`).set(auth(c.token)).send({ points: 50 }).expect(400); // below the minimum
    await http.post(`${API}/checkout/${o1}/fly-points`).set(auth(c.token)).send({ points: 8_001 }).expect(400); // over 20%

    // Two payments on the same booking at once, each asking for the full 20%: only one can win.
    const both = await Promise.all([o1, o2].map((o) => http.post(`${API}/checkout/${o}/fly-points`).set(auth(c.token)).send({ points: 8_000 })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    const won = both.find((r) => r.status === 200)!.body;
    expect(won.points).toEqual({ points: 8_000, valuePaise: 200_000 });
    expect(won.wallet).toEqual({ appliedPaise: 200_000, remainingPaise: 800_000 });
    expect(await balance(c.userId)).toBe(92_000);
    expect(await ledger.balance(c.userId)).toBe(0); // never wallet cash
    expect(await ledger.verifyIntegrity()).toEqual({ ok: true, problems: [] });
  });

  it('gives points back as points when the payment is taken off, closes unpaid, or is refunded', async () => {
    const c = await customer();
    await give(c.userId, 10_000);
    const b = await booking(c.userId, 1_000_000);
    const o = await order(c.userId, b.id, 1_000_000);

    // Taken off and put on again: works every time, nothing lost or doubled.
    await http.post(`${API}/checkout/${o}/fly-points`).set(auth(c.token)).send({ points: 4_000 }).expect(200);
    await http.delete(`${API}/checkout/${o}/wallet`).set(auth(c.token)).expect(200);
    expect(await balance(c.userId)).toBe(10_000);
    await http.post(`${API}/checkout/${o}/fly-points`).set(auth(c.token)).send({ points: 4_000 }).expect(200);
    expect(await balance(c.userId)).toBe(6_000);

    // Paid: the card is asked for the rest only.
    const row = await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: o } });
    const { payment } = mock.simulatePayment(row.gatewayOrderId);
    expect(payment.amountPaise).toBe(900_000);
    await payments.capture(o, payment);
    expect((await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: o } })).status).toBe('CAPTURED');

    // Refunded in full: INR 9,000 to the card, the INR 1,000 of points back as 4,000 points, nothing to the wallet.
    await t.app.get(RefundService).request({ requestRef: `test-${o}`, bookingId: b.id, amountPaise: 1_000_000, reason: 'Test cancellation' });
    await t.drain();
    expect(await balance(c.userId)).toBe(10_000);
    expect(await ledger.balance(c.userId)).toBe(0);

    // An unpaid payment that expires gives its points back too.
    const b2 = await booking(c.userId, 1_000_000);
    const o2 = await order(c.userId, b2.id, 1_000_000);
    await http.post(`${API}/checkout/${o2}/fly-points`).set(auth(c.token)).send({ points: 2_000 }).expect(200);
    expect(await payments.expireOrder(o2)).toBe(true);
    expect(await balance(c.userId)).toBe(10_000);
    expect(await ledger.verifyIntegrity()).toEqual({ ok: true, problems: [] });
  });

  it('puts points on a consultant payment link: the old link dies first, the new one asks for the rest', async () => {
    const c = await customer();
    await give(c.userId, 10_000);
    const b = await booking(c.userId, 2_000_000, { createdBy: adminId, priceApproval: 'APPROVED' });
    const sent = (await http.post(`${API}/ops/bookings/${b.ref}/payment-links`).set(auth(admin)).send({ kind: 'FULL' }).expect(200)).body;

    const view = (await http.get(`${API}/me/bookings/${b.ref}/payments`).set(auth(c.token)).expect(200)).body;
    expect(view.flyPoints).toEqual({ balance: 10_000, maxOnLink: 10_000, maxValuePaise: 250_000, minPoints: 100 });
    await http.post(`${API}/me/bookings/${b.ref}/fly-points`).set(auth(admin)).send({ points: 1_000 }).expect(404); // a consultant cannot spend them

    const used = (await http.post(`${API}/me/bookings/${b.ref}/fly-points`).set(auth(c.token)).send({ points: 10_000 }).expect(200)).body;
    expect(used.amountPaise).toBe(1_750_000);
    expect(mock.linkStatus((await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: sent.orderId } })).gatewayOrderId)).toBe('cancelled');
    expect(await balance(c.userId)).toBe(0);
    const after = (await http.get(`${API}/me/bookings/${b.ref}/payments`).set(auth(c.token)).expect(200)).body;
    expect(after.payLink).toMatchObject({ amountPaise: 1_750_000, pointsUsed: 10_000, pointsValuePaise: 250_000 });

    // The consultant sends a fresh link: the points on the old one come back.
    await http.post(`${API}/ops/bookings/${b.ref}/payment-links`).set(auth(admin)).send({ kind: 'FULL' }).expect(200);
    expect(await balance(c.userId)).toBe(10_000);
  });

  it('earns on money kept without GST, at the service rate, and takes points back after a refund', async () => {
    const c = await customer();
    await http.post(`${API}/admin/loyalty/rates`).set(auth(c.token)).send({ category: 'flights', paisePerPoint: 20_000 }).expect(403);
    await http.post(`${API}/admin/loyalty/rates`).set(auth(admin)).send({ category: 'flights', paisePerPoint: 20_000 }).expect(200);
    const b = await booking(c.userId, 1_180_000, { status: 'COMPLETED', paidPaise: 1_180_000, category: 'flights' });
    expect(await loyalty.earnForBooking(b.id)).toBe(50); // INR 10,000 before GST at 1 point per INR 200
    expect(await loyalty.earnForBooking(b.id)).toBe(0);

    // Half refunded after the trip: 25 points come back off the balance.
    await t.prisma.refund.create({ data: { id: uuid7(), requestRef: `r-${b.id}`, bookingId: b.id, amountPaise: 590_000, reason: 'Partial refund', status: 'PROCESSED' } });
    expect(await loyalty.reverseAfterRefund(b.id, 'r1')).toBe(25);
    expect(await loyalty.reverseAfterRefund(b.id, 'r1')).toBe(0);
    expect(await balance(c.userId)).toBe(25);

    // The club fee earns nothing.
    const club = await booking(c.userId, 500_000, { status: 'COMPLETED', paidPaise: 500_000, category: 'club' });
    expect(await loyalty.earnForBooking(club.id)).toBe(0);
    await http.post(`${API}/admin/loyalty/rates`).set(auth(admin)).send({ category: 'flights', paisePerPoint: 10_000 }).expect(200);
  });

  it('expires points 24 months on, oldest first, after one reminder', async () => {
    const c = await customer();
    await give(c.userId, 300);
    const lot = await t.prisma.loyaltyEntry.findFirstOrThrow({ where: { userId: c.userId, kind: 'ADJUST' } });
    expect(lot.remaining).toBe(300);
    expect(lot.expiresAt!.getTime()).toBeGreaterThan(Date.now() + 700 * DAY);

    await t.prisma.loyaltyEntry.update({ where: { id: lot.id }, data: { expiresAt: new Date(Date.now() + 10 * DAY) } });
    expect(await loyalty.remindExpiring()).toBeGreaterThanOrEqual(1);
    const reminded = t.jobs.filter((j) => j.name === 'loyalty.points_expiring' && j.data.userId === c.userId);
    expect(reminded).toHaveLength(1);
    expect(reminded[0]!.data.data.points).toBe(300);
    await loyalty.remindExpiring();
    expect(t.jobs.filter((j) => j.name === 'loyalty.points_expiring' && j.data.userId === c.userId)).toHaveLength(1);

    expect((await loyalty.summary(c.userId)).expiringSoon).toMatchObject({ points: 300 });
    expect(await loyalty.expirePoints(new Date(Date.now() + 11 * DAY))).toBeGreaterThanOrEqual(1);
    expect(await balance(c.userId)).toBe(0);
    expect(await t.prisma.loyaltyEntry.count({ where: { userId: c.userId, kind: 'EXPIRE' } })).toBe(1);
  });

  it('a new point value from settings applies only to points earned after it, and spending uses each at its own value', async () => {
    const defaults = (await http.get(`${API}/admin/loyalty/settings`).set(auth(admin)).expect(200)).body;
    expect(defaults).toMatchObject({ paisePer100Points: 2_500, maxShareBps: 2_000, minRedeemPoints: 100, expiryMonths: 24, expiryNoticeDays: 30 });
    const { paisePer100Points, maxShareBps, minRedeemPoints, expiryMonths, expiryNoticeDays } = defaults;
    const put = (body: Record<string, unknown>, token = admin) => http.put(`${API}/admin/loyalty/settings`).set(auth(token)).send({ paisePer100Points, maxShareBps, minRedeemPoints, expiryMonths, expiryNoticeDays, tiers: defaults.tiers.map(({ tier, minQualifyingPoints, earnBps }: any) => ({ tier, minQualifyingPoints, earnBps })), ...body });

    const c = await customer();
    await give(c.userId, 1_000); // at INR 0.25 a point: INR 250
    await put({ paisePer100Points: 25 }, c.token).expect(403); // admins only
    await put({ paisePer100Points: 200_000 }).expect(400);
    const backwards = defaults.tiers.map(({ tier, minQualifyingPoints, earnBps }: any) => ({ tier, earnBps, minQualifyingPoints: tier === 'GOLD' ? 10 : minQualifyingPoints }));
    expect(JSON.stringify((await put({ tiers: backwards }).expect(400)).body)).toMatch(/Gold must need more points than Silver/);

    // 100 Fly Points = INR 0.25 from now on.
    try {
      await put({ paisePer100Points: 25 }).expect(200);
      const history = (await http.get(`${API}/admin/loyalty/settings/history`).set(auth(admin)).expect(200)).body;
      expect(history[0].changes).toEqual([{ field: 'paisePer100Points', from: 2_500, to: 25 }]);

      await give(c.userId, 100_000); // at the new value: INR 250
      const lots = await t.prisma.loyaltyEntry.findMany({ where: { userId: c.userId, kind: 'ADJUST' }, orderBy: { createdAt: 'asc' } });
      expect(lots.map((l) => l.paisePer100Points)).toEqual([2_500, 25]); // the old lot kept its value
      expect((await loyalty.summary(c.userId)).valuePaise).toBe(50_000);

      // INR 10,000 booking: 20% is INR 2,000, but all 101,000 points are worth only INR 500.
      const b = await booking(c.userId, 1_000_000);
      const o = await order(c.userId, b.id, 1_000_000);
      const room = (await http.get(`${API}/checkout/${o}/fly-points`).set(auth(c.token)).expect(200)).body;
      expect(room).toMatchObject({ balance: 101_000, maxPoints: 101_000, maxValuePaise: 50_000 });
      expect((await http.get(`${API}/checkout/${o}/fly-points?points=50000`).set(auth(c.token)).expect(200)).body.valuePaise).toBe(37_250);

      // 50,000 points: the 1,000 old ones at INR 0.25 each (INR 250), then 49,000 new ones at INR 0.25 per 100 (INR 122.50).
      const used = (await http.post(`${API}/checkout/${o}/fly-points`).set(auth(c.token)).send({ points: 50_000 }).expect(200)).body;
      expect(used.points).toEqual({ points: 50_000, valuePaise: 37_250 });
      const row = await t.prisma.paymentOrder.findUniqueOrThrow({ where: { id: o } });
      const { payment } = mock.simulatePayment(row.gatewayOrderId);
      expect(payment.amountPaise).toBe(962_750);
      await payments.capture(o, payment);
      expect(await loyalty.paidOn(b.id)).toBe(37_250);

      // Refunded: the same points come back, each with the value it had.
      await t.app.get(RefundService).request({ requestRef: `test-${o}`, bookingId: b.id, amountPaise: 1_000_000, reason: 'Test cancellation' });
      await t.drain();
      expect(await balance(c.userId)).toBe(101_000);
      expect((await loyalty.summary(c.userId)).valuePaise).toBe(50_000);
      const back = await t.prisma.loyaltyEntry.findMany({ where: { userId: c.userId, kind: 'RETURN' } });
      expect(back.map((r) => [r.points, r.paisePer100Points]).sort()).toEqual([[1_000, 2_500], [49_000, 25]].sort());
      expect(await loyalty.paidOn(b.id)).toBe(0);
      expect(await ledger.balance(c.userId)).toBe(0);
      expect(await ledger.verifyIntegrity()).toEqual({ ok: true, problems: [] });
    } finally {
      await put({}).expect(200);
    }
  });
});
