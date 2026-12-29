/**
 * Assigns audited destination photography to published India packages without a hero.
 *
 * Dry run:  npm run db:seed:india-package-images
 * Apply:    npm run db:seed:india-package-images -- --apply
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';
import { type IndiaPackageImageSeedStore, seedIndiaPackageImages } from '../src/modules/catalogue/domain/india-package-image-seed';
import type { IndiaDestinationImage } from '../src/modules/catalogue/domain/india-destination-image-seed';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

const textValues = (value: unknown): string[] => Array.isArray(value) ? value.flatMap((item) => {
  if (typeof item === 'string') return [item];
  if (!item || typeof item !== 'object') return [];
  const record = item as Record<string, unknown>;
  return [record.name, record.title, record.description].filter((entry): entry is string => typeof entry === 'string');
}) : [];

const store: IndiaPackageImageSeedStore = {
  async listPackages() {
    const rows = await prisma.package.findMany({
      where: { status: 'PUBLISHED', deletedAt: null, destination: { country: { in: ['India', 'IN', 'IND'], mode: 'insensitive' } } },
      orderBy: { id: 'asc' },
      select: { id: true, slug: true, title: true, heroMediaId: true, gallery: true, highlights: true, days: { orderBy: { dayNumber: 'asc' }, select: { title: true, description: true, activities: true } }, destination: { select: { slug: true, name: true, country: true } } },
    });
    return rows.map((row) => ({
      id: row.id, slug: row.slug, title: row.title, heroMediaId: row.heroMediaId,
      hasGallery: Array.isArray(row.gallery) && row.gallery.length > 0,
      destinationSlug: row.destination.slug, destinationName: row.destination.name, destinationCountry: row.destination.country,
      itinerary: [...textValues(row.highlights), ...row.days.flatMap((day) => [day.title, day.description ?? '', ...textValues(day.activities)])],
    }));
  },
  findMediaByKey: (key) => prisma.media.findUnique({ where: { key }, select: { id: true } }),
  createMedia: (image: IndiaDestinationImage) => prisma.media.create({
    data: { id: uuid7(), key: image.url, mime: image.mime, alt: image.alt, status: 'READY', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE', ownerType: 'STAFF', originalName: image.title },
    select: { id: true },
  }),
  async setImagesIfMissing(packageId, heroMediaId, galleryMediaIds) {
    const result = await prisma.package.updateMany({
      where: { id: packageId, heroMediaId: null, OR: [{ gallery: { equals: Prisma.DbNull } }, { gallery: { equals: [] } }] },
      data: { heroMediaId, gallery: galleryMediaIds.map((mediaId) => ({ mediaId })) },
    });
    return result.count === 1;
  },
  async publishChange(packageId, slug) {
    await prisma.outboxEvent.create({ data: { id: uuid7(), name: 'catalogue.published', aggregateType: 'package', aggregateId: packageId, payload: { entityType: 'package', entityId: packageId, slug } } });
  },
};

async function main(): Promise<void> {
  console.log(apply ? 'APPLYING India package image changes.' : 'Dry run: nothing will be written. Pass --apply to write.');
  const report = await seedIndiaPackageImages(store, apply);
  console.log([
    `Published India packages: ${report.total}`,
    `mapped: ${report.mapped}`,
    `manual/existing preserved: ${report.preserved}`,
    `${apply ? 'updated' : 'would update'}: ${apply ? report.updated : report.planned}`,
    `media created: ${report.mediaCreated}`,
    `media reused: ${report.mediaReused}`,
  ].join(', '));
  console.log(`Distinct images selected: ${Object.keys(report.byImage).length}`);
  if (report.missingMapping.length) {
    console.warn(`Missing mappings (${report.missingMapping.length}): ${report.missingMapping.join(', ')}`);
    process.exitCode = 2;
  }
}

main().catch((error: Error) => { console.error(`India package image seed failed: ${error.message}`); process.exitCode = 1; }).finally(() => prisma.$disconnect());
