/**
 * Gives each experience its own cover photo:  npm run db:seed:experience-images  (dry run)  /  ... -- --apply
 *
 * prisma/data/experience-images.json maps an experience title to the image path the escape2explore storefront serves it
 * from (taken from its packages API). Images stay where they are published: one media row per photo whose key is the
 * full URL, like the other local demo photos. Matching is by title, ignoring case, spaces and punctuation.
 * An experience that already has a photo is replaced only when it has a match here; others are left alone.
 * Afterwards reindex search (admin portal > Search > Reindex) or restart the API.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

const BASE = 'https://dq1q7qkthxkc0.cloudfront.net/';
const IMAGES = JSON.parse(readFileSync(join(__dirname, 'data', 'experience-images.json'), 'utf8')) as Record<string, string>;

const titleKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Our title -> title as spelled in the source data. */
const ALIASES: Record<string, string> = {
  'Kudremukha Trek': 'Kudremukh Trek',
  'Siddara Betta Sunrise Trek with Water Activities': 'Siddara Betta Sunrise Trek with water Activites',
};
for (const [ours, theirs] of Object.entries(ALIASES)) if (IMAGES[theirs]) IMAGES[ours] = IMAGES[theirs];
const byTitle = new Map(Object.entries(IMAGES).map(([title, path]) => [titleKey(title), path]));

/** Exact title first; then a title that only differs by a suffix such as " by escape2explore". */
function imageFor(title: string): string | undefined {
  const key = titleKey(title);
  const exact = byTitle.get(key);
  if (exact) return exact;
  for (const [k, path] of byTitle) if (key.length >= 12 && (k.startsWith(key) || key.startsWith(k))) return path;
  return undefined;
}

async function mediaFor(path: string, alt: string): Promise<string> {
  const url = BASE + path;
  const existing = await prisma.media.findUnique({ where: { key: url } });
  if (existing) return existing.id;
  const id = uuid7();
  await prisma.media.create({
    data: {
      id, key: url, mime: 'image/webp', alt, status: 'READY', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE', ownerType: 'STAFF',
      originalName: path.split('/').pop() ?? path, variants: { widths: [500, 960, 1280, 1920].map((width) => ({ width, webp: url, avif: url })) },
    },
  });
  return id;
}

async function main(): Promise<void> {
  console.log(apply ? 'APPLYING changes.' : 'Dry run: nothing will be written. Pass --apply to write.');
  const rows = await prisma.experience.findMany({ where: { deletedAt: null }, select: { id: true, title: true } });
  let matched = 0;
  const missing: string[] = [];
  for (const row of rows) {
    const path = imageFor(row.title);
    if (!path) {
      missing.push(row.title);
      continue;
    }
    matched++;
    if (!apply) continue;
    const mediaId = await mediaFor(path, row.title);
    await prisma.experience.update({ where: { id: row.id }, data: { heroMediaId: mediaId, gallery: [{ mediaId }] } });
  }
  console.log(`${apply ? 'Updated' : 'Would update'} ${matched} of ${rows.length} experiences.`);
  if (missing.length) console.log(`No image for ${missing.length}: ${missing.join(' | ')}`);
}

main()
  .catch((e: Error) => {
    console.error(`Failed: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
