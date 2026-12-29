/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { hashPassword } from '../../common/crypto/hash';
import { VIRUS_SCANNER, VirusScanner } from '../../common/files/virus-scanner';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';

const API = '/api/v1';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
/** The standard antivirus test file: harmless, but every scanner reports it. */
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

describe('media pipeline (full stack, real PostgreSQL, local storage)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let png: Buffer;

  async function staffToken(roles: string[]) {
    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name: 'Staff', roles: roles as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    return (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken as string;
  }

  async function partnerToken() {
    const email = `p-${randomUUID().slice(0, 8)}@example.com`;
    const reg = await http.post(`${API}/partner/register`).send({ legalName: `Sea View ${randomUUID().slice(0, 4)} Pvt Ltd`, displayName: 'Sea View', type: 'HOTEL', ownerName: 'Asha', email, password: 'Partner#12345' }).expect(201);
    const login = await http.post(`${API}/auth/partner/login`).send({ email, password: 'Partner#12345' }).expect(200);
    return { id: reg.body.partnerId as string, token: login.body.accessToken as string };
  }

  /** Presign, then post the form to the (local) storage URL exactly as a browser would. */
  async function upload(token: string, input: { purpose: string; contentType: string; body: Buffer; fileName?: string }) {
    const slot = await http.post(`${API}/media/presign`).set(auth(token)).send({ purpose: input.purpose, fileName: input.fileName ?? 'file', contentType: input.contentType, sizeBytes: input.body.length }).expect(200);
    const path = new URL(slot.body.uploadUrl).pathname;
    let form = http.post(path);
    for (const [k, v] of Object.entries(slot.body.fields as Record<string, string>)) form = form.field(k, v);
    await form.attach('file', input.body, { filename: input.fileName ?? 'file', contentType: input.contentType }).expect(204);
    return slot.body as { assetId: string; publicUrl: string | null; fields: Record<string, string>; uploadUrl: string };
  }

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    png = await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 10, g: 120, b: 170 } } }).png().toBuffer();
    // Stand-in for clamd: reports the EICAR test file as infected, everything else as clean.
    jest.spyOn(t.app.get<VirusScanner>(VIRUS_SCANNER), 'scan').mockImplementation(async (data: Buffer) => (data.includes(EICAR) ? { status: 'INFECTED', signature: 'Eicar-Test-Signature' } : { status: 'CLEAN' }));
  });
  afterAll(async () => t.close());

  it('takes a catalogue photo from upload to ready, with its real size, and serves it', async () => {
    const editor = await staffToken(['CONTENT_EDITOR']);
    const slot = await upload(editor, { purpose: 'CATALOGUE', contentType: 'image/png', body: png, fileName: 'beach.png' });
    const ok = await http.post(`${API}/media/${slot.assetId}/confirm`).set(auth(editor)).expect(200);
    expect(ok.body).toMatchObject({ assetId: slot.assetId, status: 'READY', width: 64, height: 48, mime: 'image/png', originalName: 'beach.png' });
    // confirming again is harmless
    await http.post(`${API}/media/${slot.assetId}/confirm`).set(auth(editor)).expect(200);
    const served = await http.get(new URL(ok.body.publicUrl).pathname).expect(200);
    expect(Buffer.compare(served.body as Buffer, png)).toBe(0);
    // renditions are queued for the worker
    expect(t.jobs.some((j) => j.queue === 'media-resize' && j.data.mediaId === slot.assetId)).toBe(true);
    const alt = await http.put(`${API}/media/${slot.assetId}/alt`).set(auth(editor)).send({ alt: 'Palolem beach at sunset' }).expect(200);
    expect(alt.body.alt).toBe('Palolem beach at sunset');
  });

  it('refuses the wrong type, an oversized file and an upload slot for a role that may not upload', async () => {
    const editor = await staffToken(['CONTENT_EDITOR']);
    const r1 = await http.post(`${API}/media/presign`).set(auth(editor)).send({ purpose: 'CMS', contentType: 'application/x-msdownload', sizeBytes: 10 }).expect(422);
    expect(r1.body.code).toBe('MEDIA_REJECTED');
    await http.post(`${API}/media/presign`).set(auth(editor)).send({ purpose: 'CATALOGUE', contentType: 'image/jpeg', sizeBytes: 13 * 1024 * 1024 }).expect(422);
    const consultant = await staffToken(['CONSULTANT']);
    await http.post(`${API}/media/presign`).set(auth(consultant)).send({ purpose: 'CATALOGUE', contentType: 'image/png', sizeBytes: 100 }).expect(403);
    // the storage refuses more bytes than the slot allows, and a tampered policy
    const slot = await http.post(`${API}/media/presign`).set(auth(editor)).send({ purpose: 'CATALOGUE', contentType: 'image/png', sizeBytes: 100 }).expect(200);
    const path = new URL(slot.body.uploadUrl).pathname;
    const fields = slot.body.fields as Record<string, string>;
    let tampered = http.post(path);
    for (const [k, v] of Object.entries({ ...fields, key: 'media/other/original.png' })) tampered = tampered.field(k, v);
    await tampered.attach('file', png, { filename: 'x.png', contentType: 'image/png' }).expect(403);
  });

  it('rejects a file that lies about its type and deletes it', async () => {
    const editor = await staffToken(['ADMIN']);
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    const slot = await upload(editor, { purpose: 'CATALOGUE', contentType: 'image/jpeg', body: html, fileName: 'photo.jpg' });
    const res = await http.post(`${API}/media/${slot.assetId}/confirm`).set(auth(editor)).expect(422);
    expect(res.body.code).toBe('MEDIA_REJECTED');
    expect(res.body.detail).toMatch(/not really a JPG/);
    const row = await t.prisma.media.findUniqueOrThrow({ where: { id: slot.assetId } });
    expect(row.status).toBe('REJECTED');
    await http.get(new URL(slot.uploadUrl).pathname.replace('/storage/upload', `/storage/public/${slot.fields.key}`)).expect(404);
  });

  it('rejects an infected file', async () => {
    const p = await partnerToken();
    const pdf = Buffer.from(`%PDF-1.4\n${EICAR}\n`);
    const slot = await upload(p.token, { purpose: 'KYC_DOCUMENT', contentType: 'application/pdf', body: pdf, fileName: 'pan.pdf' });
    const res = await http.post(`${API}/media/${slot.assetId}/confirm`).set(auth(p.token)).expect(422);
    expect(res.body.detail).toMatch(/virus scan/);
    expect((await t.prisma.media.findUniqueOrThrow({ where: { id: slot.assetId } })).scanStatus).toBe('INFECTED');
  });

  it('keeps a KYC document private: no public link, a short signed link for its partner and staff only', async () => {
    const p = await partnerToken();
    const other = await partnerToken();
    const pdf = Buffer.from('%PDF-1.4\n% gst certificate\n');
    const slot = await upload(p.token, { purpose: 'KYC_DOCUMENT', contentType: 'application/pdf', body: pdf, fileName: 'gst.pdf' });
    expect(slot.publicUrl).toBeNull();
    const ok = await http.post(`${API}/media/${slot.assetId}/confirm`).set(auth(p.token)).expect(200);
    expect(ok.body.publicUrl).toBeNull();
    const link = await http.get(`${API}/media/${slot.assetId}/download`).set(auth(p.token)).expect(200);
    const file = await http.get(new URL(link.body.url).pathname + new URL(link.body.url).search).expect(200);
    expect(Buffer.from(file.body as Buffer).toString()).toContain('gst certificate');
    // the private file cannot be read without the signature
    await http.get(new URL(link.body.url).pathname).expect(404);
    // another partner cannot even see that it exists; ops can open it
    await http.get(`${API}/media/${slot.assetId}`).set(auth(other.token)).expect(404);
    const ops = await staffToken(['OPS_MANAGER']);
    await http.get(`${API}/media/${slot.assetId}/download`).set(auth(ops)).expect(200);
    expect((await t.prisma.auditLog.count({ where: { entityId: slot.assetId, action: 'media.private.open' } }))).toBe(2);
  });

  it('lets a partner upload photos only for itself, and staff only for staff purposes', async () => {
    const p = await partnerToken();
    const editor = await staffToken(['CONTENT_EDITOR']);
    await http.post(`${API}/media/presign`).set(auth(p.token)).send({ purpose: 'CATALOGUE', contentType: 'image/png', sizeBytes: 100 }).expect(403);
    await http.post(`${API}/media/presign`).set(auth(editor)).send({ purpose: 'PARTNER_PHOTO', contentType: 'image/png', sizeBytes: 100 }).expect(403);
    const slot = await upload(p.token, { purpose: 'PARTNER_PHOTO', contentType: 'image/png', body: png, fileName: 'room.png' });
    await http.post(`${API}/media/${slot.assetId}/confirm`).set(auth(p.token)).expect(200);
    const row = await t.prisma.media.findUniqueOrThrow({ where: { id: slot.assetId } });
    expect(row).toMatchObject({ ownerType: 'PARTNER', ownerId: p.id, purpose: 'PARTNER_PHOTO', status: 'READY' });
  });
});
