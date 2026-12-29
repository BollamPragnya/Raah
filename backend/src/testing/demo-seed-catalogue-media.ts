/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Demo data for the Dev 3 screens (catalogue media, partner photos, rate calendar, CMS pages). Runs after the base demo
 * catalogue and is safe to run again (it stops if the hotel partner already exists).
 *
 * Hotel partner: hotel@anytymfly.test / Partner#12345 (partner portal), owns Palm Grove Resort (Goa) and its rooms.
 *   - Palm Grove Resort and both rooms have photos (cut from the storefront's travel images, resized like real uploads).
 *   - The partner has sent new Pool Villa photos for review: Admin > Partner accounts > Photos.
 *   - Garden Room has weekend prices, a closed day and a minimum stay: Admin > the stay > Rate calendar.
 * CMS page: /goa-travel-guide (hero image, image, gallery and a collection), editable at Admin > Content > Pages.
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { uuid7 } from '../common/ids/uuid7';
import { OBJECT_STORAGE, ObjectStorage } from '../common/storage/object-storage';
import { MediaResizeProcessor } from '../modules/media';
import type { TestApp } from './app-harness';
import { DEMO_SCENES, demoPhoto, type DemoScene } from './demo-photos';

const API = '/api/v1';
const DAY = 86_400_000;
const PDF = Buffer.from('%PDF-1.4\n% demo').toString('base64');
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

export async function seedCatalogueMedia(t: TestApp): Promise<void> {
  const prisma = t.prisma;
  const http = request(t.app.getHttpServer());
  const email = 'hotel@anytymfly.test';
  if (await prisma.user.findUnique({ where: { email } })) return;

  const storage = t.app.get<ObjectStorage>(OBJECT_STORAGE);
  const resize = t.app.get(MediaResizeProcessor);
  const now = new Date();

  /** Stores a demo photo like a checked upload: original in the public bucket, READY, then resized. */
  const photo = async (scene: DemoScene, owner?: { partnerId: string }) => {
    const alt = DEMO_SCENES[scene].alt;
    const id = uuid7();
    const key = `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}/original.jpg`;
    const body = await demoPhoto(scene);
    await storage.put({ bucket: 'public', key, body, contentType: 'image/jpeg' });
    await prisma.media.create({
      data: {
        id, key, mime: 'image/jpeg', sizeBytes: body.length, width: 1600, height: 1067, alt, status: 'READY', bucket: 'public', scanStatus: 'CLEAN',
        purpose: owner ? 'PARTNER_PHOTO' : 'CATALOGUE', ownerType: owner ? 'PARTNER' : 'STAFF', ownerId: owner?.partnerId, originalName: `${scene}.jpg`,
      },
    });
    await resize.process(id);
    return id;
  };

  // A collection and a CMS page that use images, so the storefront renders every image block.
  const goaPackages = await prisma.package.findMany({ where: { destination: { slug: 'goa' }, status: 'PUBLISHED' }, take: 3 });
  const goaExperiences = await prisma.experience.findMany({ where: { destination: { slug: 'goa' }, status: 'PUBLISHED' }, take: 2 });
  const collectionId = uuid7();
  await prisma.collection.create({
    data: {
      id: collectionId, slug: `goa-favourites-${randomUUID().slice(0, 4)}`, name: 'Goa favourites', description: 'What our travellers book again and again.', status: 'PUBLISHED', publishedAt: now,
      items: [
        ...goaPackages.map((p, i) => ({ itemType: 'package', itemId: p.id, sortOrder: i + 1 })),
        ...goaExperiences.map((e, i) => ({ itemType: 'experience', itemId: e.id, sortOrder: 10 + i })),
      ],
    },
  });
  if (!(await prisma.page.findUnique({ where: { slug: 'goa-travel-guide' } }))) {
    const banner = await photo('beach');
    const sunset = await photo('riverSunset');
    await prisma.page.create({
      data: {
        id: uuid7(), slug: 'goa-travel-guide', title: 'Goa travel guide', status: 'PUBLISHED', publishedAt: now,
        seo: { title: 'Goa travel guide: when to go and where to stay', description: 'Beaches, food and the best time to visit Goa, from the AnytymFly team.', image: banner },
        blocks: [
          { type: 'hero', heading: 'Goa, the easy way', subheading: 'Beaches, food and slow evenings: our team’s guide.', image: { mediaId: banner }, cta: { label: 'See Goa holidays', href: '/search?type=package&destination=goa' } },
          { type: 'heading', text: 'When to go' },
          { type: 'richText', html: '<p><strong>November to February</strong> is dry and warm. The monsoon (June to September) is green, quiet and cheaper.</p>' },
          { type: 'image', image: { mediaId: sunset }, caption: 'Sunsets are best from the beaches of North Goa.', size: 'wide' },
          { type: 'collection', collectionId, heading: 'Our Goa favourites', limit: 6 },
          { type: 'faq', items: [{ question: 'Do I need a car?', answer: 'No. Taxis and scooters are easy to hire, and most of our stays include airport transfers.' }] },
        ],
      },
    });
  }
}
