/**
 * Fills the storefront's Experiences category tiles on a live database:  npm run db:seed:experience-categories
 *
 *  - Adds the Karnataka destination and the three Western Ghats treks when they are missing (prices and durations are
 *    placeholders to correct in the admin portal; the storefront shows its own photo of each trek until a cover is uploaded).
 *  - Gives the demo experiences their category tags. Tags are only ever added, never removed or reordered away.
 *
 * Nothing is written unless --apply is passed; without it the plan is printed. Existing rows are never overwritten or
 * deleted, so it is safe to run again. Afterwards reindex search (admin portal > Search > Reindex) or restart the API.
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

const TREKS = [
  { slug: 'kumara-parvatha-trek', match: 'kumara', title: 'Kumara Parvatha Trek', hours: 48, pricePaise: 249_900, summary: "Mountain trails and sweeping Western Ghats views on one of Karnataka's toughest treks." },
  { slug: 'kudremukha-trek', match: 'kudremukh', title: 'Kudremukha Trek', hours: 48, pricePaise: 299_900, summary: 'Rolling shola grassland and misty ridges to the horse-face peak of Kudremukha.' },
  { slug: 'bandaje-falls-trek', match: 'bandaje', title: 'Bandaje Falls Trek', hours: 48, pricePaise: 279_900, summary: 'Forest trails to a tall waterfall in the Western Ghats, with a night under the stars.' },
];

/** Category tags for the demo experiences, by slug. */
const CATEGORIES: Record<string, string[]> = {
  'dal-lake-shikara-ride': ['Water sports', 'Cultural'],
  'gulmarg-gondola-ride': ['Adventure'],
  'solang-tandem-paragliding': ['Adventure'],
  'nubra-valley-day-trip': ['Adventure', 'Solo travel'],
  'pichola-sunset-boat-ride': ['Water sports', 'Cultural'],
  'munnar-tea-estate-walk': ['Solo travel'],
  'tanah-lot-sunset-tour': ['Cultural'],
  'phi-phi-speedboat-day': ['Adventure', 'Water sports'],
  'dubai-desert-safari': ['Adventure', 'Wildlife'],
  'gardens-by-the-bay-evening': ['Cultural'],
};

const tagKey = (t: string) => t.toLowerCase().replace(/[^a-z]/g, '');

async function main(): Promise<void> {
  console.log(apply ? 'APPLYING changes.' : 'Dry run: nothing will be written. Pass --apply to write.');
  const now = new Date();

  let karnataka = await prisma.destination.findUnique({ where: { slug: 'karnataka' } });
  if (!karnataka) {
    console.log('+ destination Karnataka');
    if (apply) {
      karnataka = await prisma.destination.create({
        data: {
          id: uuid7(), slug: 'karnataka', name: 'Karnataka', country: 'India', region: 'South India', summary: 'Western Ghats treks, coffee hills and waterfalls.',
          description: { text: 'Western Ghats treks, coffee hills and waterfalls.' }, status: 'PUBLISHED', publishedAt: now, sortOrder: await prisma.destination.count(),
        },
      });
    }
  }

  for (const trek of TREKS) {
    const existing = await prisma.experience.findFirst({ where: { deletedAt: null, OR: [{ slug: trek.slug }, { title: { contains: trek.match, mode: 'insensitive' } }] } });
    if (existing) {
      console.log(`= ${trek.title} already exists (${existing.slug}); left as is`);
      continue;
    }
    console.log(`+ experience ${trek.title}`);
    if (apply && karnataka) {
      await prisma.experience.create({
        data: {
          id: uuid7(), slug: trek.slug, title: trek.title, summary: trek.summary, description: { text: trek.summary }, destinationId: karnataka.id, durationHours: trek.hours,
          basePricePaise: trek.pricePaise, tags: ['Trekking', 'Adventure'], status: 'PUBLISHED', publishedAt: now,
        },
      });
    }
  }

  for (const [slug, wanted] of Object.entries(CATEGORIES)) {
    const row = await prisma.experience.findFirst({ where: { slug, deletedAt: null } });
    if (!row) {
      console.log(`- ${slug} not found; skipped`);
      continue;
    }
    const missing = wanted.filter((tag) => !row.tags.some((t) => tagKey(t) === tagKey(tag)));
    if (!missing.length) continue;
    console.log(`~ ${slug}: add ${missing.join(', ')}`);
    if (apply) await prisma.experience.update({ where: { id: row.id }, data: { tags: [...row.tags, ...missing] } });
  }
}

main()
  .catch((e: Error) => {
    console.error(`Failed: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
