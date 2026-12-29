/**
 * Adds photos to the places that  npm run db:seed:explorer-countries  created:  npm run db:seed:explorer-photos
 *
 * For each place without a photo it searches Wikimedia Commons (free-licensed photos, needs the internet), picks the first
 * landscape JPEG that is not a map, flag or logo, and registers it the way the other local demo photos are: one media row
 * whose key is the thumbnail URL, so the photo stays on Wikimedia. The destination's cover is set to its first place's photo
 * when it has none. Review the picks in the dry run; replace any you dislike from the admin portal's media library.
 *
 * Nothing is written unless --apply is passed. Places that already have a photo are left alone, so it is safe to run again.
 * Afterwards restart the API (the home page is cached for a minute).
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';
import { EXPLORER_PLACE_IMAGES, explorerImageAtWidth, explorerPlaceImage } from '../src/modules/catalogue/domain/explorer-place-image-seed';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

const SLUGS = ['japan', 'kenya', 'mauritius', 'new-zealand', 'norway', 'south-africa', 'sri-lanka', 'turkey', 'usa'];
/** Extra words that steer the search to a place rather than a map or a person. */
const HINT: Record<string, string> = {
  Tokyo: 'Tokyo skyline Tokyo Tower', 'Mount Fuji & Hakone': 'Mount Fuji Lake Ashi Hakone', Kyoto: 'Fushimi Inari torii gates Kyoto', Osaka: 'Osaka Castle',
  'Maasai Mara': 'Maasai Mara lion savannah', Amboseli: 'Amboseli elephants Kilimanjaro', 'Lake Nakuru': 'Lake Nakuru flamingos lake', 'Diani Beach': 'Diani Beach palm sand ocean',
  'Le Morne': 'Le Morne Brabant mountain', Chamarel: 'Chamarel waterfall', 'Île aux Cerfs': 'Ile aux Cerfs beach', 'Port Louis': 'Port Louis Caudan Waterfront',
  Queenstown: 'Queenstown Lake Wakatipu', 'Milford Sound': 'Milford Sound Mitre Peak', Rotorua: 'Rotorua Pohutu geyser', 'Franz Josef Glacier': 'Franz Josef Glacier',
  Geirangerfjord: 'Geirangerfjord', Tromsø: 'Tromso Arctic Cathedral northern lights', Bergen: 'Bergen Bryggen', 'Lofoten Islands': 'Lofoten Reine',
  'Cape Town': 'Cape Town Table Mountain', 'Kruger National Park': 'Kruger National Park elephant', 'Garden Route': 'Garden Route Knysna', Stellenbosch: 'Stellenbosch vineyard',
  Kandy: 'Kandy Temple of the Tooth lake', Ella: 'Nine Arches Bridge Ella', Sigiriya: 'Sigiriya rock', 'Galle Fort': 'Galle Fort lighthouse',
  Istanbul: 'Hagia Sophia Istanbul Bosphorus', Cappadocia: 'Cappadocia hot air balloons', Pamukkale: 'Pamukkale travertine terraces', Antalya: 'Antalya Kaleici harbour',
  'New York City': 'Manhattan skyline New York', 'Grand Canyon': 'Grand Canyon South Rim', 'San Francisco': 'Golden Gate Bridge San Francisco', Yellowstone: 'Grand Prismatic Spring Yellowstone',
};
const SKIP = /map|flag|logo|coat of arms|locator|diagram|plan|chart|poster|stamp|portrait|interior|office|building|delivery|bicycle/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Pick = { title: string; url: string; width: number };

