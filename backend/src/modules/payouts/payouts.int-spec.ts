/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';
import { LedgerService } from '../wallet';
import { PayoutService } from './application/payout.service';

const API = '/api/v1';
const PDF = Buffer.from('%PDF-1.4\n% test').toString('base64');
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('payouts (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let payouts: PayoutService;
  let ledger: LedgerService;
  let destinationId: string;
  let adminA: string;
  let adminB: string;

  async function staffToken(roles: string[]) {
    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name: 'Fin', roles: roles as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    return (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken as string;
  }

  /** `bank: false` leaves the account active but without bank details. */
  async function partnerWithProduct(opts: { bank?: boolean; commissionBps?: number } = {}) {
    const { bank = true, commissionBps = 1000 } = opts;
    const email = `p-${randomUUID().slice(0, 8)}@example.com`;
    const legalName = `Pay Co ${randomUUID().slice(0, 4)} Ltd`;
    const reg = await http.post(`${API}/partner/register`).send({ legalName, displayName: 'Pay Co', type: 'ACTIVITY', ownerName: 'Ravi', email, password: 'Partner#12345' }).expect(201);
    const token = (await http.post(`${API}/auth/partner/login`).send({ email, password: 'Partner#12345' }).expect(200)).body.accessToken as string;
    await http.post(`${API}/partner/me/agreement`).set(auth(token)).send({ name: legalName }).expect(200);
    // Bank details are required for approval; a partner "without bank" has them removed afterwards, as can happen on a data fix.
    await http.put(`${API}/partner/me/bank`).set(auth(token)).send({ holder: legalName, bankName: 'HDFC', ifsc: 'HDFC0001234', accountNumber: '123456789012' }).expect(200);
    const doc = await http.post(`${API}/partner/documents`).set(auth(token)).send({ kind: 'PAN', name: 'pan.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(201);
    await http.post(`${API}/admin/partner-accounts/documents/${doc.body.id}/review`).set(auth(adminA)).send({ verdict: 'VERIFIED' }).expect(200);
    await http.post(`${API}/admin/partner-accounts/${reg.body.partnerId}/approve`).set(auth(adminA)).send({ commissionBps }).expect(200);
    if (!bank) await t.prisma.partner.update({ where: { id: reg.body.partnerId }, data: { bankAccountLast4: null, bankAccountEnc: null } });
    const exp = await t.prisma.experience.create({ data: { id: uuid7(), slug: `p-${randomUUID().slice(0, 8)}`, title: 'Partner trip', destinationId, basePricePaise: 100_000, status: 'PUBLISHED' } });
    await http.post(`${API}/admin/partner-accounts/${reg.body.partnerId}/products`).set(auth(adminA)).send({ productType: 'EXPERIENCE', productId: exp.id }).expect(201);
    return { id: reg.body.partnerId as string, token, productId: exp.id };
  }

  /** A completed booking straight in the database; payouts only read it. */
  async function completedBooking(items: Array<{ productType: string; productId: string; totalPaise: number; status?: string }>) {
    const user = uuid7();
    await t.prisma.user.create({ data: { id: user, phone: `9${Math.floor(100_000_000 + Math.random() * 899_999_999)}`, roles: ['CUSTOMER'] } });
    const id = uuid7();
    const ref = `AF-26-${randomUUID().slice(0, 6).toUpperCase()}`;
    await t.prisma.booking.create({
      data: {
        id,
        ref,
        userId: user,
        status: 'COMPLETED',
        totalPaise: items.reduce((a, i) => a + i.totalPaise, 0),
        items: { create: items.map((i) => ({ id: uuid7(), productType: i.productType, productId: i.productId, title: 'Item', qty: 1, unitPricePaise: i.totalPaise, totalPaise: i.totalPaise, status: i.status ?? 'COMPLETED', meta: {} })) },
      },
    });
    return { id, ref };
  }

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    payouts = t.app.get(PayoutService);
    ledger = t.app.get(LedgerService);
    destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `goa-${randomUUID().slice(0, 8)}`, name: 'Goa', country: 'India', status: 'PUBLISHED' } });
    adminA = await staffToken(['ADMIN']);
    adminB = await staffToken(['FINANCE']);
  });
  afterAll(async () => t.close());

  it('accrues commission-split payables once per item and keeps the ledger balanced', async () => {
    const p = await partnerWithProduct({ commissionBps: 1500 });
    const b = await completedBooking([
      { productType: 'EXPERIENCE', productId: p.productId, totalPaise: 100_000 },
      { productType: 'EXPERIENCE', productId: uuid7(), totalPaise: 50_000 }, // nobody's product
      { productType: 'EXPERIENCE', productId: p.productId, totalPaise: 80_000, status: 'CANCELLED' },
    ]);
    expect(await payouts.accrueForBooking(b.id)).toBe(1);
    expect(await payouts.accrueForBooking(b.id)).toBe(0); // a replayed event does nothing
    const row = await t.prisma.payable.findFirstOrThrow({ where: { partnerId: p.id } });
    expect(row).toMatchObject({ grossPaise: 100_000, commissionPaise: 15_000, netPaise: 85_000, status: 'ACCRUED', bookingRef: b.ref });
    expect(await t.prisma.walletAccount.findUnique({ where: { code: `partner:${p.id}` } })).toMatchObject({ balancePaise: 85_000 });
    expect(await ledger.verifyIntegrity()).toEqual({ ok: true, problems: [] });
    const earn = await http.get(`${API}/partner/earnings`).set(auth(p.token)).expect(200);
    expect(earn.body).toMatchObject({ owedPaise: 85_000, accruedPaise: 85_000, paidPaise: 0 });
  });

  it('settles a batch: held partners wait, the builder cannot approve, paying clears the liability exactly once', async () => {
    const ok = await partnerWithProduct({ commissionBps: 1000 });
    const noBank = await partnerWithProduct({ bank: false });
    const b1 = await completedBooking([{ productType: 'EXPERIENCE', productId: ok.productId, totalPaise: 200_000 }]);
    const b2 = await completedBooking([{ productType: 'EXPERIENCE', productId: noBank.productId, totalPaise: 60_000 }]);
    await payouts.accrueForBooking(b1.id);
    await payouts.accrueForBooking(b2.id);

    const created = await http.post(`${API}/admin/payouts/batches`).set(auth(adminA)).send({}).expect(201);
    expect(created.body.held.map((h: any) => h.partnerId)).toContain(noBank.id);
    const batchId = created.body.id as string;
    const detail = (await http.get(`${API}/admin/payouts/batches/${batchId}`).set(auth(adminA)).expect(200)).body;
    const mine = detail.settlements.find((s: any) => s.partnerId === ok.id);
    expect(mine.totalPaise).toBe(180_000);
    expect(detail.settlements.find((s: any) => s.partnerId === noBank.id)).toBeUndefined();
    expect((await t.prisma.payable.findFirstOrThrow({ where: { partnerId: noBank.id } })).status).toBe('ACCRUED'); // stays for next time

    await http.post(`${API}/admin/payouts/batches/${batchId}/paid`).set(auth(adminA)).send({}).expect(409); // not approved yet
    await http.post(`${API}/admin/payouts/batches/${batchId}/approve`).set(auth(adminA)).expect(403); // maker cannot check
    await http.post(`${API}/admin/payouts/batches/${batchId}/approve`).set(auth(adminB)).expect(200);
    await http.post(`${API}/admin/payouts/batches/${batchId}/approve`).set(auth(adminB)).expect(409);

    const st = await http.get(`${API}/partner/settlements/${mine.id}/statement`).set(auth(ok.token)).expect(200);
    expect(st.body.url).toContain('/storage/private/statements/');
    await http.get(`${API}/partner/settlements/${mine.id}/statement`).set(auth(noBank.token)).expect(404); // someone else's

    await http.post(`${API}/admin/payouts/batches/${batchId}/paid`).set(auth(adminB)).send({ utrs: { [mine.id]: 'UTR123' } }).expect(200);
    await http.post(`${API}/admin/payouts/batches/${batchId}/paid`).set(auth(adminB)).send({}).expect(200); // replay is a no-op
    expect(await t.prisma.walletAccount.findUnique({ where: { code: `partner:${ok.id}` } })).toMatchObject({ balancePaise: 0 });
    expect(await t.prisma.partnerSettlement.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ status: 'PAID', utr: 'UTR123' });
    expect((await t.prisma.payable.findFirstOrThrow({ where: { partnerId: ok.id } })).status).toBe('PAID');
    expect(await ledger.verifyIntegrity()).toEqual({ ok: true, problems: [] });
    expect((await http.get(`${API}/partner/earnings`).set(auth(ok.token)).expect(200)).body).toMatchObject({ owedPaise: 0, paidPaise: 180_000 });
  });

  it('lets finance discard a draft and release its payables', async () => {
    const p = await partnerWithProduct();
    const b = await completedBooking([{ productType: 'EXPERIENCE', productId: p.productId, totalPaise: 100_000 }]);
    await payouts.accrueForBooking(b.id);
    const created = await http.post(`${API}/admin/payouts/batches`).set(auth(adminA)).send({}).expect(201);
    expect((await t.prisma.payable.findFirstOrThrow({ where: { partnerId: p.id } })).status).toBe('BATCHED');
    await http.delete(`${API}/admin/payouts/batches/${created.body.id}`).set(auth(adminA)).expect(204);
    expect(await t.prisma.payable.findFirstOrThrow({ where: { partnerId: p.id } })).toMatchObject({ status: 'ACCRUED', batchId: null });
  });

  it('keeps payout endpoints away from partners and customers', async () => {
    const p = await partnerWithProduct();
    await http.get(`${API}/admin/payouts/batches`).set(auth(p.token)).expect(403);
    await http.post(`${API}/admin/payouts/batches`).set(auth(p.token)).send({}).expect(403);
    await http.get(`${API}/partner/earnings`).set(auth(adminA)).expect(403);
  });

  describe('monthly statements (K12)', () => {
    /** A partner with three payables: two in October 2026, one in September, all accrued normally then dated. */
    async function partnerWithMonths() {
      const p = await partnerWithProduct({ commissionBps: 1000 });
      const bookings = [] as string[];
      for (const total of [100_000, 250_000, 80_000]) {
        const b = await completedBooking([{ productType: 'EXPERIENCE', productId: p.productId, totalPaise: total }]);
        await payouts.accrueForBooking(b.id);
        bookings.push(b.id);
      }
      const rows = await t.prisma.payable.findMany({ where: { partnerId: p.id }, orderBy: { grossPaise: 'asc' } });
      // 80,000 -> September; the others -> October. One falls just after midnight IST on the 1st: still October.
      await t.prisma.payable.update({ where: { id: rows[0]!.id }, data: { accruedAt: new Date('2026-09-15T08:00:00Z') } });
      await t.prisma.payable.update({ where: { id: rows[1]!.id }, data: { accruedAt: new Date('2026-09-30T18:45:00Z') } }); // 00:15 IST on 1 October
      await t.prisma.payable.update({ where: { id: rows[2]!.id }, data: { accruedAt: new Date('2026-10-20T08:00:00Z') } });
      return { ...p, partnerId: p.id };
    }

    it('lists a partner\'s months with totals that add up to the earnings page', async () => {
      const p = await partnerWithMonths();
      const list = (await http.get(`${API}/partner/statements`).set(auth(p.token)).expect(200)).body.statements;
      expect(list.map((x: any) => x.month)).toEqual(['2026-10', '2026-09']);
      expect(list[0]).toMatchObject({ id: '2026-10', label: 'October 2026', items: 2, grossPaise: 350_000, commissionPaise: 35_000, netPaise: 315_000, owedPaise: 315_000, paidPaise: 0, reviewStatus: 'NOT_REVIEWED' });
      expect(list[1]).toMatchObject({ month: '2026-09', items: 1, grossPaise: 80_000, netPaise: 72_000 });

      const earnings = (await http.get(`${API}/partner/earnings`).set(auth(p.token)).expect(200)).body;
      const sum = (k: string) => list.reduce((a: number, x: any) => a + x[k], 0);
      expect(sum('netPaise')).toBe(earnings.lifetime.netPaise);
      expect(sum('grossPaise')).toBe(earnings.lifetime.salesPaise);
      expect(sum('commissionPaise')).toBe(earnings.lifetime.commissionPaise);
      expect(sum('items')).toBe(earnings.lifetime.items);
      expect(sum('owedPaise')).toBe(earnings.accruedPaise + earnings.inBatchPaise);

      // and each month's lines are exactly the earnings page's payables for that month
      const detail = (await http.get(`${API}/partner/statements/2026-10`).set(auth(p.token)).expect(200)).body;
      expect(detail.rows).toHaveLength(2);
      expect(detail.rows.reduce((a: number, r: any) => a + r.netPaise, 0)).toBe(detail.statement.netPaise);
      const refs = new Set(earnings.payables.filter((x: any) => x.accruedAt >= '2026-09-30T18:30:00' && x.accruedAt < '2026-10-31T18:30:00').map((x: any) => x.bookingRef));
      expect(new Set(detail.rows.map((r: any) => r.bookingRef))).toEqual(refs);
    }, 90_000);

    it('moves paid amounts from owed to paid once the batch is settled', async () => {
      const p = await partnerWithMonths();
      await t.prisma.payable.updateMany({ where: { partnerId: p.id }, data: { accruedAt: new Date('2026-10-05T08:00:00Z') } });
      const batch = (await http.post(`${API}/admin/payouts/batches`).set(auth(adminA)).send({}).expect(201)).body;
      await http.post(`${API}/admin/payouts/batches/${batch.id}/approve`).set(auth(adminB)).expect(200);
      await http.post(`${API}/admin/payouts/batches/${batch.id}/paid`).set(auth(adminB)).send({}).expect(200);
      const stmt = (await http.get(`${API}/partner/statements`).set(auth(p.token)).expect(200)).body.statements[0];
      expect(stmt).toMatchObject({ month: '2026-10', items: 3, paidPaise: 387_000, owedPaise: 0 });
    }, 90_000);

    it('renders the PDF for the signed-in partner only, with the same totals', async () => {
      const p = await partnerWithMonths();
      const res = await http.get(`${API}/partner/statements/2026-10/pdf`).set(auth(p.token)).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.headers['content-disposition']).toContain('statement-2026-10.pdf');
      const text = (res.body as Buffer).toString('latin1');
      expect(text.startsWith('%PDF-1.4')).toBe(true);
      expect(text).toContain('Partner statement - October 2026');
      expect(text).toContain('3,150.00'); // net total
      expect(text).toContain('Total \\(2 items\\)');

      // another partner never sees it: the statement is looked up from their own login
      const other = await partnerWithProduct();
      await http.get(`${API}/partner/statements/2026-10/pdf`).set(auth(other.token)).expect(404);
      await http.get(`${API}/partner/statements/2026-10/pdf`).set(auth(adminA)).expect(403);
      await http.get(`${API}/partner/statements/2026-13/pdf`).set(auth(p.token)).expect(400);
      await http.get(`${API}/partner/statements/2026-08`).set(auth(p.token)).expect(404);
      await http.get(`${API}/partner/statements`).expect(401);
    }, 90_000);

    it('lets finance review a month: approve it, query it, and see when it changed afterwards', async () => {
      const p = await partnerWithMonths();
      const overview = (await http.get(`${API}/admin/payouts/statements`).query({ month: '2026-10' }).set(auth(adminB)).expect(200)).body;
      const mine = overview.partners.find((x: any) => x.partnerId === p.partnerId);
      expect(mine).toMatchObject({ items: 2, netPaise: 315_000, reviewStatus: 'NOT_REVIEWED' });
      expect(overview.totals.netPaise).toBe(overview.partners.reduce((a: number, x: any) => a + x.netPaise, 0));

      const url = `${API}/admin/payouts/statements/${p.partnerId}/2026-10/review`;
      await http.post(url).set(auth(adminB)).send({ decision: 'QUERIED' }).expect(400); // a query needs its reason
      await http.post(url).set(auth(p.token)).send({ decision: 'APPROVED' }).expect(403);
      expect((await http.post(url).set(auth(adminB)).send({ decision: 'QUERIED', note: 'Commission looks low on one line' }).expect(200)).body).toMatchObject({ reviewStatus: 'QUERIED', reviewNote: 'Commission looks low on one line' });
      expect((await http.post(url).set(auth(adminB)).send({ decision: 'APPROVED' }).expect(200)).body.reviewStatus).toBe('APPROVED');
      expect((await http.get(`${API}/partner/statements`).set(auth(p.token))).body.statements[0].reviewStatus).toBe('APPROVED'); // the partner sees the verdict

      // a late accrual in the same month: the approved figures are no longer the statement's
      const late = await completedBooking([{ productType: 'EXPERIENCE', productId: p.productId, totalPaise: 40_000 }]);
      await payouts.accrueForBooking(late.id);
      await t.prisma.payable.updateMany({ where: { bookingId: late.id }, data: { accruedAt: new Date('2026-10-25T08:00:00Z') } });
      expect((await http.get(`${API}/partner/statements`).set(auth(p.token))).body.statements[0]).toMatchObject({ reviewStatus: 'CHANGED', items: 3 });
      expect(await t.prisma.auditLog.count({ where: { action: 'payouts.statement.review', entityId: `${p.partnerId}:2026-10` } })).toBe(2);

      // finance can pull the same PDF
      const pdf = await http.get(`${API}/admin/payouts/statements/${p.partnerId}/2026-10/pdf`).set(auth(adminB)).expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      await http.get(`${API}/admin/payouts/statements`).query({ month: 'October' }).set(auth(adminB)).expect(400);
    }, 90_000);
  });
});
