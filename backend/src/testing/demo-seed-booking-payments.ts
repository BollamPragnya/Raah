/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Demo data for the booking, trips, payments and finance screens (Dev 1 and Dev 2). Runs once: it does nothing if the
 * demo customer below already exists. Everything is created through the real API, so it is what a person would have done.
 *
 * Customers (sign in with the mobile number; the OTP is shown on screen):
 *   9000000103  has a paid 3-traveller trip with other dates open          -> booking page: change date, add or cancel a traveller
 *   9000000104  has INR 5,000 in the wallet and a booking waiting to pay   -> checkout: "Use my wallet balance"
 * Staff:      finance@anytymfly.test / Finance#12345678        (finance settings, settlements, partner statements)
 * Partner:    partner@anytymfly.test / Partner#12345           (booking requests with answer-by timers, monthly statements)
 */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../common/crypto/hash';
import { uuid7 } from '../common/ids/uuid7';
import { normalizePhone } from '../modules/identity';
import { InventoryService } from '../modules/inventory';
import { GatewayRegistry, MockGateway } from '../modules/payments';
import { PayoutService } from '../modules/payouts/application/payout.service';
import { LedgerService, walletEntries } from '../modules/wallet';
import type { TestApp } from './app-harness';

const API = '/api/v1';
const DAY = 86_400_000;
const PDF = Buffer.from('%PDF-1.4\n% demo').toString('base64');
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

export const DEMO_PHONES = { trip: '9000000103', wallet: '9000000104', owner: '9000000105' };

