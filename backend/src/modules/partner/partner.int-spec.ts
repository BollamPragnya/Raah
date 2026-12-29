/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/crypto/hash';
import { VIRUS_SCANNER, VirusScanner } from '../../common/files/virus-scanner';
import { uuid7 } from '../../common/ids/uuid7';
import { InventoryService } from '../inventory';
import { createTestApp, TestApp } from '../../testing/app-harness';

const API = '/api/v1';
const PDF = Buffer.from('%PDF-1.4\n% partner test file').toString('base64');
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe('partner portal (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let inventory: InventoryService;
  let destinationId: string;
  let admin: string;

  async function staffToken(roles: string[]) {
    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name: 'Ops', roles: roles as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    const res = await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200);
    return res.body.accessToken as string;
  }

  async function newPartner(type = 'ACTIVITY') {
    const email = `p-${randomUUID().slice(0, 8)}@example.com`;
    const legalName = `Blue Wave ${randomUUID().slice(0, 4)} Pvt Ltd`;
    const reg = await http.post(`${API}/partner/register`).send({ legalName, displayName: 'Blue Wave', type, ownerName: 'Ravi', email, password: 'Partner#12345' }).expect(201);
    const login = await http.post(`${API}/auth/partner/login`).send({ email, password: 'Partner#12345' }).expect(200);
    return { id: reg.body.partnerId as string, email, legalName, token: login.body.accessToken as string };
  }

  /** Completes onboarding and has ops approve the account. */
  async function activePartner(type = 'ACTIVITY') {
    const p = await newPartner(type);
    await http.put(`${API}/partner/me/bank`).set(auth(p.token)).send({ holder: p.legalName, bankName: 'HDFC', ifsc: 'HDFC0001234', accountNumber: '123456789012' }).expect(200);
    await http.post(`${API}/partner/me/agreement`).set(auth(p.token)).send({ name: p.legalName }).expect(200);
    const doc = await http.post(`${API}/partner/documents`).set(auth(p.token)).send({ kind: 'PAN', name: 'pan.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(201);
    await http.post(`${API}/admin/partner-accounts/documents/${doc.body.id}/review`).set(auth(admin)).send({ verdict: 'VERIFIED' }).expect(200);
    await http.post(`${API}/admin/partner-accounts/${p.id}/approve`).set(auth(admin)).send({ commissionBps: 1000 }).expect(200);
    return p;
  }

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    inventory = t.app.get(InventoryService);
    destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `goa-${randomUUID().slice(0, 8)}`, name: 'Goa', country: 'India', status: 'PUBLISHED' } });
    admin = await staffToken(['ADMIN']);
  });
  afterAll(async () => t.close());

  it('signs a partner up as PENDING, and a partner login never opens the admin console (nor the reverse)', async () => {
    const p = await newPartner();
    const me = await http.get(`${API}/partner/me`).set(auth(p.token)).expect(200);
    expect(me.body.status).toBe('PENDING');
    expect(me.body.onboarding.complete).toBe(false);
    expect(me.body.bankAccountEnc).toBeUndefined();
    await http.get(`${API}/admin/partner-accounts`).set(auth(p.token)).expect(403);
    await http.get(`${API}/admin/staff`).set(auth(p.token)).expect(403);
    await http.get(`${API}/partner/me`).set(auth(admin)).expect(403);
    // wrong door: staff endpoint refuses a partner password
    await http.post(`${API}/auth/staff/login`).send({ email: p.email, password: 'Partner#12345' }).expect(401);
  });

  it('lets a pending partner finish onboarding but not change what we sell', async () => {
    const p = await newPartner();
    await http.post(`${API}/partner/listings`).set(auth(p.token)).send({ entityType: 'experience', data: { title: 'x' } }).expect(403);
    await http.post(`${API}/partner/calendar/blocks`).set(auth(p.token)).send({ fromDate: day(5), toDate: day(6) }).expect(403);
    // wrong signature name is refused, the exact legal name is accepted
    await http.post(`${API}/partner/me/agreement`).set(auth(p.token)).send({ name: 'Someone Else' }).expect(400);
    await http.post(`${API}/partner/me/agreement`).set(auth(p.token)).send({ name: p.legalName }).expect(200);
    await http.put(`${API}/partner/me/bank`).set(auth(p.token)).send({ holder: 'x', bankName: 'HDFC', ifsc: 'BAD', accountNumber: '123456789012' }).expect(400);
    const bank = await http.put(`${API}/partner/me/bank`).set(auth(p.token)).send({ holder: p.legalName, bankName: 'HDFC', ifsc: 'hdfc0001234', accountNumber: '1234 5678 9012' }).expect(200);
    expect(bank.body.bankAccountMasked).toBe('••••9012');
    expect(JSON.stringify(bank.body)).not.toContain('123456789012');
  });

  it('checks uploads by their bytes, not their claimed type', async () => {
    const p = await newPartner();
    await http.post(`${API}/partner/documents`).set(auth(p.token)).send({ kind: 'PAN', name: 'a.pdf', mime: 'application/pdf', contentBase64: Buffer.from('not a pdf').toString('base64') }).expect(400);
    await http.post(`${API}/partner/documents`).set(auth(p.token)).send({ kind: 'PAN', name: 'a.exe', mime: 'application/x-msdownload', contentBase64: PDF }).expect(400);
    const ok = await http.post(`${API}/partner/documents`).set(auth(p.token)).send({ kind: 'PAN', name: 'a.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(201);
    const url = await http.get(`${API}/partner/documents/${ok.body.id}/download`).set(auth(p.token)).expect(200);
    expect(url.body.url).toContain('/storage/private/partners/');
    // another partner cannot fetch it
    const other = await newPartner();
    await http.get(`${API}/partner/documents/${ok.body.id}/download`).set(auth(other.token)).expect(404);
  });

  it('virus-scans KYC documents before storing them (staff open these files)', async () => {
    const p = await newPartner();
    const scanner = t.app.get<VirusScanner>(VIRUS_SCANNER);
    const spy = jest.spyOn(scanner, 'scan').mockResolvedValueOnce({ status: 'INFECTED', signature: 'Eicar-Signature' });
    const bad = await http.post(`${API}/partner/documents`).set(auth(p.token)).send({ kind: 'PAN', name: 'pan.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(422);
    expect(bad.body.code).toBe('MEDIA_REJECTED');
    expect(await t.prisma.partnerDocument.count({ where: { partnerId: p.id } })).toBe(0);
    // scanner down: refused, never stored unscanned
    spy.mockResolvedValueOnce({ status: 'ERROR', reason: 'clamd: connection refused' });
    await http.post(`${API}/partner/documents`).set(auth(p.token)).send({ kind: 'PAN', name: 'pan.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(503);
    // clean: stored
    await http.post(`${API}/partner/documents`).set(auth(p.token)).send({ kind: 'PAN', name: 'pan.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(201);
    spy.mockRestore();
  });

  it('will not approve until onboarding is complete and KYC verified', async () => {
    const p = await newPartner();
    await http.post(`${API}/admin/partner-accounts/${p.id}/approve`).set(auth(admin)).send({}).expect(409);
    await http.post(`${API}/partner/me/agreement`).set(auth(p.token)).send({ name: p.legalName }).expect(200);
    await http.put(`${API}/partner/me/bank`).set(auth(p.token)).send({ holder: p.legalName, bankName: 'HDFC', ifsc: 'HDFC0001234', accountNumber: '123456789012' }).expect(200);
    const doc = await http.post(`${API}/partner/documents`).set(auth(p.token)).send({ kind: 'GST', name: 'gst.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(201);
    // uploaded but not yet verified
    await http.post(`${API}/admin/partner-accounts/${p.id}/approve`).set(auth(admin)).send({}).expect(409);
    await http.post(`${API}/admin/partner-accounts/documents/${doc.body.id}/review`).set(auth(admin)).send({ verdict: 'REJECTED' }).expect(400); // needs a reason
    await http.post(`${API}/admin/partner-accounts/documents/${doc.body.id}/review`).set(auth(admin)).send({ verdict: 'VERIFIED' }).expect(200);
    await http.post(`${API}/admin/partner-accounts/documents/${doc.body.id}/review`).set(auth(admin)).send({ verdict: 'VERIFIED' }).expect(409); // already reviewed
    const approved = await http.post(`${API}/admin/partner-accounts/${p.id}/approve`).set(auth(admin)).send({ commissionBps: 1200 }).expect(200);
    expect(approved.body.status).toBe('ACTIVE');
    expect(approved.body.commissionBps).toBe(1200);
    expect((await t.prisma.auditLog.findMany({ where: { entityId: p.id, action: 'partner.approve' } })).length).toBe(1);
  });

  it('publishes a listing only after admin approval, then links the product to the partner', async () => {
    const p = await activePartner();
    const slug = `dolphin-${randomUUID().slice(0, 6)}`;
    const data = { slug, title: 'Dolphin cruise', destinationId, basePricePaise: 150_000, durationHours: 3 };
    // a hotel-only partner type cannot list an activity; this one is ACTIVITY so a property is refused
    await http.post(`${API}/partner/listings`).set(auth(p.token)).send({ entityType: 'property', data: { name: 'x' } }).expect(400);
    const created = await http.post(`${API}/partner/listings`).set(auth(p.token)).send({ entityType: 'experience', data: { title: 'draft only' } }).expect(201);
    await http.post(`${API}/partner/listings/${created.body.id}/submit`).set(auth(p.token)).expect(400); // incomplete
    await http.put(`${API}/partner/listings/${created.body.id}`).set(auth(p.token)).send({ entityType: 'experience', data }).expect(200);
    await http.post(`${API}/partner/listings/${created.body.id}/submit`).set(auth(p.token)).expect(200);
    expect(await t.prisma.experience.findFirst({ where: { slug } })).toBeNull(); // nothing live yet
    await http.put(`${API}/partner/listings/${created.body.id}`).set(auth(p.token)).send({ entityType: 'experience', data }).expect(409); // locked while in review

    const approved = await http.post(`${API}/admin/partner-accounts/queue/listings/${created.body.id}/approve`).set(auth(admin)).expect(200);
    expect(approved.body.status).toBe('APPROVED');
    const exp = await t.prisma.experience.findFirstOrThrow({ where: { slug } });
    expect(exp.status).toBe('PUBLISHED');
    expect(await t.prisma.partnerProduct.findFirst({ where: { partnerId: p.id, productId: exp.id } })).not.toBeNull();
    const contact = await t.prisma.partnerContact.findFirst({ where: { partnerId: p.id, productId: exp.id } });
    expect(contact).toMatchObject({ productType: 'EXPERIENCE', active: true });
    // a second approval of the same listing is refused
    await http.post(`${API}/admin/partner-accounts/queue/listings/${created.body.id}/approve`).set(auth(admin)).expect(409);
  });

  it('keeps partners apart: nobody touches another partner\'s product', async () => {
    const a = await activePartner();
    const b = await activePartner();
    const exp = await t.prisma.experience.create({ data: { id: uuid7(), slug: `x-${randomUUID().slice(0, 8)}`, title: 'A only', destinationId, basePricePaise: 100_000, status: 'PUBLISHED' } });
    await http.post(`${API}/admin/partner-accounts/${a.id}/products`).set(auth(admin)).send({ productType: 'EXPERIENCE', productId: exp.id }).expect(201);
    // the product cannot be shared with a second partner
    await http.post(`${API}/admin/partner-accounts/${b.id}/products`).set(auth(admin)).send({ productType: 'EXPERIENCE', productId: exp.id }).expect(409);
    const rate = { productType: 'EXPERIENCE', productId: exp.id, fromDate: day(10), toDate: day(12), costPaise: 90_000 };
    await http.post(`${API}/partner/rates`).set(auth(b.token)).send(rate).expect(403);
    await http.post(`${API}/partner/calendar/blocks`).set(auth(b.token)).send({ productType: 'EXPERIENCE', productId: exp.id, fromDate: day(10), toDate: day(11) }).expect(403);
    await http.post(`${API}/partner/listings`).set(auth(b.token)).send({ entityType: 'experience', productId: exp.id, data: { title: 'hijack' } }).expect(403);
    await http.post(`${API}/partner/rates`).set(auth(a.token)).send(rate).expect(201);
    expect((await http.get(`${API}/partner/rates`).set(auth(b.token)).expect(200)).body).toEqual([]);
    expect((await http.get(`${API}/partner/rates`).set(auth(a.token)).expect(200)).body).toHaveLength(1);
  });

  it('applies a rate to the calendar only when ops approve it, exactly once', async () => {
    const p = await activePartner();
    const exp = await t.prisma.experience.create({ data: { id: uuid7(), slug: `r-${randomUUID().slice(0, 8)}`, title: 'Rated', destinationId, basePricePaise: 100_000, status: 'PUBLISHED' } });
    await http.post(`${API}/admin/partner-accounts/${p.id}/products`).set(auth(admin)).send({ productType: 'EXPERIENCE', productId: exp.id }).expect(201);
    await http.post(`${API}/partner/rates`).set(auth(p.token)).send({ productType: 'EXPERIENCE', productId: exp.id, fromDate: day(20), toDate: day(19), costPaise: 1 }).expect(400);
    const r = await http.post(`${API}/partner/rates`).set(auth(p.token)).send({ productType: 'EXPERIENCE', productId: exp.id, fromDate: day(20), toDate: day(22), costPaise: 95_000, minStay: 1 }).expect(201);
    await http.post(`${API}/partner/rates`).set(auth(p.token)).send({ productType: 'EXPERIENCE', productId: exp.id, fromDate: day(21), toDate: day(23), costPaise: 1 }).expect(409); // overlaps a pending rate
    expect(await t.prisma.rateCalendar.count({ where: { itemId: exp.id } })).toBe(0);
    await http.post(`${API}/admin/partner-accounts/queue/rates/${r.body.id}/approve`).set(auth(admin)).expect(200);
    expect(await t.prisma.rateCalendar.count({ where: { itemId: exp.id } })).toBe(3);
    await http.post(`${API}/admin/partner-accounts/queue/rates/${r.body.id}/approve`).set(auth(admin)).expect(409);
    await http.delete(`${API}/partner/rates/${r.body.id}`).set(auth(p.token)).expect(409); // decided rates cannot be cancelled
  });

  it('takes blocked dates off sale at once and reopens them when the block is lifted', async () => {
    const p = await activePartner();
    const exp = await t.prisma.experience.create({ data: { id: uuid7(), slug: `b-${randomUUID().slice(0, 8)}`, title: 'Blockable', destinationId, basePricePaise: 100_000, status: 'PUBLISHED' } });
    await http.post(`${API}/admin/partner-accounts/${p.id}/products`).set(auth(admin)).send({ productType: 'EXPERIENCE', productId: exp.id }).expect(201);
    const d1 = await inventory.createDeparture({ itemType: 'EXPERIENCE', itemId: exp.id, date: new Date(`${day(30)}T00:00:00Z`), total: 5 });
    const d2 = await inventory.createDeparture({ itemType: 'EXPERIENCE', itemId: exp.id, date: new Date(`${day(40)}T00:00:00Z`), total: 5 });
    const blk = await http.post(`${API}/partner/calendar/blocks`).set(auth(p.token)).send({ productType: 'EXPERIENCE', productId: exp.id, fromDate: day(29), toDate: day(31), reason: 'Maintenance' }).expect(201);
    expect(blk.body.closedDepartures).toBe(1);
    expect((await t.prisma.departure.findUniqueOrThrow({ where: { id: d1.id } })).status).toBe('CLOSED');
    expect((await t.prisma.departure.findUniqueOrThrow({ where: { id: d2.id } })).status).toBe('OPEN');
    await http.delete(`${API}/partner/calendar/blocks/${blk.body.id}`).set(auth(p.token)).expect(204);
    expect((await t.prisma.departure.findUniqueOrThrow({ where: { id: d1.id } })).status).toBe('OPEN');
  });

  it('suspending a partner locks the login and stops their confirmation requests', async () => {
    const p = await activePartner();
    const exp = await t.prisma.experience.create({ data: { id: uuid7(), slug: `s-${randomUUID().slice(0, 8)}`, title: 'Suspend me', destinationId, basePricePaise: 100_000, status: 'PUBLISHED' } });
    await http.post(`${API}/admin/partner-accounts/${p.id}/products`).set(auth(admin)).send({ productType: 'EXPERIENCE', productId: exp.id }).expect(201);
    await http.post(`${API}/admin/partner-accounts/${p.id}/suspend`).set(auth(admin)).send({ reason: 'Complaints' }).expect(200);
    expect(await t.prisma.partnerContact.count({ where: { partnerId: p.id, active: true } })).toBe(0);
    await http.post(`${API}/auth/partner/login`).send({ email: p.email, password: 'Partner#12345' }).expect(401);
    await http.post(`${API}/admin/partner-accounts/${p.id}/reinstate`).set(auth(admin)).expect(200);
    expect(await t.prisma.partnerContact.count({ where: { partnerId: p.id, active: true } })).toBe(1);
    await http.post(`${API}/auth/partner/login`).send({ email: p.email, password: 'Partner#12345' }).expect(200);
  });

  describe('booking requests: answer-by timer and declining', () => {
    async function requestFor(p: { id: string }, escalateInMs: number) {
      const exp = await t.prisma.experience.create({ data: { id: uuid7(), slug: `r-${randomUUID().slice(0, 8)}`, title: 'Reef dive', destinationId, basePricePaise: 100_000, status: 'PUBLISHED' } });
      await http.post(`${API}/admin/partner-accounts/${p.id}/products`).set(auth(admin)).send({ productType: 'EXPERIENCE', productId: exp.id }).expect(201);
      const contact = await t.prisma.partnerContact.findFirstOrThrow({ where: { partnerId: p.id, productId: exp.id } });
      return t.prisma.confirmationRequest.create({
        data: { id: uuid7(), bookingId: uuid7(), partnerId: contact.id, tokenHash: `test:${randomUUID()}`, summary: { bookingRef: 'AF-26-TEST01', item: 'Reef dive', guests: 2 }, escalateAt: new Date(Date.now() + escalateInMs) },
      });
    }
    const list = async (token: string) => (await http.get(`${API}/partner/requests`).set(auth(token)).expect(200)).body as any[];

    it('reports the SLA state: on track, due soon (last 30 minutes), then overdue', async () => {
      const p = await activePartner();
      const req = await requestFor(p, 100 * 60_000);
      let row = (await list(p.token)).find((r) => r.id === req.id);
      expect(row).toMatchObject({ slaState: 'ON_TRACK', status: 'PENDING' });
      expect(row.slaSecondsLeft).toBeGreaterThan(90 * 60);
      expect(row.slaDueAt).toBe(req.escalateAt.toISOString());

      await t.prisma.confirmationRequest.update({ where: { id: req.id }, data: { escalateAt: new Date(Date.now() + 10 * 60_000) } });
      row = (await list(p.token)).find((r) => r.id === req.id);
      expect(row.slaState).toBe('DUE_SOON');

      await t.prisma.confirmationRequest.update({ where: { id: req.id }, data: { escalateAt: new Date(Date.now() - 60_000) } });
      row = (await list(p.token)).find((r) => r.id === req.id);
      expect(row).toMatchObject({ slaState: 'OVERDUE' });
      expect(row.slaSecondsLeft).toBeLessThan(0);
    });

    it('requires a reason to decline, records it, and refuses a second answer', async () => {
      const p = await activePartner();
      const req = await requestFor(p, 100 * 60_000);
      const url = `${API}/partner/requests/${req.id}/respond`;
      await http.post(url).set(auth(p.token)).send({ action: 'DECLINE' }).expect(400);
      await http.post(url).set(auth(p.token)).send({ action: 'DECLINE', note: '  ' }).expect(400);
      expect((await t.prisma.confirmationRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe('PENDING');

      await http.post(url).set(auth(p.token)).send({ action: 'DECLINE', note: 'Boat is in dry dock that week' }).expect(200);
      const row = (await list(p.token)).find((r) => r.id === req.id);
      expect(row).toMatchObject({ status: 'DECLINED', slaState: 'ANSWERED', response: { note: 'Boat is in dry dock that week' } });
      await http.post(url).set(auth(p.token)).send({ action: 'CONFIRM' }).expect(410); // LINK_INVALID: already answered
      const ev = await t.prisma.outboxEvent.findFirstOrThrow({ where: { name: 'partner.confirmation_responded', aggregateId: req.bookingId } });
      expect((ev.payload as any).reason).toBe('Boat is in dry dock that week');
    });

    it('confirming needs no reason', async () => {
      const p = await activePartner();
      const req = await requestFor(p, 100 * 60_000);
      await http.post(`${API}/partner/requests/${req.id}/respond`).set(auth(p.token)).send({ action: 'CONFIRM' }).expect(200);
      expect((await list(p.token)).find((r) => r.id === req.id)).toMatchObject({ status: 'CONFIRMED', slaState: 'ANSWERED' });
    });
  });
});
