/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';

const API = '/api/v1';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('CMS pages built from blocks (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let editor: string;

  async function staffToken(roles: string[]) {
    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name: 'Editor', roles: roles as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    return (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken as string;
  }

  async function cmsImage(width: number, height: number) {
    const png = await sharp({ create: { width, height, channels: 3, background: { r: 250, g: 120, b: 60 } } }).png().toBuffer();
    const slot = await http.post(`${API}/media/presign`).set(auth(editor)).send({ purpose: 'CMS', fileName: 'banner.png', contentType: 'image/png', sizeBytes: png.length, alt: 'Sunset over Palolem' }).expect(200);
    let form = http.post(new URL(slot.body.uploadUrl).pathname);
    for (const [k, v] of Object.entries(slot.body.fields as Record<string, string>)) form = form.field(k, v);
    await form.attach('file', png, { filename: 'banner.png', contentType: 'image/png' }).expect(204);
    await http.post(`${API}/media/${slot.body.assetId}/confirm`).set(auth(editor)).expect(200);
    return slot.body.assetId as string;
  }

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    editor = await staffToken(['CONTENT_EDITOR']);
  });
  afterAll(async () => t.close());

  it('saves cleaned blocks as a draft, previews them, and publishes a page whose images arrive with their sizes', async () => {
    const banner = await cmsImage(1600, 600);
    const inline = await cmsImage(800, 600);
    // A collection with one published package for the collection block.
    const destinationId = uuid7();
    await t.prisma.destination.create({ data: { id: destinationId, slug: `goa-${randomUUID().slice(0, 6)}`, name: 'Goa', country: 'India', status: 'PUBLISHED' } });
    const pkgId = uuid7();
    await t.prisma.package.create({ data: { id: pkgId, slug: `goa-pkg-${randomUUID().slice(0, 6)}`, title: 'Goa Beach Escape', destinationId, durationDays: 4, basePricePaise: 1_200_000, status: 'PUBLISHED', heroMediaId: inline } });
    const collectionId = uuid7();
    await t.prisma.collection.create({ data: { id: collectionId, slug: `beach-${randomUUID().slice(0, 6)}`, name: 'Beach escapes', status: 'PUBLISHED', items: [{ itemType: 'package', itemId: pkgId }] } });

    const slug = `diwali-${randomUUID().slice(0, 6)}`;
    const created = await http.post(`${API}/admin/content/pages`).set(auth(editor)).send({ slug, title: 'Diwali offers', blocks: [{ type: 'heading', text: 'Festive getaways' }] }).expect(201);
    const id = created.body.id as string;

    const saved = await http
      .put(`${API}/admin/cms/pages/${id}/blocks`)
      .set(auth(editor))
      .send({
        title: 'Diwali offers 2026',
        seo: { title: 'Diwali holiday offers', description: 'Festive trips from AnytymFly' },
        blocks: [
          { type: 'hero', heading: 'Light up your holidays', image: { mediaId: banner }, cta: { label: 'See offers', href: '/offers' } },
          { type: 'richText', html: '<p>Up to <strong>20% off</strong><script>steal()</script><a href="javascript:x">x</a></p>' },
          { type: 'image', image: { mediaId: inline, alt: 'Goa beach' }, caption: 'Goa', size: 'wide' },
          { type: 'collection', heading: 'Beach escapes', collectionId },
          { type: 'faq', items: [{ question: 'Can I pay in parts?', answer: 'Yes, with a deposit.' }] },
        ],
      })
      .expect(200);
    expect(saved.body).toMatchObject({ title: 'Diwali offers 2026', hasDraft: true, status: 'DRAFT' });
    expect(saved.body.blocks[1].html).toBe('<p>Up to <strong>20% off</strong><a rel="noopener noreferrer nofollow">x</a></p>');
    expect(saved.body.media[banner]).toMatchObject({ width: 1600, height: 600, alt: 'Sunset over Palolem' });
    expect(saved.body.collections[collectionId].items).toEqual([expect.objectContaining({ type: 'package', id: pkgId, href: expect.stringMatching(/^\/packages\//), title: 'Goa Beach Escape' })]);

    // Bad blocks are refused with a path, unsafe links too.
    const bad = await http.put(`${API}/admin/cms/pages/${id}/blocks`).set(auth(editor)).send({ blocks: [{ type: 'cta', heading: 'x', button: { label: 'Go', href: 'javascript:alert(1)' } }] }).expect(400);
    expect(bad.body.code).toBe('CAT_BLOCK_INVALID');
    expect(bad.body.errors[0].path).toBe('0.button.href');

    // Preview cleans and resolves without saving.
    const preview = await http.post(`${API}/admin/cms/preview`).set(auth(editor)).send({ blocks: [{ type: 'image', image: { mediaId: inline } }] }).expect(200);
    expect(preview.body.media[inline]).toMatchObject({ width: 800, height: 600 });

    // Nothing is live before publishing; after it, the storefront gets blocks, media and cards in one response.
    await http.get(`${API}/cms/pages/${slug}`).expect(404);
    await http.post(`${API}/admin/content/pages/${id}/publish`).set(auth(editor)).send({}).expect(200);
    const live = await http.get(`${API}/cms/pages/${slug}`).expect(200);
    expect(live.body.title).toBe('Diwali offers 2026');
    expect(live.body.blocks.map((b: any) => b.type)).toEqual(['hero', 'richText', 'image', 'collection', 'faq']);
    expect(live.body.media[inline]).toMatchObject({ width: 800, height: 600 });
    expect(live.body.collections[collectionId].name).toBe('Beach escapes');
    const legacy = await http.get(`${API}/pages/${slug}`).expect(200);
    expect(legacy.body.media[banner]).toBeDefined();

    // A consultant cannot edit pages.
    const consultant = await staffToken(['CONSULTANT']);
    await http.put(`${API}/admin/cms/pages/${id}/blocks`).set(auth(consultant)).send({ blocks: [] }).expect(403);
  });
});
