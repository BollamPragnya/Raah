/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomInt, randomUUID } from 'node:crypto';
import { uuid7 } from '../common/ids/uuid7';
import { InventoryService } from '../modules/inventory';
import { BookingLifecycleService } from '../modules/booking/application/booking-lifecycle.service';
import { GatewayRegistry, MockGateway } from '../modules/payments';
import { createTestApp, TestApp } from '../testing/app-harness';

const API = '/api/v1';
// This suite also books flights and hotels through the supplier adapters, which are enquiry-only by default.
process.env.PAYMENT_ENABLED_CATEGORIES = 'packages,experiences,cruises,flights,hotels';

describe('booking -> payment -> fulfilment -> cancellation (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let inventory: InventoryService;
  let gateway: MockGateway;

  let destinationId: string;

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    inventory = t.app.get(InventoryService);
    gateway = t.app.get(GatewayRegistry).get('mock') as MockGateway;

    // Catalogue + pricing rules the quote will use.
    const longAgo = new Date('2020-01-01');
    destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `goa-${randomUUID().slice(0, 8)}`, name: 'Goa', country: 'India', status: 'PUBLISHED' } });
    // Rules are versioned; make sure exactly one global markup / package GST rule is in force.
    await t.prisma.markupRule.updateMany({ where: { effectiveTo: null }, data: { effectiveTo: new Date() } });
    await t.prisma.taxRule.updateMany({ where: { effectiveTo: null }, data: { effectiveTo: new Date() } });
    await t.prisma.markupRule.create({ data: { id: uuid7(), name: 'default', scope: 'GLOBAL', kind: 'PERCENT', valueBps: 1000, effectiveFrom: longAgo } });
    await t.prisma.taxRule.create({ data: { id: uuid7(), code: 'GST', name: 'GST packages', productType: 'PACKAGE', region: 'ALL', rateBps: 500, effectiveFrom: longAgo } });
  });

  afterAll(async () => t.close());

  // -- helpers ---------------------------------------------------------------

  async function signUp() {
    const phone = `9${randomInt(100_000_000, 999_999_999)}`;
    const otp = await http.post(`${API}/auth/otp/request`).send({ phone }).expect(200);
    const login = await http.post(`${API}/auth/otp/verify`).send({ phone, code: otp.body.devCode }).expect(200);
    return { phone, token: login.body.accessToken as string, userId: login.body.user.id as string };
  }

  // Every scenario gets its own package + departure so tests never share inventory.
  const pkgOf = new Map<string, string>();
  async function newDeparture(total: number, daysAhead = 60) {
    const pkg = uuid7();
    await t.prisma.package.create({
      data: { id: pkg, slug: `goa-${randomUUID().slice(0, 10)}`, title: 'Goa 4N/5D', destinationId, durationDays: 5, durationNights: 4, basePricePaise: 1_000_000, status: 'PUBLISHED' },
    });
    const dep = await inventory.createDeparture({ itemType: 'PACKAGE', itemId: pkg, date: new Date(Date.now() + daysAhead * 86_400_000), total });
    pkgOf.set(dep.id, pkg);
    return dep;
  }

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const item = (departureId: string, adults = 2) => ({ productType: 'PACKAGE', productId: pkgOf.get(departureId)!, departureId, adults });
  const travellers = (n: number) => Array.from({ length: n }, (_, i) => ({ firstName: `Asha${i}`, lastName: 'Rao', dob: '1990-05-01' }));

  async function quote(token: string, departureId: string, adults = 2, couponCode?: string) {
    const res = await http.post(`${API}/pricing/quote`).set(auth(token)).send({ items: [item(departureId, adults)], couponCode }).expect(200);
    return res.body as { quoteId: string; totalPaise: number };
  }

  async function bookFrom(user: { token: string; phone: string }, departureId: string, adults = 2, key = randomUUID()) {
    const q = await quote(user.token, departureId, adults);
    await http.delete(`${API}/cart`).set(auth(user.token)).expect(200);
    await http.post(`${API}/cart/items`).set(auth(user.token)).send(item(departureId, adults)).expect(201);
    const res = await http
      .post(`${API}/bookings`)
      .set(auth(user.token))
      .set('Idempotency-Key', key)
      .send({ quoteId: q.quoteId, travellers: travellers(adults), contact: { phone: user.phone, email: 'asha@example.com' } });
    return { res, quote: q, key };
  }

  async function pay(user: { token: string }, bookingId: string, plan: 'FULL' | 'TOKEN' = 'FULL') {
    const order = await http.post(`${API}/payments/orders`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ bookingId, plan }).expect(201);
    const { payment, signature } = gateway.simulatePayment(order.body.gatewayOrderId);
    const verified = await http
      .post(`${API}/payments/verify`)
      .set(auth(user.token))
      .send({ orderId: order.body.orderId, gatewayPaymentId: payment.gatewayPaymentId, signature })
      .expect(200);
    await t.drain();
    return { order: order.body, payment, signature, verified: verified.body };
  }

  const getBooking = async (token: string, ref: string) => (await http.get(`${API}/bookings/${ref}`).set(auth(token)).expect(200)).body;
  const capacity = (departureId: string) => t.prisma.batchCapacity.findUniqueOrThrow({ where: { departureId } });

  // -- tests -----------------------------------------------------------------

  it('takes a customer from OTP login to a fulfilled booking and sold seats', async () => {
    const user = await signUp();
    const dep = await newDeparture(5);
    const { res, quote: q } = await bookFrom(user, dep.id, 2);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('HELD');
    expect(res.body.ref).toMatch(/^AF-\d{2}-[0-9A-Z]{6}$/);
    expect(res.body.totalPaise).toBe(q.totalPaise);
    // (2 x 10,000) + 10% service charge = 22,000 ; GST 5% = 1,100 ; total 23,100
    expect(q.totalPaise).toBe(2_310_000);
    expect(await capacity(dep.id)).toMatchObject({ held: 2, sold: 0 });

    const { verified } = await pay(user, res.body.id);
    expect(verified.status).toBe('CAPTURED');

    const booking = await getBooking(user.token, res.body.ref);
    expect(booking.status).toBe('FULFILLED'); // catalogue-only trip: vouchers issued immediately
    expect(booking.paidPaise).toBe(q.totalPaise);
    expect(booking.items.reduce((s: number, i: any) => s + i.totalPaise, 0)).toBe(q.totalPaise);
    expect(await capacity(dep.id)).toMatchObject({ held: 0, sold: 2 });

    const timeline = (await http.get(`${API}/bookings/${res.body.ref}`).set(auth(user.token))).body;
    expect(timeline.fraudDecision).toBeNull(); // never exposed to the customer

    // A GST invoice was issued for exactly what was charged, and a voucher/PDF job was queued.
    const invoice = await t.prisma.invoice.findFirstOrThrow({ where: { bookingId: res.body.id } });
    expect(invoice.number).toMatch(/^AF\/\d{4}-\d{2}\/\d{6}$/);
    expect(invoice.totalPaise).toBe(q.totalPaise);
    expect(invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise).toBe(invoice.gstPaise);
    expect(t.jobs.some((j) => j.queue === 'pdf-render' && j.data.id === invoice.id)).toBe(true);
    const mine = await http.get(`${API}/me/invoices`).set(auth(user.token)).expect(200);
    expect(mine.body.map((i: any) => i.number)).toContain(invoice.number);
  }, 60_000);

  it('processes a repeated gateway webhook exactly once', async () => {
    const user = await signUp();
    const dep = await newDeparture(5);
    const { res } = await bookFrom(user, dep.id, 1);
    const { order, payment } = await pay(user, res.body.id);

    const hook = gateway.buildWebhook('payment.captured', { payment }, 'evt-dup-1');
    for (let i = 0; i < 3; i++) {
      const r = await http.post(`${API}/webhooks/mock`).set(hook.headers).set('content-type', 'application/json').send(hook.body.toString('utf8'));
      expect({ i, status: r.status, body: r.body }).toMatchObject({ status: 200 });
    }
    await t.drain();
    const captured = await t.prisma.outboxEvent.count({ where: { name: 'payment.captured', aggregateId: res.body.id } });
    expect(captured).toBe(1);
    expect(await t.prisma.webhookInbox.count({ where: { eventId: 'evt-dup-1' } })).toBe(1);
    expect((await getBooking(user.token, res.body.ref)).paidPaise).toBe(order.amountPaise);
  }, 60_000);

  it('rejects a webhook with a bad signature', async () => {
    const hook = gateway.buildWebhook('payment.captured', { payment: { gatewayPaymentId: 'x', gatewayOrderId: 'y', status: 'CAPTURED', amountPaise: 1 } });
    await http.post(`${API}/webhooks/mock`).set({ ...hook.headers, 'x-mock-signature': 'deadbeef' }).set('content-type', 'application/json').send(hook.body).expect(400);
  });

  it('replays the original response for a repeated Idempotency-Key and creates one booking', async () => {
    const user = await signUp();
    const dep = await newDeparture(5);
    const { res, quote: q, key } = await bookFrom(user, dep.id, 1);
    expect(res.status).toBe(201);
    const again = await http
      .post(`${API}/bookings`)
      .set(auth(user.token))
      .set('Idempotency-Key', key)
      .send({ quoteId: q.quoteId, travellers: travellers(1), contact: { phone: user.phone, email: 'asha@example.com' } });
    expect(again.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.ref).toBe(res.body.ref);
    expect(await t.prisma.booking.count({ where: { userId: user.userId } })).toBe(1);

    // same key, different payload -> refused
    const reused = await http.post(`${API}/bookings`).set(auth(user.token)).set('Idempotency-Key', key).send({ quoteId: q.quoteId, travellers: travellers(1), contact: { phone: '9000000000' } });
    expect(reused.status).toBe(422);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
  }, 60_000);

  it('requires an Idempotency-Key for money-moving POSTs', async () => {
    const user = await signUp();
    const res = await http.post(`${API}/bookings`).set(auth(user.token)).send({ quoteId: 'x', travellers: travellers(1), contact: { phone: user.phone } });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('refuses a tampered quote and a cart changed after quoting', async () => {
    const user = await signUp();
    const dep = await newDeparture(5);
    const q = await quote(user.token, dep.id, 2);
    await http.delete(`${API}/cart`).set(auth(user.token));
    await http.post(`${API}/cart/items`).set(auth(user.token)).send(item(dep.id, 2));

    const forged = `${q.quoteId.split('.')[0]}.${'A'.repeat(43)}`;
    const bad = await http.post(`${API}/bookings`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ quoteId: forged, travellers: travellers(2), contact: { phone: user.phone } });
    expect(bad.body.code).toBe('PRC_QUOTE_INVALID');

    // customer sneaks an extra adult in after getting the 2-adult price
    await http.post(`${API}/cart/items`).set(auth(user.token)).send(item(dep.id, 3));
    const mismatch = await http.post(`${API}/bookings`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ quoteId: q.quoteId, travellers: travellers(2), contact: { phone: user.phone } });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.code).toBe('BKG_QUOTE_MISMATCH');
    expect(await capacity(dep.id)).toMatchObject({ held: 0, sold: 0 }); // nothing leaked
  }, 60_000);

  it('never oversells: 4 customers race for 3 seats', async () => {
    const dep = await newDeparture(3);
    const users = await Promise.all([signUp(), signUp(), signUp(), signUp()]);
    const quotes = await Promise.all(users.map((u) => quote(u.token, dep.id, 1)));
    await Promise.all(users.map(async (u) => {
      await http.delete(`${API}/cart`).set(auth(u.token));
      await http.post(`${API}/cart/items`).set(auth(u.token)).send(item(dep.id, 1));
    }));
    const results = await Promise.all(
      users.map((u, i) =>
        http.post(`${API}/bookings`).set(auth(u.token)).set('Idempotency-Key', randomUUID()).send({ quoteId: quotes[i]!.quoteId, travellers: travellers(1), contact: { phone: u.phone } }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'INV_SOLD_OUT')).toBe(true);
    expect(await capacity(dep.id)).toMatchObject({ held: 3, sold: 0 });
  }, 90_000);

  it('expires an unpaid booking after its hold lapses and frees the seats', async () => {
    const user = await signUp();
    const dep = await newDeparture(2);
    const { res } = await bookFrom(user, dep.id, 2);
    expect(await capacity(dep.id)).toMatchObject({ held: 2 });

    await t.prisma.booking.update({ where: { id: res.body.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    const expired = await t.app.get(BookingLifecycleService).expireUnpaid();
    expect(expired).toBeGreaterThanOrEqual(1);
    await t.drain();

    expect((await getBooking(user.token, res.body.ref)).status).toBe('EXPIRED');
    expect(await capacity(dep.id)).toMatchObject({ held: 0, sold: 0 });

    // The customer can no longer pay for it.
    const late = await http.post(`${API}/payments/orders`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ bookingId: res.body.id });
    expect(late.status).toBe(409);
  }, 60_000);

  it('refunds a late payment on an expired booking instead of confirming it', async () => {
    const user = await signUp();
    const dep = await newDeparture(2);
    const { res } = await bookFrom(user, dep.id, 1);
    const order = await http.post(`${API}/payments/orders`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ bookingId: res.body.id }).expect(201);

    await t.prisma.booking.update({ where: { id: res.body.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await t.app.get(BookingLifecycleService).expireUnpaid();

    const { payment, signature } = gateway.simulatePayment(order.body.gatewayOrderId); // customer was still on the gateway page
    await http.post(`${API}/payments/verify`).set(auth(user.token)).send({ orderId: order.body.orderId, gatewayPaymentId: payment.gatewayPaymentId, signature }).expect(200);
    await t.drain();

    expect((await getBooking(user.token, res.body.ref)).status).toBe('EXPIRED');
    const refund = await t.prisma.refund.findFirst({ where: { bookingId: res.body.id } });
    expect(refund).toMatchObject({ amountPaise: order.body.amountPaise, status: 'PROCESSED' });
  }, 60_000);

  it('cancels a paid booking: policy refund, seats back, booking REFUNDED', async () => {
    const user = await signUp();
    const dep = await newDeparture(5, 60);
    const { res, quote: q } = await bookFrom(user, dep.id, 2);
    await pay(user, res.body.id);
    expect(await capacity(dep.id)).toMatchObject({ sold: 2 });

    const preview = await http.get(`${API}/bookings/${res.body.ref}/cancellation-quote`).set(auth(user.token)).expect(200);
    expect(preview.body.refundPaise).toBe(Math.floor((q.totalPaise * 9000) / 10_000)); // 60 days out -> 90%

    const cancelled = await http
      .post(`${API}/bookings/${res.body.ref}/cancel`)
      .set(auth(user.token))
      .set('Idempotency-Key', randomUUID())
      .send({ scope: 'whole', reason: 'change of plans' })
      .expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    await t.drain();

    const after = await getBooking(user.token, res.body.ref);
    expect(after.status).toBe('REFUNDED');
    expect(after.refundedPaise).toBe(preview.body.refundPaise);
    expect(await capacity(dep.id)).toMatchObject({ held: 0, sold: 0 });

    // The refund is mirrored by a GST credit note against the original invoice.
    const invoice = await t.prisma.invoice.findFirstOrThrow({ where: { bookingId: res.body.id }, include: { creditNotes: true } });
    expect(invoice.creditNotes).toHaveLength(1);
    expect(invoice.creditNotes[0]!.amountPaise).toBe(preview.body.refundPaise);
    expect(invoice.creditNotes[0]!.number).toMatch(/^AF\/CN\/\d{4}-\d{2}\/\d{6}$/);
  }, 60_000);

  it('cancels one traveller: partial refund, one seat back, booking stays active', async () => {
    const user = await signUp();
    const dep = await newDeparture(5, 60);
    const { res, quote: q } = await bookFrom(user, dep.id, 2);
    await pay(user, res.body.id);

    const first = res.body.travellers[0].id;
    const out = await http
      .post(`${API}/bookings/${res.body.ref}/cancel`)
      .set(auth(user.token))
      .set('Idempotency-Key', randomUUID())
      .send({ scope: 'traveller', travellerId: first, reason: 'one person cannot travel' })
      .expect(200);
    await t.drain();

    expect(out.body.status).toBe('FULFILLED');
    expect(await capacity(dep.id)).toMatchObject({ sold: 1 });
    const refund = await t.prisma.refund.findFirst({ where: { bookingId: res.body.id } });
    expect(refund!.amountPaise).toBe(Math.floor((q.totalPaise / 2) * 0.9));
  }, 60_000);

  it('does not let one customer read or cancel another customer\'s booking', async () => {
    const owner = await signUp();
    const other = await signUp();
    const dep = await newDeparture(5);
    const { res } = await bookFrom(owner, dep.id, 1);
    await http.get(`${API}/bookings/${res.body.ref}`).set(auth(other.token)).expect(404);
    await http.post(`${API}/bookings/${res.body.ref}/cancel`).set(auth(other.token)).set('Idempotency-Key', randomUUID()).send({ scope: 'whole', reason: 'x' }).expect(403);
    await http.get(`${API}/bookings/${res.body.ref}`).expect(401);
  }, 60_000);

  it('offers a token payment for far-off trips and schedules the balance', async () => {
    const user = await signUp();
    const dep = await newDeparture(5, 90);
    const { res, quote: q } = await bookFrom(user, dep.id, 2);
    const { order } = await pay(user, res.body.id, 'TOKEN');
    expect(order.plan.kind).toBe('TOKEN');
    expect(order.amountPaise).toBe(Math.ceil((q.totalPaise * 0.25) / 100) * 100);

    const booking = await getBooking(user.token, res.body.ref);
    expect(booking.status).toBe('FULFILLED');
    expect(booking.paidPaise).toBe(order.amountPaise);
    const schedule = await t.prisma.paymentSchedule.findUniqueOrThrow({ where: { bookingId: res.body.id } });
    expect(schedule.tokenPaise + schedule.balancePaise).toBe(q.totalPaise);

    // pay the balance
    const bal = await pay(user, res.body.id);
    expect(bal.order.purpose).toBe('BALANCE');
    expect((await getBooking(user.token, res.body.ref)).paidPaise).toBe(q.totalPaise);
    expect((await t.prisma.paymentSchedule.findUniqueOrThrow({ where: { bookingId: res.body.id } })).status).toBe('PAID');
  }, 90_000);
  it('quotes, books and pays for a flight and a hotel from the supplier adapters', async () => {
    const user = await signUp();
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

    const flights = await http.get(`${API}/flights/search`).query({ origin: 'DEL', destination: 'GOI', date: day(30), adults: 1 }).expect(200);
    const flight = flights.body.offers[0];
    const hotels = await http.get(`${API}/hotels/search`).query({ destination: 'Goa', checkIn: day(30), checkOut: day(33), adults: 2 }).expect(200);
    const hotel = hotels.body.offers[0];

    // These items carry a supplier offer reference, not a catalogue UUID, as their productId.
    const flightItem = { productType: 'FLIGHT', productId: 'mock:flight', offerRef: flight.offerRef, adults: 1 };
    const hotelItem = { productType: 'HOTEL', productId: 'mock:hotel', offerRef: hotel.offerRef, adults: 2, rooms: 1, checkIn: hotel.checkIn, checkOut: hotel.checkOut };

    const q = await http.post(`${API}/pricing/quote`).set(auth(user.token)).send({ items: [flightItem, hotelItem] }).expect(200);
    // Our service charge and GST sit on top of the suppliers' own prices.
    expect(q.body.totalPaise).toBeGreaterThan(flight.totalPaise + hotel.totalPaise);
    expect(q.body.lines).toHaveLength(2);

    await http.delete(`${API}/cart`).set(auth(user.token)).expect(200);
    for (const it of [flightItem, hotelItem]) await http.post(`${API}/cart/items`).set(auth(user.token)).send(it).expect(201);

    const res = await http
      .post(`${API}/bookings`)
      .set(auth(user.token))
      .set('Idempotency-Key', randomUUID())
      .send({ quoteId: q.body.quoteId, travellers: travellers(2), contact: { phone: user.phone } });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('HELD');
    expect(res.body.totalPaise).toBe(q.body.totalPaise);

    await pay(user, res.body.id);
    const booking = await getBooking(user.token, res.body.ref);
    expect(['CONFIRMED', 'FULFILLED']).toContain(booking.status);
    expect(booking.paidPaise).toBe(q.body.totalPaise);
    expect(booking.items.map((i: any) => i.productType).sort()).toEqual(['FLIGHT', 'HOTEL']);
  }, 90_000);
});
