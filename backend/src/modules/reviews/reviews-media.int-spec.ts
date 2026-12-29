/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomInt, randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';

const API = '/api/v1';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(256, 7)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(2048, 9)]);

describe('review photos and reels with moderation (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let staff: string;
  let destinationId: string;

  async function signUp() {
    const phone = `9${randomInt(100_000_000, 999_999_999)}`;
    const otp = await http.post(`${API}/auth/otp/request`).send({ phone }).expect(200);
    const login = await http.post(`${API}/auth/otp/verify`).send({ phone, code: otp.body.devCode }).expect(200);
    return { token: login.body.accessToken as string, userId: login.body.user.id as string };
  }

  /** A traveller who finished a trip and wrote a review. */
  async function reviewer() {
    const u = await signUp();
    const exp = await t.prisma.experience.create({ data: { id: uuid7(), slug: `rv-${randomUUID().slice(0, 8)}`, title: 'Reviewed', destinationId, basePricePaise: 100_000, status: 'PUBLISHED' } });
    await t.prisma.booking.create({
      data: { id: uuid7(), ref: `AF-26-${randomUUID().slice(0, 6).toUpperCase()}`, userId: u.userId, status: 'COMPLETED', totalPaise: 100_000, items: { create: [{ id: uuid7(), productType: 'EXPERIENCE', productId: exp.id, title: 'Reviewed', qty: 1, unitPricePaise: 100_000, totalPaise: 100_000, status: 'COMPLETED', meta: {} }] } },
    });
    const review = (await http.post(`${API}/reviews`).set(auth(u.token)).send({ productType: 'EXPERIENCE', productId: exp.id, rating: 5, title: 'Wonderful' }).expect(201)).body;
    return { ...u, reviewId: review.id as string, productId: exp.id };
  }

  const upload = (token: string, reviewId: string, kind: string, type: string, body: Buffer) => http.post(`${API}/reviews/${reviewId}/media?kind=${kind}&caption=Sunset`).set(auth(token)).set('Content-Type', type).send(body);

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `goa-${randomUUID().slice(0, 8)}`, name: 'Goa', country: 'India', status: 'PUBLISHED' } });
    const email = `mod-${randomUUID().slice(0, 6)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, roles: ['SUPPORT_AGENT'], staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    staff = (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken;
  });
  afterAll(async () => t.close());

  it('keeps an upload out of sight until a moderator approves it, then serves it through a signed link', async () => {
    const r = await reviewer();
    const photo = (await upload(r.token, r.reviewId, 'PHOTO', 'image/jpeg', JPEG).expect(201)).body;
    const reel = (await upload(r.token, r.reviewId, 'REEL', 'video/mp4', MP4).expect(201)).body;
    expect(photo.status).toBe('PENDING');

    const pub = () => http.get(`${API}/reviews?productType=EXPERIENCE&productId=${r.productId}`).expect(200);
    expect((await pub()).body.items[0].media).toEqual([]); // the text is live, the files are not
    expect((await http.get(`${API}/reviews/${r.reviewId}/media`).set(auth(r.token)).expect(200)).body).toHaveLength(2);

    const queue = (await http.get(`${API}/admin/reviews/media`).set(auth(staff)).expect(200)).body as any[];
    const mine = queue.filter((m) => m.reviewId === r.reviewId);
    expect(mine).toHaveLength(2);
    expect(mine[0].review).toMatchObject({ rating: 5 });
    await http.post(`${API}/admin/reviews/media/${reel.id}/decide`).set(auth(staff)).send({ verdict: 'REJECTED' }).expect(400); // a reason is required
    await http.post(`${API}/admin/reviews/media/${reel.id}/decide`).set(auth(staff)).send({ verdict: 'REJECTED', note: 'Shows other guests' }).expect(200);
    await http.post(`${API}/admin/reviews/media/${photo.id}/decide`).set(auth(staff)).send({ verdict: 'APPROVED' }).expect(200);
    await http.post(`${API}/admin/reviews/media/${photo.id}/decide`).set(auth(staff)).send({ verdict: 'REJECTED', note: 'changed my mind' }).expect(409); // decided once

    const shown = (await pub()).body.items[0].media as any[];
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ kind: 'PHOTO', caption: 'Sunset' });
    const file = await request(t.app.getHttpServer()).get(new URL(shown[0].url).pathname + new URL(shown[0].url).search).expect(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    // the unsigned address is useless
    await request(t.app.getHttpServer()).get(new URL(shown[0].url).pathname).expect(404);
    // the author sees why the reel was turned down
    const own = (await http.get(`${API}/reviews/${r.reviewId}/media`).set(auth(r.token)).expect(200)).body as any[];
    expect(own.find((m) => m.kind === 'REEL')).toMatchObject({ status: 'REJECTED', reviewNote: 'Shows other guests' });
  });

  it('checks files by their bytes and caps what a review can carry', async () => {
    const r = await reviewer();
    expect((await upload(r.token, r.reviewId, 'PHOTO', 'image/png', JPEG).expect(400)).body.detail).toMatch(/does not match/);
    expect((await upload(r.token, r.reviewId, 'PHOTO', 'text/html', Buffer.from('<script>x</script>')).expect(400)).body.detail).toMatch(/JPEG, PNG or WebP/);
    expect((await upload(r.token, r.reviewId, 'REEL', 'image/jpeg', JPEG).expect(400)).body.detail).toMatch(/MP4 or WebM/);
    const big = Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024 + 10, 1)]);
    // Refused up front: depending on timing the client sees our 400 or the connection being closed on it; either way nothing is kept.
    await upload(r.token, r.reviewId, 'PHOTO', 'image/jpeg', big).then((res) => { expect(res.status).toBe(400); expect(res.body.detail).toMatch(/larger than 5 MB/); }, (err) => expect(String(err)).toMatch(/ECANCELED|EPIPE|ECONNRESET/));
    expect(await t.prisma.reviewMedia.count({ where: { reviewId: r.reviewId } })).toBe(0);
    for (let i = 0; i < 3; i++) await upload(r.token, r.reviewId, 'PHOTO', 'image/jpeg', JPEG).expect(201);
    expect((await upload(r.token, r.reviewId, 'PHOTO', 'image/jpeg', JPEG).expect(409)).body.detail).toMatch(/at most 3/);
  });

  it('lets only the author add or remove media, and only staff moderate', async () => {
    const r = await reviewer();
    const other = await signUp();
    await upload(other.token, r.reviewId, 'PHOTO', 'image/jpeg', JPEG).expect(404);
    await http.get(`${API}/reviews/${r.reviewId}/media`).set(auth(other.token)).expect(404);
    const m = (await upload(r.token, r.reviewId, 'PHOTO', 'image/jpeg', JPEG).expect(201)).body;
    await http.delete(`${API}/reviews/media/${m.id}`).set(auth(other.token)).expect(404);
    await http.post(`${API}/admin/reviews/media/${m.id}/decide`).set(auth(r.token)).send({ verdict: 'APPROVED' }).expect(403);
    await http.get(`${API}/admin/reviews/media`).set(auth(r.token)).expect(403);
    await http.delete(`${API}/reviews/media/${m.id}`).set(auth(r.token)).expect(204);
    expect(await t.prisma.reviewMedia.count({ where: { reviewId: r.reviewId } })).toBe(0);
  });
});
