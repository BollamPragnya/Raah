/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomInt, randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';
import { LedgerService } from '../wallet';
import { OffersService } from '../offers';
import { LoyaltyService } from './application/loyalty.service';

// These tests cover the old points-to-wallet button, which is off by default (Fly Points are spent at payment).
process.env.LOYALTY_WALLET_REDEEM_ENABLED = 'true';

const API = '/api/v1';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('loyalty (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let loyalty: LoyaltyService;
  let ledger: LedgerService;
  let admin: string;

  async function customer() {
    const phone = `9${randomInt(100_000_000, 999_999_999)}`;
    const otp = await http.post(`${API}/auth/otp/request`).send({ phone }).expect(200);
    const login = await http.post(`${API}/auth/otp/verify`).send({ phone, code: otp.body.devCode }).expect(200);
    return { token: login.body.accessToken as string, userId: login.body.user.id as string };
  }

  async function completedBooking(userId: string, paidPaise: number) {
    const id = uuid7();
    await t.prisma.booking.create({ data: { id, ref: `AF-26-${randomUUID().slice(0, 6).toUpperCase()}`, userId, status: 'COMPLETED', totalPaise: paidPaise, paidPaise } });
    return id;
  }

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    loyalty = t.app.get(LoyaltyService);
    ledger = t.app.get(LedgerService);
    const email = `fin-${randomUUID().slice(0, 6)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, roles: ['ADMIN'], staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    admin = (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken;
  });
  afterAll(async () => t.close());

  it('earns points once per completed booking, however often the event is replayed', async () => {
    const c = await customer();
    const b = await completedBooking(c.userId, 2_500_000); // INR 25,000 -> 250 points
    expect(await loyalty.earnForBooking(b)).toBe(250);
    expect(await loyalty.earnForBooking(b)).toBe(0);
    const me = await http.get(`${API}/me/loyalty`).set(auth(c.token)).expect(200);
    expect(me.body).toMatchObject({ points: 250, lifetimePoints: 250, tier: 'MEMBER', valuePaise: 6_250 });
    expect(me.body.next).toMatchObject({ tier: 'SILVER', pointsNeeded: 750 });
    expect(await t.prisma.loyaltyEntry.count({ where: { userId: c.userId } })).toBe(1);
  });

  it('turns points into wallet credit through the ledger, and cannot be redeemed twice in parallel', async () => {
    const c = await customer();
    await loyalty.earnForBooking(await completedBooking(c.userId, 5_000_000)); // 500 points
    await http.post(`${API}/me/loyalty/redeem`).set(auth(c.token)).set('Idempotency-Key', randomUUID()).send({ points: 50 }).expect(400); // below the minimum
    await http.post(`${API}/me/loyalty/redeem`).set(auth(c.token)).set('Idempotency-Key', randomUUID()).send({ points: 900 }).expect(400); // more than owned
    // 4 parallel requests for 300 of 500 points: exactly one can win
    const results = await Promise.all(Array.from({ length: 4 }, () => http.post(`${API}/me/loyalty/redeem`).set(auth(c.token)).set('Idempotency-Key', randomUUID()).send({ points: 300 })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await ledger.balance(c.userId)).toBe(7_500); // 300 points x 25 paise
    expect((await http.get(`${API}/me/loyalty`).set(auth(c.token)).expect(200)).body.points).toBe(200);
    expect(await ledger.verifyIntegrity()).toEqual({ ok: true, problems: [] });
  });

  it('moves a customer up a tier on qualifying points, pays the tier bonus, and demotes when points age out', async () => {
    const c = await customer();
    // 1,000 base points in one trip: INR 1,00,000
    await loyalty.earnForBooking(await completedBooking(c.userId, 10_000_000));
    expect((await loyalty.summary(c.userId)).tier).toBe('SILVER');
    // next trip earns the silver bonus (1.25x): INR 10,000 -> 125, not 100
    expect(await loyalty.earnForBooking(await completedBooking(c.userId, 1_000_000))).toBe(125);
    // a year and a day later the earlier points no longer qualify
    expect(await loyalty.refreshTier(c.userId, new Date(Date.now() + 366 * 86_400_000))).toBe('MEMBER');
    expect(await loyalty.tierOf(c.userId)).toBe('MEMBER');
  });

  it('gates a coupon to a tier, and ops can adjust points with a reason on record', async () => {
    const c = await customer();
    const code = `GOLD${randomUUID().slice(0, 5).toUpperCase()}`;
    await http.post(`${API}/admin/offers/coupons`).set(auth(admin)).send({ code, kind: 'PERCENT', valueBps: 1000, validFrom: new Date(Date.now() - 86_400_000).toISOString(), minTier: 'SILVER' }).expect(201);
    const offers = t.app.get(OffersService);
    const ctx = { userId: c.userId, orderAmountPaise: 1_000_000, items: [{ productType: 'PACKAGE', productId: uuid7(), amountPaise: 1_000_000 }], couponCode: code };
    const before = await offers.evaluate(ctx);
    expect(before.totalDiscountPaise).toBe(0);
    expect(before.rejected[0]!.reason).toMatch(/silver members/);
    await loyalty.earnForBooking(await completedBooking(c.userId, 100_000_000));
    expect((await offers.evaluate(ctx)).totalDiscountPaise).toBe(100_000);
    // anonymous callers are asked to sign in
    expect((await offers.evaluate({ ...ctx, userId: undefined })).rejected[0]!.reason).toMatch(/Sign in/);

    const other = await customer();
    await http.post(`${API}/admin/loyalty/adjust`).set(auth(admin)).send({ userId: other.userId, points: 500, note: 'Goodwill after delay' }).expect(200);
    await http.post(`${API}/admin/loyalty/adjust`).set(auth(admin)).send({ userId: other.userId, points: -900, note: 'Too many' }).expect(409);
    await http.post(`${API}/admin/loyalty/adjust`).set(auth(admin)).send({ userId: other.userId, points: 10, note: 'x' }).expect(400); // needs a real reason
    await http.post(`${API}/admin/loyalty/adjust`).set(auth(other.token)).send({ userId: other.userId, points: 500, note: 'Give myself points' }).expect(403);
    expect((await t.prisma.auditLog.findMany({ where: { entityId: other.userId, action: 'loyalty.adjust' } })).length).toBe(1);
    expect((await loyalty.summary(other.userId)).points).toBe(500);
  });
});
