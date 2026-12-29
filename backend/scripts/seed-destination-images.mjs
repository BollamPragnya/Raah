// Gives every holiday package photos of its destination's popular spots, so listing cards are not blank or repeated.
// Run from backend: node scripts/seed-destination-images.mjs   (after the holiday seeds)
// Local development database only. Re-running is safe: photos are matched by URL and the assignment is deterministic.
// Photo data lives in destination-images.json ({ <destination-slug>: { destination, images: [{ spot, url, author, license, ... }] } }).
// Every photo is a freely licensed Wikimedia Commons file, linked directly (nothing is downloaded or stored).
// For each package the hero is a spot the package actually visits; the rest of its gallery is rotated per package so
// neighbouring cards in the same destination open with different photos.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const DATA = JSON.parse(readFileSync(new URL('./destination-images.json', import.meta.url), 'utf8'));
const GALLERY_SIZE = 5;
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const prisma = new PrismaClient();
try {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use this script only with a local development database.');

  let packagesDone = 0, packagesChanged = 0, photos = 0, skipped = 0;
  for (const [slug, entry] of Object.entries(DATA)) {
    if (entry.images.length === 0) { skipped++; continue; }
    // One Media row per photo (the URL is its key).
    const media = [];
    for (const img of entry.images) {
      const row = await prisma.media.upsert({
        where: { key: img.url },
        update: { alt: `${img.spot}, ${entry.destination}`, width: img.width, height: img.height },
        create: { id: randomUUID(), key: img.url, mime: 'image/jpeg', status: 'READY', alt: `${img.spot}, ${entry.destination}`, width: img.width, height: img.height, originalName: img.title },
      });
      media.push({ id: row.id, spot: img.spot, spotKey: norm(img.spot.split(/ & | via /)[0]) });
      photos++;
    }
    const packages = await prisma.package.findMany({
      where: { status: 'PUBLISHED', deletedAt: null, destination: { slug } },
      orderBy: { slug: 'asc' },
      select: { id: true, slug: true, heroMediaId: true, highlights: true },
    });
    for (const [i, pkg] of packages.entries()) {
      const stops = (Array.isArray(pkg.highlights) ? pkg.highlights : []).map((h) => norm(h?.name));
      // Photos of places this package visits come first; ties rotate with the package's position.
      const visited = media.filter((m) => stops.some((s) => s && (s.includes(m.spotKey) || m.spotKey.includes(s))));
      const first = visited.length ? visited[i % visited.length] : media[i % media.length];
      const start = media.indexOf(first);
      const ordered = media.map((_, k) => media[(start + k) % media.length]).slice(0, GALLERY_SIZE);
      const gallery = ordered.map((m) => ({ mediaId: m.id, caption: m.spot }));
      await prisma.package.update({ where: { id: pkg.id }, data: { heroMediaId: first.id, gallery } });
      if (pkg.heroMediaId !== first.id) {
        packagesChanged++;
        await prisma.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: pkg.id, payload: { entityType: 'package', entityId: pkg.id, slug: pkg.slug } } });
      }
      packagesDone++;
    }
    console.log(`${entry.destination}: ${entry.images.length} photos, ${packages.length} packages`);
  }
  console.log(`Destinations ${Object.keys(DATA).length - skipped} | photos ${photos} | packages updated ${packagesDone} (new hero on ${packagesChanged}) | destinations without photos ${skipped}.`);
} finally {
  await prisma.$disconnect();
}
