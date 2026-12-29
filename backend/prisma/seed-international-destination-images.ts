/**
 * Dry run: npm run db:seed:international-destination-images
 * Apply (only after reviewing the dry run):
 * npm run db:seed:international-destination-images -- --apply
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';
import {
  type InternationalDestinationImage,
  type InternationalDestinationImageSeedStore,
  INTERNATIONAL_DESTINATION_IMAGES,
  seedInternationalDestinationImages,
} from '../src/modules/catalogue/domain/international-destination-image-seed';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

const store: InternationalDestinationImageSeedStore = {
  async listDestinations() {
    const rows = await prisma.destination.findMany({
      where: { status: 'PUBLISHED', deletedAt: null },
      select: { id: true, slug: true, country: true, heroMediaId: true },
      orderBy: { slug: 'asc' },
    });
    const mediaIds = rows.map((row) => row.heroMediaId).filter((id): id is string => !!id);
    const media = await prisma.media.findMany({ where: { id: { in: mediaIds } }, select: { id: true, key: true } });
    const mediaKeyById = new Map(media.map((item) => [item.id, item.key]));
    return rows.map((row) => ({ ...row, heroMediaKey: row.heroMediaId ? mediaKeyById.get(row.heroMediaId) ?? null : null }));
  },
  findMediaByKey: (key) => prisma.media.findUnique({ where: { key }, select: { id: true } }),
  createMedia: (image: InternationalDestinationImage) => prisma.media.create({
    data: {
      id: uuid7(), key: image.url, mime: 'image/jpeg',
      alt: `Hero image for ${image.slug.replace(/-/g, ' ')}`,
      status: 'READY', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE',
      originalName: `international-destination-${image.slug}.jpg`,
    },
    select: { id: true },
  }),
  async setHeroIfMissing(destinationId, mediaId) {
    const result = await prisma.destination.updateMany({ where: { id: destinationId, heroMediaId: null }, data: { heroMediaId: mediaId } });
    return result.count === 1;
  },
};

async function main(): Promise<void> {
  console.log(apply ? 'APPLYING International destination image changes.' : 'Dry run: nothing will be written. Pass --apply to write.');
  const report = await seedInternationalDestinationImages(store, apply);
  console.log([
    `Published International destinations: ${report.total}`,
    `matched: ${report.matched.length}`,
    `missing mappings: ${report.missing.length}`,
    `conflicts preserved: ${report.conflicts.length}`,
    `mapped slugs not found: ${report.notFound.length}`,
    `${apply ? 'updated' : 'would update'}: ${apply ? report.updated : report.planned}`,
    `media created: ${report.mediaCreated}`,
    `media reused: ${report.mediaReused}`,
  ].join(', '));
  console.log(`Saved mapping records: ${INTERNATIONAL_DESTINATION_IMAGES.length}`);
  if (report.missing.length) console.warn(`Missing mappings: ${report.missing.join(', ')}`);
  if (report.conflicts.length) console.warn(`Conflicts preserved: ${report.conflicts.join(', ')}`);
  if (report.notFound.length) console.warn(`Mapped slugs not found: ${report.notFound.join(', ')}`);
}

main()
  .catch((error: Error) => { console.error(`International destination image seed failed: ${error.message}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
