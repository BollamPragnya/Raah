/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomInt, randomUUID } from 'node:crypto';
import { hashPassword } from '../common/crypto/hash';
import { uuid7 } from '../common/ids/uuid7';
import { InventoryService } from '../modules/inventory';
import { BookingLifecycleService } from '../modules/booking/application/booking-lifecycle.service';
import { ConfirmBookingUseCase } from '../modules/booking/application/confirm-booking.use-case';
import { GatewayRegistry, MockGateway } from '../modules/payments';
import { createTestApp, TestApp } from '../testing/app-harness';

const API = '/api/v1';
const DAY = 86_400_000;

/**
 * Dev 1 - Booking and Trips: changing a booking, cancelling one
 * traveller, and the booking state-machine edges that the guide only implies.
 */
describe('booking and trips (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let inventory: InventoryService;
  let gateway: MockGateway;
  let destinationId: string;
  let admin: string;

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    inventory = t.app.get(InventoryService);
    gateway = t.app.get(GatewayRegistry).get('mock') as MockGateway;

    const longAgo = new Date('2020-01-01');
    destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `goa-${randomUUID().slice(0, 8)}`, name: 'Goa', country: 'India', status: 'PUBLISHED' } });
    await t.prisma.markupRule.updateMany({ where: { effectiveTo: null }, data: { effectiveTo: new Date() } });
    await t.prisma.taxRule.updateMany({ where: { effectiveTo: null }, data: { effectiveTo: new Date() } });
    await t.prisma.markupRule.create({ data: { id: uuid7(), name: 'default', scope: 'GLOBAL', kind: 'PERCENT', valueBps: 1000, effectiveFrom: longAgo } });
    await t.prisma.taxRule.create({ data: { id: uuid7(), code: 'GST', name: 'GST packages', productType: 'PACKAGE', region: 'ALL', rateBps: 500, effectiveFrom: longAgo } });

    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name: 'Ops', roles: ['ADMIN'] as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    admin = (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken;
  });

  afterAll(async () => t.close());

  // -- helpers ---------------------------------------------------------------

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function signUp() {
    const phone = `9${randomInt(100_000_000, 999_999_999)}`;
    const otp = await http.post(`${API}/auth/otp/request`).send({ phone }).expect(200);
    const login = await http.post(`${API}/auth/otp/verify`).send({ phone, code: otp.body.devCode }).expect(200);
    return { phone, token: login.body.accessToken as string, userId: login.body.user.id as string };
  }

  /** One package with several dated departures. Base price 10,000 per person; the price on a date can be overridden. */
  async function newTrip(departures: Array<{ days: number; total: number; costPaise?: number }>) {
    const pkg = uuid7();
    await t.prisma.package.create({
      data: { id: pkg, slug: `goa-${randomUUID().slice(0, 10)}`, title: 'Goa 4N/5D', destinationId, durationDays: 5, durationNights: 4, basePricePaise: 1_000_000, status: 'PUBLISHED' },
    });
    const deps = [];
    for (const d of departures) {
      const dep = await inventory.createDeparture({ itemType: 'PACKAGE', itemId: pkg, date: new Date(Date.now() + d.days * DAY), total: d.total });
      if (d.costPaise) await inventory.setRates([{ itemType: 'PACKAGE', itemId: pkg, date: dep.date, costPaise: d.costPaise }]);
      deps.push(dep);
    }
    return { pkg, deps };
  }

  const setRate = (pkg: string, date: Date, costPaise: number) => inventory.setRates([{ itemType: 'PACKAGE', itemId: pkg, date, costPaise }]);
  const item = (pkg: string, departureId: string, adults: number, options?: Record<string, unknown>) => ({ productType: 'PACKAGE', productId: pkg, departureId, adults, options });
  const people = (n: number, tag = 'Asha') => Array.from({ length: n }, (_, i) => ({ firstName: `${tag}${i}`, lastName: 'Rao', dob: '1990-05-01' }));

  async function book(user: { token: string; phone: string }, pkg: string, departureId: string, adults: number, extra: { existingHolds?: Record<string, string>; options?: Record<string, unknown> } = {}) {
    const q = (await http.post(`${API}/pricing/quote`).set(auth(user.token)).send({ items: [item(pkg, departureId, adults, extra.options)] }).expect(200)).body;
    await http.delete(`${API}/cart`).set(auth(user.token)).expect(200);
    await http.post(`${API}/cart/items`).set(auth(user.token)).send(item(pkg, departureId, adults, extra.options)).expect(201);
    return http
      .post(`${API}/bookings`)
      .set(auth(user.token))
      .set('Idempotency-Key', randomUUID())
      .send({ quoteId: q.quoteId, travellers: people(adults), contact: { phone: user.phone }, existingHolds: extra.existingHolds });
  }

  async function pay(user: { token: string }, bookingId: string) {
    const order = await http.post(`${API}/payments/orders`).set(auth(user.token)).set('Idempotency-Key', randomUUID()).send({ bookingId, plan: 'FULL' }).expect(201);
    const { payment, signature } = gateway.simulatePayment(order.body.gatewayOrderId);
    await http.post(`${API}/payments/verify`).set(auth(user.token)).send({ orderId: order.body.orderId, gatewayPaymentId: payment.gatewayPaymentId, signature }).expect(200);
    await t.drain();
    return order.body;
  }

  async function paidBooking(user: { token: string; phone: string }, pkg: string, departureId: string, adults: number) {
    const res = await book(user, pkg, departureId, adults);
    expect(res.status).toBe(201);
    await pay(user, res.body.id);
    return (await http.get(`${API}/bookings/${res.body.ref}`).set(auth(user.token)).expect(200)).body;
  }

  const getBooking = async (token: string, ref: string) => (await http.get(`${API}/bookings/${ref}`).set(auth(token)).expect(200)).body;
  const capacity = (departureId: string) => t.prisma.batchCapacity.findUniqueOrThrow({ where: { departureId } });
  const timeline = async (ref: string) => (await http.get(`${API}/admin/bookings/${ref}/timeline`).set(auth(admin)).expect(200)).body as Array<{ type: string; data: any }>;
  const modifyKey = () => ({ 'Idempotency-Key': randomUUID() });

  // -- D1-3: modify booking --------------------------------------------------------------

  describe('modify booking', () => {
    it('offers other dates and reports the change fee', async () => {
      const { pkg, deps } = await newTrip([{ days: 20, total: 5 }, { days: 50, total: 5 }, { days: 80, total: 1 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 2);
      const opts = (await http.get(`${API}/bookings/${booking.ref}/modify/options`).set(auth(user.token)).expect(200)).body;
      expect(opts.canChangeDate).toBe(true);
      expect(opts.feeBps).toBe(500); // 20 days out
      expect(opts.feePaise).toBe(Math.floor(booking.totalPaise * 0.05));
      // the 1-seat departure cannot take a party of two
      expect(opts.alternatives.map((a: any) => a.departureId)).toEqual([deps[1]!.id]);
      expect(opts.travellers).toEqual({ adults: 2, children: 0 });
    }, 90_000);

    it('moves to a pricier date: pay the difference plus fee, then the seats and trip date move', async () => {
      const { pkg, deps } = await newTrip([{ days: 20, total: 5 }, { days: 50, total: 5, costPaise: 1_500_000 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 2);
      const q = (await http.post(`${API}/bookings/${booking.ref}/modify/quote`).set(auth(user.token)).send({ departureId: deps[1]!.id }).expect(200)).body;
      // 2 x 15,000 x 1.1 x 1.05 = 34,650 now; was 23,100
      expect(q).toMatchObject({ currentTotalPaise: 2_310_000, newTotalPaise: 3_465_000, diffPaise: 1_155_000, feePaise: 115_500, netPaise: 1_270_500, action: 'PAY' });

      const out = await http.post(`${API}/bookings/${booking.ref}/modify`).set(auth(user.token)).set(modifyKey()).send({ departureId: deps[1]!.id, quoteHash: q.quoteHash }).expect(200);
      expect(out.body).toMatchObject({ action: 'PAY', diffPaise: 1_155_000, feePaise: 115_500, deltaPaise: 1_270_500, payUrl: `/bookings/${booking.ref}` });
      expect(await capacity(deps[0]!.id)).toMatchObject({ sold: 2 }); // nothing moves until paid

      const order = await pay(user, booking.id);
      expect(order.amountPaise).toBe(1_270_500);
      const after = await getBooking(user.token, booking.ref);
      expect(after).toMatchObject({ totalPaise: 3_465_000, paidPaise: 2_310_000 + 1_270_500 });
      expect(after.tripStartDate.slice(0, 10)).toBe(deps[1]!.date.toISOString().slice(0, 10));
      expect(await capacity(deps[0]!.id)).toMatchObject({ sold: 0 });
      expect(await capacity(deps[1]!.id)).toMatchObject({ sold: 2 });

      const events = (await timeline(booking.ref)).map((e) => e.type);
      expect(events.indexOf('modification_requested')).toBeGreaterThan(-1);
      expect(events.indexOf('modified')).toBeGreaterThan(events.indexOf('modification_requested'));
      expect((await timeline(booking.ref)).find((e) => e.type === 'modified')!.data).toMatchObject({ kind: 'CHANGE_DATE', feePaise: 115_500, toDepartureId: deps[1]!.id });
    }, 90_000);

    it('re-quotes when the price moved after the customer looked (409), and honours the new hash', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 5 }, { days: 90, total: 5, costPaise: 1_200_000 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 1);
      const q = (await http.post(`${API}/bookings/${booking.ref}/modify/quote`).set(auth(user.token)).send({ departureId: deps[1]!.id }).expect(200)).body;

      await setRate(pkg, deps[1]!.date, 1_400_000); // the supplier raised the price meanwhile
      const stale = await http.post(`${API}/bookings/${booking.ref}/modify`).set(auth(user.token)).set(modifyKey()).send({ departureId: deps[1]!.id, quoteHash: q.quoteHash });
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe('PRC_QUOTE_STALE');
      expect(stale.body.quote.newTotalPaise).toBeGreaterThan(q.newTotalPaise);
      expect(stale.body.quote.quoteHash).not.toBe(q.quoteHash);
      expect(await t.prisma.modification.count({ where: { bookingId: booking.id } })).toBe(0); // nothing was created

      const ok = await http.post(`${API}/bookings/${booking.ref}/modify`).set(auth(user.token)).set(modifyKey()).send({ departureId: deps[1]!.id, quoteHash: stale.body.quote.quoteHash }).expect(200);
      expect(ok.body.action).toBe('PAY');
      await http.post(`${API}/bookings/${booking.ref}/modify`).set(auth(user.token)).set(modifyKey()).send({ departureId: deps[1]!.id }).expect(409); // a change is already pending
    }, 90_000);

    it('refunds the difference minus the fee when the new date is cheaper', async () => {
      const { pkg, deps } = await newTrip([{ days: 20, total: 5, costPaise: 1_500_000 }, { days: 50, total: 5, costPaise: 1_000_000 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 2);
      expect(booking.totalPaise).toBe(3_465_000);
      const q = (await http.post(`${API}/bookings/${booking.ref}/modify/quote`).set(auth(user.token)).send({ departureId: deps[1]!.id }).expect(200)).body;
      // saves 11,550; fee 5% of 34,650 = 1,732.50
      expect(q).toMatchObject({ diffPaise: -1_155_000, feePaise: 173_250, netPaise: -981_750, action: 'REFUND', refundPaise: 981_750 });

      const out = await http.post(`${API}/bookings/${booking.ref}/modify`).set(auth(user.token)).set(modifyKey()).send({ departureId: deps[1]!.id, quoteHash: q.quoteHash }).expect(200);
      expect(out.body).toMatchObject({ action: 'REFUND', refundPaise: 981_750 });
      expect(out.body.booking.totalPaise).toBe(2_310_000);
      await t.drain();
      const refund = await t.prisma.refund.findFirstOrThrow({ where: { bookingId: booking.id } });
      expect(refund.amountPaise).toBe(981_750);
      expect((await getBooking(user.token, booking.ref)).refundedPaise).toBe(981_750);
      expect(await capacity(deps[0]!.id)).toMatchObject({ sold: 0 });
      expect(await capacity(deps[1]!.id)).toMatchObject({ sold: 2 });
    }, 90_000);

    it('adds a traveller on the same date, buying only the extra seat', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 3 }]);
      const dep = deps[0]!;
      const user = await signUp();
      const booking = await paidBooking(user, pkg, dep.id, 2); // 1 seat left: a full re-hold of 3 would not fit
      const q = (await http.post(`${API}/bookings/${booking.ref}/modify/quote`).set(auth(user.token)).send({ travellers: { adults: 3 } }).expect(200)).body;
      expect(q).toMatchObject({ kind: 'ADD_TRAVELLER', feePaise: 0, addedTravellers: 1, action: 'PAY', diffPaise: 1_155_000 });

      // details for the added traveller are required
      await http.post(`${API}/bookings/${booking.ref}/modify`).set(auth(user.token)).set(modifyKey()).send({ travellers: { adults: 3 }, quoteHash: q.quoteHash }).expect(400);
      await http.post(`${API}/bookings/${booking.ref}/modify`).set(auth(user.token)).set(modifyKey()).send({ travellers: { adults: 3 }, quoteHash: q.quoteHash, newTravellers: people(1, 'Extra') }).expect(200);
      await pay(user, booking.id);

      const after = await getBooking(user.token, booking.ref);
      expect(after.travellers.filter((x: any) => x.status === 'ACTIVE')).toHaveLength(3);
      expect(after.totalPaise).toBe(3_465_000);
      expect(await capacity(dep.id)).toMatchObject({ held: 0, sold: 3 });
    }, 90_000);

    it('refuses date changes close to departure, other customers, and removing travellers here', async () => {
      const { pkg, deps } = await newTrip([{ days: 5, total: 5 }, { days: 50, total: 5 }]);
      const user = await signUp();
      const other = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 2);
      const opts = (await http.get(`${API}/bookings/${booking.ref}/modify/options`).set(auth(user.token)).expect(200)).body;
      expect(opts.canChangeDate).toBe(false);
      expect(opts.dateChangeBlockedReason).toMatch(/close to departure/);
      await http.post(`${API}/bookings/${booking.ref}/modify/quote`).set(auth(user.token)).send({ departureId: deps[1]!.id }).expect(400);
      await http.post(`${API}/bookings/${booking.ref}/modify/quote`).set(auth(user.token)).send({ travellers: { adults: 1 } }).expect(400);
      await http.get(`${API}/bookings/${booking.ref}/modify/options`).set(auth(other.token)).expect(403);
    }, 90_000);
  });

  // -- D1-4: cancel one traveller ----------------------------------------------------------

  describe('cancel one traveller', () => {
    const cancelUrl = (ref: string, id: string) => `${API}/bookings/${ref}/travellers/${id}/cancel`;

    it('previews the refund with dryRun and the real cancel refunds exactly that', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 5 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 2);
      const who = booking.travellers[0].id;

      const preview = (await http.post(cancelUrl(booking.ref, who)).set(auth(user.token)).send({ dryRun: true }).expect(200)).body;
      expect(preview).toMatchObject({ dryRun: true, status: 'PREVIEW', refundPaise: Math.floor((booking.totalPaise / 2) * 0.9) });
      expect(await capacity(deps[0]!.id)).toMatchObject({ sold: 2 }); // a preview changes nothing
      expect((await getBooking(user.token, booking.ref)).travellers.every((x: any) => x.status === 'ACTIVE')).toBe(true);

      const done = (await http.post(cancelUrl(booking.ref, who)).set(auth(user.token)).send({ reason: 'cannot travel', expectedRefundPaise: preview.refundPaise }).expect(200)).body;
      expect(done).toMatchObject({ dryRun: false, status: 'CANCELLED', refundPaise: preview.refundPaise, bookingStatus: 'FULFILLED' });
      await t.drain();
      expect((await t.prisma.refund.findFirstOrThrow({ where: { bookingId: booking.id } })).amountPaise).toBe(preview.refundPaise);
      expect(await capacity(deps[0]!.id)).toMatchObject({ sold: 1 });
    }, 90_000);

    it('refuses to cancel if the refund is no longer the one that was shown', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 5 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 2);
      const r = await http.post(cancelUrl(booking.ref, booking.travellers[0].id)).set(auth(user.token)).send({ reason: 'cannot travel', expectedRefundPaise: 1 });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('PRC_QUOTE_STALE');
      expect(r.body.quote.refundPaise).toBeGreaterThan(1);
      expect(await capacity(deps[0]!.id)).toMatchObject({ sold: 2 });
    }, 90_000);

    it('keeps every traveller\'s share fixed, and a later whole cancel does not refund a leaver twice', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 6 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 3);
      const share = booking.totalPaise / 3;
      const ids = booking.travellers.map((x: any) => x.id);

      for (const id of ids.slice(0, 2)) {
        const preview = (await http.post(cancelUrl(booking.ref, id)).set(auth(user.token)).send({ dryRun: true }).expect(200)).body;
        expect(preview.refundPaise).toBe(Math.floor(share * 0.9)); // the 2nd leaver is not refunded 1/2 of what is left
        await http.post(cancelUrl(booking.ref, id)).set(auth(user.token)).send({ reason: 'cannot travel', expectedRefundPaise: preview.refundPaise }).expect(200);
      }
      const whole = (await http.get(`${API}/bookings/${booking.ref}/cancellation-quote`).set(auth(user.token)).expect(200)).body;
      expect(whole.refundPaise).toBe(Math.floor(share * 0.9)); // only the last traveller's slice is left
      await t.drain();
      expect(await capacity(deps[0]!.id)).toMatchObject({ sold: 1 });
    }, 90_000);

    it('puts traveller cancels in the admin timeline in order, with the traveller named', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 5 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 3);
      for (const t2 of booking.travellers.slice(0, 2)) {
        await http.post(cancelUrl(booking.ref, t2.id)).set(auth(user.token)).send({ reason: 'cannot travel' }).expect(200);
      }
      const events = await timeline(booking.ref);
      const partial = events.filter((e) => e.type === 'partial_cancel');
      expect(partial.map((e) => e.data.travellerName)).toEqual([`${booking.travellers[0].firstName} ${booking.travellers[0].lastName}`, `${booking.travellers[1].firstName} ${booking.travellers[1].lastName}`]);
      expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['created', 'payment_captured', 'partial_cancel']));
      const at = (await http.get(`${API}/admin/bookings/${booking.ref}/timeline`).set(auth(admin))).body.map((e: any) => Date.parse(e.at));
      expect([...at].sort((a, b) => a - b)).toEqual(at);
    }, 90_000);

    it('will not modify a booking after a traveller has left', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 5 }, { days: 90, total: 5 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 2);
      await http.post(cancelUrl(booking.ref, booking.travellers[0].id)).set(auth(user.token)).send({ reason: 'cannot travel' }).expect(200);
      const opts = (await http.get(`${API}/bookings/${booking.ref}/modify/options`).set(auth(user.token)).expect(200)).body;
      expect(opts.canChangeDate).toBe(false);
      await http.post(`${API}/bookings/${booking.ref}/modify/quote`).set(auth(user.token)).send({ departureId: deps[1]!.id }).expect(400);
    }, 90_000);
  });

  // -- D1-5: the state-machine edges the guide only implies ---------------------------------------

  describe('inferred state edges', () => {
    it('HELD -> EXPIRED when the hold lapses: seats go back and the timeline says why', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 2 }]);
      const user = await signUp();
      const res = await book(user, pkg, deps[0]!.id, 2);
      expect(res.body.status).toBe('HELD');
      expect(await capacity(deps[0]!.id)).toMatchObject({ held: 2 });

      expect(await t.app.get(BookingLifecycleService).expireOne(res.body.id, 'HOLD_LAPSED')).toBe(true);
      await t.drain();
      expect((await getBooking(user.token, res.body.ref)).status).toBe('EXPIRED');
      expect(await capacity(deps[0]!.id)).toMatchObject({ held: 0, sold: 0 });
      const ev = (await timeline(res.body.ref)).find((e: any) => e.type === 'hold_lapsed') as any;
      expect(ev).toMatchObject({ type: 'hold_lapsed' });
      // a second lapse is a no-op, never a second transition
      expect(await t.app.get(BookingLifecycleService).expireOne(res.body.id, 'HOLD_LAPSED')).toBe(false);
    }, 90_000);

    it('HELD -> EXPIRED when the customer abandons before paying, and EXPIRED is final', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 2 }]);
      const user = await signUp();
      const res = await book(user, pkg, deps[0]!.id, 1);
      const out = await http.post(`${API}/bookings/${res.body.ref}/cancel`).set(auth(user.token)).set(modifyKey()).send({ scope: 'whole', reason: 'changed my mind' }).expect(200);
      expect(out.body.status).toBe('EXPIRED');
      expect((await timeline(res.body.ref)).some((e: any) => e.type === 'abandoned')).toBe(true);
      await http.post(`${API}/bookings/${res.body.ref}/cancel`).set(auth(user.token)).set(modifyKey()).send({ scope: 'whole', reason: 'again' }).expect(409);
    }, 90_000);

    it('CONFIRMED -> CANCELLED when the supplier fails after payment: full refund, then REFUNDED', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 2 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 2);
      // catalogue trips go straight to FULFILLED; put it back to CONFIRMED, the state the saga owns
      await t.prisma.booking.update({ where: { id: booking.id }, data: { status: 'CONFIRMED' } });
      await t.app.get(ConfirmBookingUseCase).compensate(booking.id, 'supplier could not confirm');
      await t.drain();

      const after = await getBooking(user.token, booking.ref);
      expect(after.status).toBe('REFUNDED');
      expect(after.refundedPaise).toBe(booking.paidPaise);
      expect(await capacity(deps[0]!.id)).toMatchObject({ sold: 0 });
      const events = await timeline(booking.ref);
      const cancelled = events.find((e: any) => e.type === 'supplier_failed') as any;
      expect(cancelled).toMatchObject({ type: 'supplier_failed', from: 'CONFIRMED', to: 'CANCELLED' });
      expect(events.map((e: any) => e.to)).toContain('REFUNDED');
    }, 90_000);

    it('ignores the supplier-failure saga for a booking that is not CONFIRMED', async () => {
      const { pkg, deps } = await newTrip([{ days: 60, total: 2 }]);
      const user = await signUp();
      const booking = await paidBooking(user, pkg, deps[0]!.id, 1);
      expect(booking.status).toBe('FULFILLED');
      await t.app.get(ConfirmBookingUseCase).compensate(booking.id, 'late failure');
      expect((await getBooking(user.token, booking.ref)).status).toBe('FULFILLED');
    }, 90_000);
  });
});
