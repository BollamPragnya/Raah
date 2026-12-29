/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomInt, randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';
import { BookingLifecycleService } from '../booking/application/booking-lifecycle.service';
import { InventoryService } from '../inventory';
import { GatewayRegistry, MockGateway } from '../payments';

const API = '/api/v1';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const tokenOf = (url: string) => url.split('/').pop()!;

describe('group split-pay and booking transfer (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let inventory: InventoryService;
  let gateway: MockGateway;
  let destinationId: string;
  let ops: string;
  const pkgOf = new Map<string, string>();

  type Person = { token: string; phone: string; userId: string };

  async function signUp(): Promise<Person> {
    const phone = `9${randomInt(100_000_000, 999_999_999)}`;
    const otp = await http.post(`${API}/auth/otp/request`).send({ phone }).expect(200);
    const login = await http.post(`${API}/auth/otp/verify`).send({ phone, code: otp.body.devCode }).expect(200);
    return { phone, token: login.body.accessToken, userId: login.body.user.id };
  }

  async function newDeparture(total = 10, daysAhead = 60) {
    const pkg = uuid7();
    await t.prisma.package.create({ data: { id: pkg, slug: `g-${randomUUID().slice(0, 10)}`, title: 'Group trip', destinationId, durationDays: 5, durationNights: 4, basePricePaise: 1_000_000, status: 'PUBLISHED' } });
    const dep = await inventory.createDeparture({ itemType: 'PACKAGE', itemId: pkg, date: new Date(Date.now() + daysAhead * 86_400_000), total });
    pkgOf.set(dep.id, pkg);
    return dep;
  }

  async function held(user: Person, depId: string, adults = 3) {
    const item = { productType: 'PACKAGE', productId: pkgOf.get(depId)!, departureId: depId, adults };
    const q = (await http.post(`${API}/pricing/quote`).set(auth(user.token)).send({ items: [item] }).expect(200)).body;
    await http.delete(`${API}/cart`).set(auth(user.token)).expect(200);
    await http.post(`${API}/cart/items`).set(auth(user.token)).send(item).expect(201);
    const res = await http
      .post(`${API}/bookings`)
      .set(auth(user.token))
      .set('Idempotency-Key', randomUUID())
      .send({ quoteId: q.quoteId, travellers: Array.from({ length: adults }, (_, i) => ({ firstName: `Pal${i}`, lastName: 'Rao', dob: '1990-05-01' })), contact: { phone: user.phone, email: 'org@example.com' } })
      .expect(201);
    return res.body as { id: string; ref: string; totalPaise: number };
  }

  /** A member opens their link and pays at the (mock) gateway. */
  async function memberPays(token: string) {
    const order = (await http.post(`${API}/group-pay/${token}/order`).expect(200)).body;
    const { payment, signature } = gateway.simulatePayment(order.gatewayOrderId);
    const out = await http.post(`${API}/group-pay/${token}/verify`).send({ orderId: order.orderId, gatewayPaymentId: payment.gatewayPaymentId, signature }).expect(200);
    await t.drain();
    return { order, out: out.body };
  }

  const booking = (id: string) => t.prisma.booking.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    inventory = t.app.get(InventoryService);
    gateway = t.app.get(GatewayRegistry).get('mock') as MockGateway;
    destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `goa-${randomUUID().slice(0, 8)}`, name: 'Goa', country: 'India', status: 'PUBLISHED' } });
    const longAgo = new Date('2020-01-01');
    await t.prisma.markupRule.updateMany({ where: { effectiveTo: null }, data: { effectiveTo: new Date() } });
    await t.prisma.taxRule.updateMany({ where: { effectiveTo: null }, data: { effectiveTo: new Date() } });
    await t.prisma.markupRule.create({ data: { id: uuid7(), name: 'default', scope: 'GLOBAL', kind: 'PERCENT', valueBps: 1000, effectiveFrom: longAgo } });
    await t.prisma.taxRule.create({ data: { id: uuid7(), code: 'GST', name: 'GST packages', productType: 'PACKAGE', region: 'ALL', rateBps: 500, effectiveFrom: longAgo } });
    const email = `ops-${randomUUID().slice(0, 6)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, roles: ['SUPPORT_AGENT'], staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    ops = (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken;
  });
  afterAll(async () => t.close());

  it('confirms the booking only when every member has paid their share', async () => {
    const org = await signUp();
    const dep = await newDeparture();
    const b = await held(org, dep.id, 3);
    const g = await http.post(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).send({ splitBetween: 3, names: ['Asha', 'Ravi', 'Meena'] }).expect(201);
    expect(g.body.shares.map((s: any) => s.amountPaise).reduce((a: number, x: number) => a + x, 0)).toBe(b.totalPaise);
    expect(g.body.links).toHaveLength(3);
    expect(JSON.stringify(g.body.shares)).not.toContain('tokenHash');
    // seats are held well beyond 15 minutes
    expect((await booking(b.id)).holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    await http.post(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).send({ splitBetween: 2 }).expect(409); // already split

    const tokens = g.body.links.map((l: any) => tokenOf(l.url));
    const peek = await http.get(`${API}/group-pay/${tokens[0]}`).expect(200);
    expect(peek.body).toMatchObject({ memberName: 'Asha', canPay: true, status: 'PENDING' });
    expect(peek.body.trip.ref).toBe(b.ref);
    await http.get(`${API}/group-pay/${'x'.repeat(40)}`).expect(410); // not a real link

    await memberPays(tokens[0]);
    await memberPays(tokens[1]);
    let row = await booking(b.id);
    expect(row.status).toBe('HELD');
    expect(row.paidPaise).toBe(g.body.shares[0].amountPaise + g.body.shares[1].amountPaise);
    expect((await http.get(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).expect(200)).body.progress).toMatchObject({ paidShares: 2, totalShares: 3 });

    await memberPays(tokens[2]);
    row = await booking(b.id);
    expect(row.status).toMatch(/CONFIRMED|FULFILLED/);
    expect(row.paidPaise).toBe(b.totalPaise);
    expect(await t.prisma.batchCapacity.findUniqueOrThrow({ where: { departureId: dep.id } })).toMatchObject({ sold: 3, held: 0 });
    const done = await http.get(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).expect(200);
    expect(done.body.status).toBe('COMPLETE');
    // a paid link cannot be paid again
    await http.post(`${API}/group-pay/${tokens[0]}/order`).expect(409);
  });

  it('lets the shared page simulate a payment in development, only for the member\'s own order', async () => {
    const org = await signUp();
    const b = await held(org, (await newDeparture()).id, 2);
    const g = await http.post(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).send({ splitBetween: 2 }).expect(201);
    const [t1, t2] = g.body.links.map((l: any) => tokenOf(l.url));
    const o1 = (await http.post(`${API}/group-pay/${t1}/order`).expect(200)).body;
    const o2 = (await http.post(`${API}/group-pay/${t2}/order`).expect(200)).body;
    await http.post(`${API}/group-pay/${t1}/dev-simulate`).send({ orderId: o2.orderId }).expect(404); // someone else's order
    const sim = (await http.post(`${API}/group-pay/${t1}/dev-simulate`).send({ orderId: o1.orderId }).expect(200)).body;
    await http.post(`${API}/group-pay/${t1}/verify`).send({ orderId: o1.orderId, gatewayPaymentId: sim.gatewayPaymentId, signature: sim.signature }).expect(200);
    await t.drain();
    expect((await t.prisma.groupShare.findFirstOrThrow({ where: { paymentOrderId: o1.orderId } })).status).toBe('PAID');
    // a member cannot pay with a payment made for another order
    await http.post(`${API}/group-pay/${t2}/verify`).send({ orderId: o1.orderId, gatewayPaymentId: sim.gatewayPaymentId, signature: sim.signature }).expect(404);
  });

  it('rejects shares that do not add up, and strangers', async () => {
    const org = await signUp();
    const other = await signUp();
    const b = await held(org, (await newDeparture()).id, 2);
    await http.post(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).send({ members: [{ name: 'A', amountPaise: 100_000 }, { name: 'B', amountPaise: 100_000 }] }).expect(400);
    await http.post(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).send({ members: [{ name: 'A', amountPaise: b.totalPaise - 50_000 }, { name: 'B', amountPaise: 50_000 }] }).expect(201);
    await http.get(`${API}/group-bookings/${b.ref}`).set(auth(other.token)).expect(404);
    await http.post(`${API}/group-bookings/${b.ref}/cancel`).set(auth(other.token)).expect(404);
  });

  it('refunds the shares already paid, and frees the seats, when time runs out', async () => {
    const org = await signUp();
    const dep = await newDeparture(5);
    const b = await held(org, dep.id, 2);
    const g = await http.post(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).send({ splitBetween: 2 }).expect(201);
    const tokens = g.body.links.map((l: any) => tokenOf(l.url));
    await memberPays(tokens[0]);
    const paid = (await booking(b.id)).paidPaise;
    expect(paid).toBeGreaterThan(0);
    // time passes with the second member never paying
    await t.prisma.booking.update({ where: { id: b.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await t.app.get(BookingLifecycleService).expireUnpaid();
    await t.drain();
    expect((await booking(b.id)).status).toBe('EXPIRED');
    expect(await t.prisma.batchCapacity.findUniqueOrThrow({ where: { departureId: dep.id } })).toMatchObject({ held: 0, sold: 0 });
    const refunds = await t.prisma.refund.findMany({ where: { bookingId: b.id } });
    expect(refunds.reduce((a, r) => a + r.amountPaise, 0)).toBe(paid);
    expect(refunds.every((r) => r.status === 'PROCESSED')).toBe(true);
    const view = (await http.get(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).expect(200)).body;
    expect(view.status).toBe('EXPIRED');
    // and the unpaid link is dead
    const peek = await http.get(`${API}/group-pay/${tokens[1]}`).expect(200);
    expect(peek.body.canPay).toBe(false);
    await http.post(`${API}/group-pay/${tokens[1]}/order`).expect(409);
  });

  it('lets the organiser cancel a split, which also refunds what was paid', async () => {
    const org = await signUp();
    const b = await held(org, (await newDeparture()).id, 2);
    const g = await http.post(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).send({ splitBetween: 2 }).expect(201);
    await memberPays(tokenOf(g.body.links[0].url));
    const paid = (await booking(b.id)).paidPaise;
    await http.post(`${API}/group-bookings/${b.ref}/cancel`).set(auth(org.token)).expect(200);
    await t.drain();
    expect((await booking(b.id)).status).toBe('EXPIRED');
    expect((await t.prisma.refund.findMany({ where: { bookingId: b.id } })).reduce((a, r) => a + r.amountPaise, 0)).toBe(paid);
  });

  it('replaces a lost link: the old one stops working', async () => {
    const org = await signUp();
    const b = await held(org, (await newDeparture()).id, 2);
    const g = await http.post(`${API}/group-bookings/${b.ref}`).set(auth(org.token)).send({ splitBetween: 2 }).expect(201);
    const oldToken = tokenOf(g.body.links[0].url);
    const r = await http.post(`${API}/group-bookings/${b.ref}/shares/${g.body.links[0].shareId}/resend`).set(auth(org.token)).expect(200);
    await http.get(`${API}/group-pay/${oldToken}`).expect(410);
    await http.get(`${API}/group-pay/${tokenOf(r.body.url)}`).expect(200);
  });

  describe('transfer', () => {
    async function confirmed(owner: Person, daysAhead = 60) {
      const dep = await newDeparture(10, daysAhead);
      const b = await held(owner, dep.id, 1);
      const order = (await http.post(`${API}/payments/orders`).set(auth(owner.token)).set('Idempotency-Key', randomUUID()).send({ bookingId: b.id, plan: 'FULL' }).expect(201)).body;
      const { payment, signature } = gateway.simulatePayment(order.gatewayOrderId);
      await http.post(`${API}/payments/verify`).set(auth(owner.token)).send({ orderId: order.orderId, gatewayPaymentId: payment.gatewayPaymentId, signature }).expect(200);
      await t.drain();
      return b;
    }

    it('moves a confirmed trip to another customer and keeps a record', async () => {
      const from = await signUp();
      const to = await signUp();
      const b = await confirmed(from);
      await http.post(`${API}/bookings/${b.ref}/transfer`).set(auth(from.token)).send({ toPhone: '9000000002' }).expect(404); // no such account
      await http.post(`${API}/bookings/${b.ref}/transfer`).set(auth(to.token)).send({ toPhone: from.phone }).expect(404); // not theirs yet
      await http.post(`${API}/bookings/${b.ref}/transfer`).set(auth(from.token)).send({ toPhone: from.phone }).expect(400); // to themselves
      await http.post(`${API}/bookings/${b.ref}/transfer`).set(auth(from.token)).send({ toPhone: to.phone, note: 'Gift for my sister' }).expect(200);
      expect((await booking(b.id)).userId).toBe(to.userId);
      await http.get(`${API}/bookings/${b.ref}`).set(auth(to.token)).expect(200);
      await http.get(`${API}/bookings/${b.ref}`).set(auth(from.token)).expect(404);
      expect(await t.prisma.bookingTransfer.count({ where: { bookingId: b.id, fromUserId: from.userId, toUserId: to.userId } })).toBe(1);
      expect((await t.prisma.auditLog.findMany({ where: { entityId: b.id, action: 'booking.transfer' } })).length).toBe(1);
      // the previous owner cannot do it again
      await http.post(`${API}/bookings/${b.ref}/transfer`).set(auth(from.token)).send({ toPhone: to.phone }).expect(404);
    });

    it('refuses trips that are about to leave and bookings that are not confirmed', async () => {
      const from = await signUp();
      const to = await signUp();
      const soon = await confirmed(from, 1);
      const res = await http.post(`${API}/bookings/${soon.ref}/transfer`).set(auth(from.token)).send({ toPhone: to.phone }).expect(409);
      expect(res.body.detail).toMatch(/48 hours/);
      const unpaid = await held(from, (await newDeparture()).id, 1);
      await http.post(`${API}/bookings/${unpaid.ref}/transfer`).set(auth(from.token)).send({ toPhone: to.phone }).expect(409);
    });

    it('lets support transfer on a customer\'s behalf, on the record', async () => {
      const from = await signUp();
      const to = await signUp();
      const b = await confirmed(from);
      await http.post(`${API}/admin/bookings/${b.ref}/transfer`).set(auth(from.token)).send({ toPhone: to.phone }).expect(403);
      await http.post(`${API}/admin/bookings/${b.ref}/transfer`).set(auth(ops)).send({ toPhone: to.phone, note: 'Customer asked by phone' }).expect(200);
      expect((await booking(b.id)).userId).toBe(to.userId);
      expect((await t.prisma.auditLog.findMany({ where: { entityId: b.id, action: 'booking.transfer.staff' } })).length).toBe(1);
    });
  });
});
