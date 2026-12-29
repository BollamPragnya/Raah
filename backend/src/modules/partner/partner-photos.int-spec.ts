/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';

const API = '/api/v1';
const PDF = Buffer.from('%PDF-1.4\n% partner test file').toString('base64');
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('partner photos of hotels and rooms (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let destinationId: string;
  let admin: string;

  async function staffToken(roles: string[]) {
    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name: 'Ops', roles: roles as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    return (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken as string;
  }

  /** A hotel partner whose onboarding is complete and approved. */
  async function hotelPartner() {
    const email = `h-${randomUUID().slice(0, 8)}@example.com`;
    const legalName = `Coral Stay ${randomUUID().slice(0, 4)} Pvt Ltd`;
    const reg = await http.post(`${API}/partner/register`).send({ legalName, displayName: 'Coral Stay', type: 'HOTEL', ownerName: 'Meera', email, password: 'Partner#12345' }).expect(201);
    const token = (await http.post(`${API}/auth/partner/login`).send({ email, password: 'Partner#12345' }).expect(200)).body.accessToken as string;
    await http.put(`${API}/partner/me/bank`).set(auth(token)).send({ holder: legalName, bankName: 'HDFC', ifsc: 'HDFC0001234', accountNumber: '123456789012' }).expect(200);
    await http.post(`${API}/partner/me/agreement`).set(auth(token)).send({ name: legalName }).expect(200);
    const doc = await http.post(`${API}/partner/documents`).set(auth(token)).send({ kind: 'PAN', name: 'pan.pdf', mime: 'application/pdf', contentBase64: PDF }).expect(201);
    await http.post(`${API}/admin/partner-accounts/documents/${doc.body.id}/review`).set(auth(admin)).send({ verdict: 'VERIFIED' }).expect(200);
    await http.post(`${API}/admin/partner-accounts/${reg.body.partnerId}/approve`).set(auth(admin)).send({ commissionBps: 1000 }).expect(200);
    return { id: reg.body.partnerId as string, token };
  }

  /** Uploads a photo as the partner, through the real upload pipeline. */
  async function photo(token: string, colour: { r: number; g: number; b: number }) {
    const png = await sharp({ create: { width: 120, height: 90, channels: 3, background: colour } }).png().toBuffer();
    const slot = await http.post(`${API}/media/presign`).set(auth(token)).send({ purpose: 'PARTNER_PHOTO', fileName: 'room.png', contentType: 'image/png', sizeBytes: png.length }).expect(200);
    let form = http.post(new URL(slot.body.uploadUrl).pathname);
    for (const [k, v] of Object.entries(slot.body.fields as Record<string, string>)) form = form.field(k, v);
    await form.attach('file', png, { filename: 'room.png', contentType: 'image/png' }).expect(204);
    await http.post(`${API}/media/${slot.body.assetId}/confirm`).set(auth(token)).expect(200);
    await http.put(`${API}/media/${slot.body.assetId}/alt`).set(auth(token)).send({ alt: 'Sea-view room with a king bed' }).expect(200);
    return slot.body.assetId as string;
  }

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `kovalam-${randomUUID().slice(0, 8)}`, name: 'Kovalam', country: 'India', status: 'PUBLISHED' } });
    admin = await staffToken(['ADMIN']);
  });
  afterAll(async () => t.close());

  it('takes a hotel from listing with its own photos, to room photos approved and shown on the stay page', async () => {
    const hotel = await hotelPartner();
    const lobby = await photo(hotel.token, { r: 200, g: 180, b: 150 });
    const pool = await photo(hotel.token, { r: 30, g: 140, b: 200 });
    const slug = `coral-stay-${randomUUID().slice(0, 6)}`;

    // A new listing carries the hotel's own photos; they go live with it.
    const listing = await http.post(`${API}/partner/listings`).set(auth(hotel.token)).send({ entityType: 'property', data: { name: 'Coral Stay', slug, type: 'RESORT', destinationId, heroMediaId: lobby, gallery: [{ mediaId: lobby }, { mediaId: pool, caption: 'Infinity pool' }] } }).expect(201);
    await http.post(`${API}/partner/listings/${listing.body.id}/submit`).set(auth(hotel.token)).expect(200);
    const approved = await http.post(`${API}/admin/partner-accounts/queue/listings/${listing.body.id}/approve`).set(auth(admin)).expect(200);
    const propertyId = approved.body.publishedId as string;
    const stay = await http.get(`${API}/stays/${slug}`).expect(200);
    expect(stay.body.image.id).toBe(lobby);
    expect(stay.body.gallery.map((g: any) => g.id)).toEqual([lobby, pool]);

    // Our team adds a room type; the hotel sees it among the things it can photograph.
    const room = await http.post(`${API}/admin/stays/${propertyId}/room-types`).set(auth(admin)).send({ name: 'Sea View Deluxe', maxOccupancy: 3, basePricePaise: 650_000 }).expect(201);
    const overview = await http.get(`${API}/partner/photos`).set(auth(hotel.token)).expect(200);
    expect(overview.body.map((p: any) => `${p.productType}:${p.title}`)).toEqual(expect.arrayContaining(['PROPERTY:Coral Stay', 'ROOM_TYPE:Sea View Deluxe']));

    // The hotel uploads room photos and sends them for review: nothing changes on the storefront yet.
    const bed = await photo(hotel.token, { r: 240, g: 240, b: 230 });
    const balcony = await photo(hotel.token, { r: 20, g: 90, b: 160 });
    const set = await http.post(`${API}/partner/photos`).set(auth(hotel.token)).send({ productType: 'ROOM_TYPE', productId: room.body.id, heroMediaId: balcony, items: [{ mediaId: bed, caption: 'King bed' }, { mediaId: balcony, caption: 'Balcony over the sea' }] }).expect(201);
    expect(set.body.status).toBe('PENDING');
    const before = await http.get(`${API}/stays/${slug}`).expect(200);
    expect(before.body.roomTypes[0].gallery).toEqual([]);

    // Ops sees it in the queue next to what is live, and approves it.
    const queue = await http.get(`${API}/admin/partner-accounts/queue/photos`).set(auth(admin)).expect(200);
    const mine = queue.body.find((q: any) => q.id === set.body.id);
    expect(mine).toMatchObject({ productTitle: expect.stringContaining('Sea View Deluxe'), partner: { displayName: 'Coral Stay' } });
    await http.post(`${API}/admin/partner-accounts/queue/photos/${set.body.id}/approve`).set(auth(admin)).expect(200);
    await http.post(`${API}/admin/partner-accounts/queue/photos/${set.body.id}/approve`).set(auth(admin)).expect(409);

    const after = await http.get(`${API}/stays/${slug}`).expect(200);
    const shown = after.body.roomTypes.find((r: any) => r.id === room.body.id);
    expect(shown.image.id).toBe(balcony);
    expect(shown.gallery.map((g: any) => [g.id, g.caption, g.alt])).toEqual([
      [bed, 'King bed', 'Sea-view room with a king bed'],
      [balcony, 'Balcony over the sea', 'Sea-view room with a king bed'],
    ]);
    expect(t.jobs.some((j) => j.name === 'partner.photos_decision' && j.data.data.outcome === 'approved')).toBe(true);
  });

  it('never lets a partner use another partner photos, or photograph a product that is not its own', async () => {
    const a = await hotelPartner();
    const b = await hotelPartner();
    const aPhoto = await photo(a.token, { r: 10, g: 10, b: 10 });
    const slug = `b-stay-${randomUUID().slice(0, 6)}`;
    const listing = await http.post(`${API}/partner/listings`).set(auth(b.token)).send({ entityType: 'property', data: { name: 'B Stay', slug, type: 'HOTEL', destinationId } }).expect(201);
    await http.post(`${API}/partner/listings/${listing.body.id}/submit`).set(auth(b.token)).expect(200);
    const approved = await http.post(`${API}/admin/partner-accounts/queue/listings/${listing.body.id}/approve`).set(auth(admin)).expect(200);

    // B cannot put A's photo on its hotel, in a listing or in a photo set.
    const r1 = await http.post(`${API}/partner/photos`).set(auth(b.token)).send({ productType: 'PROPERTY', productId: approved.body.publishedId, items: [{ mediaId: aPhoto }] }).expect(403);
    expect(r1.body.errors?.mediaIds ?? r1.body.mediaIds).toBeDefined();
    await http.post(`${API}/partner/listings`).set(auth(b.token)).send({ entityType: 'property', data: { name: 'B2', slug: `${slug}-2`, type: 'HOTEL', destinationId, gallery: [{ mediaId: aPhoto }] } }).expect(403);
    // A cannot photograph B's hotel.
    await http.post(`${API}/partner/photos`).set(auth(a.token)).send({ productType: 'PROPERTY', productId: approved.body.publishedId, items: [{ mediaId: aPhoto }] }).expect(403);
  });

  it('lets ops send photos back with a reason, and a newer set replace one still waiting', async () => {
    const hotel = await hotelPartner();
    const slug = `c-stay-${randomUUID().slice(0, 6)}`;
    const listing = await http.post(`${API}/partner/listings`).set(auth(hotel.token)).send({ entityType: 'property', data: { name: 'C Stay', slug, type: 'HOTEL', destinationId } }).expect(201);
    await http.post(`${API}/partner/listings/${listing.body.id}/submit`).set(auth(hotel.token)).expect(200);
    const propertyId = (await http.post(`${API}/admin/partner-accounts/queue/listings/${listing.body.id}/approve`).set(auth(admin)).expect(200)).body.publishedId;
    const p1 = await photo(hotel.token, { r: 1, g: 2, b: 3 });
    const p2 = await photo(hotel.token, { r: 4, g: 5, b: 6 });
    const first = await http.post(`${API}/partner/photos`).set(auth(hotel.token)).send({ productType: 'PROPERTY', productId: propertyId, items: [{ mediaId: p1 }] }).expect(201);
    const second = await http.post(`${API}/partner/photos`).set(auth(hotel.token)).send({ productType: 'PROPERTY', productId: propertyId, items: [{ mediaId: p2 }, { mediaId: p1 }] }).expect(201);
    expect((await t.prisma.partnerPhotoSet.findUniqueOrThrow({ where: { id: first.body.id } })).status).toBe('WITHDRAWN');
    const rejected = await http.post(`${API}/admin/partner-accounts/queue/photos/${second.body.id}/reject`).set(auth(admin)).send({ note: 'Please send photos without watermarks' }).expect(200);
    expect(rejected.body).toMatchObject({ status: 'REJECTED', reviewNote: 'Please send photos without watermarks' });
    const mine = await http.get(`${API}/partner/photos/PROPERTY/${propertyId}`).set(auth(hotel.token)).expect(200);
    expect(mine.body.latest).toMatchObject({ status: 'REJECTED', reviewNote: 'Please send photos without watermarks' });
    expect(mine.body.live.items).toEqual([]);
  });
});