async function findPhoto(place: string, country: string): Promise<Pick | null> {
  const q = `${HINT[place] ?? `${place} ${country}`} filetype:bitmap`;
  const api = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1920`;
  let res = await fetch(api, { headers: { 'User-Agent': 'AnytymflyDev/1.0 (local seed script)' } });
  for (let wait = 5000; res.status === 429 && wait <= 40_000; wait *= 2) {
    await sleep(wait);
    res = await fetch(api, { headers: { 'User-Agent': 'AnytymflyDev/1.0 (local seed script)' } });
  }
  if (!res.ok) throw new Error(`Commons search failed (${res.status})`);
  await sleep(1500);
  const data = (await res.json()) as { query?: { pages?: Record<string, { index: number; title: string; imageinfo?: Array<{ thumburl: string; width: number; height: number; mime: string }> }> } };
  const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => a.index - b.index);
  for (const p of pages) {
    const i = p.imageinfo?.[0];
    if (!i || i.mime !== 'image/jpeg' || SKIP.test(p.title) || i.width < 1600) continue;
    const ratio = i.width / i.height;
    if (ratio < 1.2 || ratio > 2.2) continue;
    return { title: p.title.replace(/^File:/, ''), url: i.thumburl.replace(/\?.*$/, ''), width: i.width };
  }
  return null;
}

async function mediaFor(pick: Pick, alt: string): Promise<string> {
  const existing = await prisma.media.findUnique({ where: { key: pick.url } });
  if (existing) return existing.id;
  const id = uuid7();
  const widths = [500, 960, 1280, 1920].filter((w) => w <= pick.width).map((w) => ({ width: w, webp: explorerImageAtWidth(pick.url, w), avif: explorerImageAtWidth(pick.url, w) }));
  await prisma.media.create({
    data: { id, key: pick.url, mime: 'image/jpeg', alt, status: 'READY', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE', ownerType: 'STAFF', originalName: pick.title, variants: { widths } },
  });
  return id;
}

async function main(): Promise<void> {
  console.log(apply ? 'APPLYING changes.' : 'Dry run: nothing will be written. Pass --apply to write.');
  const reviewedHighlightsFound = new Set<string>();
  for (const slug of SLUGS) {
    const d = await prisma.destination.findFirst({ where: { slug, deletedAt: null } });
    if (!d || !Array.isArray(d.highlights)) continue;
    const places = d.highlights as Array<{ name: string; description?: string; mediaId?: string }>;
    for (const [placeIndex, place] of places.entries()) {
      const reviewed = explorerPlaceImage(slug, place.name);
      if (reviewed) reviewedHighlightsFound.add(`${reviewed.destinationSlug}:${reviewed.place}`);
      if (place.mediaId) continue;
      const pick = reviewed ? { title: reviewed.title, url: reviewed.url, width: reviewed.width } : await findPhoto(place.name, d.country);
      if (!pick) {
        console.log(`- ${d.name} / ${place.name}: no suitable photo found`);
        continue;
      }
      console.log(`+ ${d.name} / ${place.name}: ${pick.title}`);
      if (apply) {
        const mediaId = await mediaFor(pick, `${place.name}, ${d.name}`);
        // Patch only this missing mediaId. Do not replace the complete JSON array,
        // because another editor may have changed its text or other highlights.
        await prisma.$executeRaw(Prisma.sql`
          UPDATE "destinations"
          SET "highlights" = jsonb_set("highlights"::jsonb, ARRAY[${String(placeIndex)}, 'mediaId'], to_jsonb(${mediaId}::text), true)
          WHERE "id" = ${d.id}
            AND "highlights"::jsonb #>> ARRAY[${String(placeIndex)}, 'name'] = ${place.name}
            AND COALESCE("highlights"::jsonb #>> ARRAY[${String(placeIndex)}, 'mediaId'], '') = ''
        `);
      }
    }
  }
  for (const image of EXPLORER_PLACE_IMAGES) {
    if (!reviewedHighlightsFound.has(`${image.destinationSlug}:${image.place}`)) {
      console.log(`- ${image.destinationSlug} / ${image.place}: highlight record not found; skipped`);
    }
  }
}

main()
  .catch((e: Error) => {
    console.error(`Failed: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