export async function seedBookingAndPayments(t: TestApp, log: (m: string) => void = console.log): Promise<void> {
  const prisma = t.prisma;
  // Once per database: phones are stored normalised (+91...), so look the demo customer up the same way.
  if (await prisma.user.findUnique({ where: { phone: normalizePhone(DEMO_PHONES.trip)! } })) return;
  const http = request(t.app.getHttpServer());
  const inventory = t.app.get(InventoryService);
  const gateway = t.app.get(GatewayRegistry).get('mock') as MockGateway;

  async function customer(phone: string, name: string) {
    const otp = await http.post(`${API}/auth/otp/request`).send({ phone }).expect(200);
    const login = await http.post(`${API}/auth/otp/verify`).send({ phone, code: otp.body.devCode }).expect(200);
    await prisma.user.update({ where: { id: login.body.user.id }, data: { name } });
    return { phone, token: login.body.accessToken as string, userId: login.body.user.id as string };
  }
  async function staff(email: string, password: string, roles: string[], name: string) {
    if (!(await prisma.user.findUnique({ where: { email } }))) {
      await prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name, roles: roles as any, staff: { create: { passwordHash: await hashPassword(password), ipAllowlist: [] } } } });
    }
    return (await http.post(`${API}/auth/staff/login`).send({ email, password }).expect(200)).body.accessToken as string;
  }
  async function departures(slug: string) {
    const pkg = await prisma.package.findUniqueOrThrow({ where: { slug } });
    const deps = await prisma.departure.findMany({ where: { itemType: 'PACKAGE', itemId: pkg.id, date: { gt: new Date() } }, orderBy: { date: 'asc' } });
    return { pkg, deps };
  }
  const people = (n: number, tag: string) => Array.from({ length: n }, (_, i) => ({ firstName: `${tag}${i + 1}`, lastName: 'Demo', dob: '1990-05-01' }));

  async function book(c: { token: string; phone: string }, pkgId: string, departureId: string, adults: number, tag: string) {
    const items = [{ productType: 'PACKAGE', productId: pkgId, departureId, adults }];
    const quote = await http.post(`${API}/pricing/quote`).set(auth(c.token)).send({ items });
    if (quote.status !== 200) throw new Error(`Demo quote failed (${quote.status}): ${JSON.stringify(quote.body)}`);
    const q = quote.body;
    await http.delete(`${API}/cart`).set(auth(c.token)).expect(200);
    await http.post(`${API}/cart/items`).set(auth(c.token)).send(items[0]).expect(201);
    return (await http.post(`${API}/bookings`).set(auth(c.token)).set('Idempotency-Key', randomUUID()).send({ quoteId: q.quoteId, travellers: people(adults, tag), contact: { phone: c.phone } }).expect(201)).body;
  }
  async function pay(c: { token: string }, bookingId: string) {
    const order = (await http.post(`${API}/payments/orders`).set(auth(c.token)).set('Idempotency-Key', randomUUID()).send({ bookingId, plan: 'FULL' }).expect(201)).body;
    const { payment, signature } = gateway.simulatePayment(order.gatewayOrderId);
    await http.post(`${API}/payments/verify`).set(auth(c.token)).send({ orderId: order.orderId, gatewayPaymentId: payment.gatewayPaymentId, signature }).expect(200);
    await t.drain();
  }

  // -- a paid trip to change ------------------------------------------------------------
  const trip = await customer(DEMO_PHONES.trip, 'Demo Traveller (trip)');
  const goa = await departures('goa-beach-escape-4n');
  const tripBooking = await book(trip, goa.pkg.id, goa.deps[2]!.id, 3, 'Trip');
  await pay(trip, tripBooking.id);

  // -- a wallet and a booking to pay with it ---------------------------------------------------
  const walletUser = await customer(DEMO_PHONES.wallet, 'Demo Wallet');
  await t.app.get(LedgerService).post({ type: 'ADJUSTMENT', reference: `demo-wallet:${walletUser.userId}`, description: 'Demo balance', lines: walletEntries.adjustment(walletUser.userId, 500_000, 'CREDIT') });
  await book(walletUser, goa.pkg.id, goa.deps[3]!.id, 2, 'Wallet');

  // -- finance and a partner -------------------------------------------------------------------------
  const admin = await staff('admin@anytymfly.test', 'Admin#12345678', ['ADMIN'], 'Demo Admin');
  await staff('finance@anytymfly.test', 'Finance#12345678', ['FINANCE'], 'Demo Finance');
  await prisma.fxRate.upsert({ where: { currency: 'USD' }, create: { currency: 'USD', perInr: 0.012, source: 'demo', fetchedAt: new Date() }, update: { perInr: 0.012, fetchedAt: new Date() } });
  await prisma.currencySetting.upsert({ where: { id: 'default' }, create: { id: 'default', fxMarginBps: 200, staleHours: 720, enabledCurrencies: ['USD'] }, update: {} });

  const email = 'partner@anytymfly.test';
  if (!(await prisma.user.findUnique({ where: { email } }))) {
    const legalName = 'Blue Wave Diving Pvt Ltd';
    const reg = await http.post(`${API}/partner/register`).send({ legalName, displayName: 'Blue Wave Diving', type: 'ACTIVITY', ownerName: 'Ravi Menon', email, password: 'Partner#12345' }).expect(201);
    const token = (await http.post(`${API}/auth/partner/login`).send({ email, password: 'Partner#12345' }).expect(200)).body.accessToken as string;
    await http.put(`${API}/partner/me/bank`).set(auth(token)).send({ holder: legalName, bankName: 'HDFC', ifsc: 'HDFC0001234', accountNumber: '123456789012' }).expect(200);
    await http.post(`${API}/partner/me/agreement`).set(auth(token)).send({ name: legalName }).expect(200);
    const doc = await http.post(`${API}/partner/documents`).set(auth(token)).send({ kind: 'PAN', name: 'pan.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(201);
    await http.post(`${API}/admin/partner-accounts/documents/${doc.body.id}/review`).set(auth(admin)).send({ verdict: 'VERIFIED' }).expect(200);
    await http.post(`${API}/admin/partner-accounts/${reg.body.partnerId}/approve`).set(auth(admin)).send({ commissionBps: 1200 }).expect(200);
    const exp = await prisma.experience.findUniqueOrThrow({ where: { slug: 'goa-dolphin-cruise' } });
    await http.post(`${API}/admin/partner-accounts/${reg.body.partnerId}/products`).set(auth(admin)).send({ productType: 'EXPERIENCE', productId: exp.id }).expect(201);

    // booking requests at three points of the answer-by timer: on track, last 30 minutes (red), overdue
    const contact = await prisma.partnerContact.findFirstOrThrow({ where: { partnerId: reg.body.partnerId, productId: exp.id } });
    const ask = (guests: number, lead: string, minutesLeft: number, status: 'PENDING' | 'ESCALATED' = 'PENDING') =>
      prisma.confirmationRequest.create({
        data: { id: uuid7(), bookingId: uuid7(), partnerId: contact.id, tokenHash: `demo:${randomUUID()}`, status, summary: { bookingRef: `AF-26-${randomUUID().slice(0, 6).toUpperCase()}`, item: exp.title, guests, startDate: new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10), leadGuest: lead }, escalateAt: new Date(Date.now() + minutesLeft * 60_000) },
      });
    await ask(2, 'Anika', 95);
    await ask(4, 'Rohan', 18);
    await ask(3, 'Meera', -25, 'ESCALATED');

    // two months of earnings, for the statements
    const payouts = t.app.get(PayoutService);
    const when = [new Date(Date.now() - 45 * DAY), new Date(Date.now() - 40 * DAY), new Date(Date.now() - 12 * DAY), new Date(Date.now() - 3 * DAY)];
    for (const [i, accruedAt] of when.entries()) {
      const customerId = uuid7();
      await prisma.user.create({ data: { id: customerId, phone: `9${Math.floor(100_000_000 + Math.random() * 899_999_999)}`, roles: ['CUSTOMER'] } });
      const id = uuid7();
      const total = 150_000 + i * 60_000;
      await prisma.booking.create({
        data: { id, ref: `AF-26-D${randomUUID().slice(0, 5).toUpperCase()}`, userId: customerId, status: 'COMPLETED', totalPaise: total, items: { create: [{ id: uuid7(), productType: 'EXPERIENCE', productId: exp.id, title: exp.title, qty: 2, unitPricePaise: total / 2, totalPaise: total, status: 'COMPLETED', meta: {} }] } },
      });
      await payouts.accrueForBooking(id);
      await prisma.payable.updateMany({ where: { bookingId: id }, data: { accruedAt } });
    }
  }
  log('Demo data for booking, payments and finance created (see the header of src/testing/demo-seed-booking-payments.ts).');
}
