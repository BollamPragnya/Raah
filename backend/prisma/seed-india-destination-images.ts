/**
 * Assigns audited external photography to published India destinations that do not have a hero.
 *
 * Dry run:  npm run db:seed:india-destination-images
 * Apply:    npm run db:seed:india-destination-images -- --apply
 *
 * External URLs remain in Media.key, which the existing media API already exposes unchanged.
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';
import {
  IndiaDestinationImage,
  IndiaDestinationImageSeedStore,
  INDIA_DESTINATION_IMAGES,
  seedIndiaDestinationImages,
} from '../src/modules/catalogue/domain/india-destination-image-seed';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

const store: IndiaDestinationImageSeedStore = {
  async listDestinations() {
    return prisma.destination.findMany({
      where: { status: 'PUBLISHED', deletedAt: null },
      select: { id: true, slug: true, name: true, country: true, heroMediaId: true },
      orderBy: { slug: 'asc' },
    });
  },
  findMediaByKey: (key) => prisma.media.findUnique({ where: { key }, select: { id: true } }),
  createMedia: (image: IndiaDestinationImage) => prisma.media.create({
    data: {
      id: uuid7(),
      key: image.url,
      mime: image.mime,
      alt: image.alt,
      status: 'READY',
      bucket: 'public',
      scanStatus: 'CLEAN',
      purpose: 'CATALOGUE',
      ownerType: 'STAFF',
      originalName: image.title,
    },
    select: { id: true },
  }),
  async setHeroIfMissing(destinationId, mediaId) {
    const result = await prisma.destination.updateMany({
      where: { id: destinationId, heroMediaId: null },
      data: { heroMediaId: mediaId },
    });
    return result.count === 1;
  },
};

async function main(): Promise<void> {
  console.log(apply ? 'APPLYING India destination image changes.' : 'Dry run: nothing will be written. Pass --apply to write.');
  const report = await seedIndiaDestinationImages(store, apply);
  console.log([
    `Published India destinations: ${report.total}`,
    `mapped: ${report.mapped}`,
    `manual/existing preserved: ${report.preserved}`,
    `${apply ? 'updated' : 'would update'}: ${apply ? report.updated : report.planned}`,
    `media created: ${report.mediaCreated}`,
    `media reused: ${report.mediaReused}`,
  ].join(', '));
  console.log(`Audited image records: ${INDIA_DESTINATION_IMAGES.length}`);
  if (report.missingMapping.length) {
    console.warn(`Missing mappings (${report.missingMapping.length}): ${report.missingMapping.join(', ')}`);
    process.exitCode = 2;
  }
}

main()
  .catch((error: Error) => {
    console.error(`India destination image seed failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
