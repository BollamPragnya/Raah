/**
 * Fills the storefront's "One place, many stops" section on a local database:  npm run db:seed:explorer-countries
 *
 *  - The section shows countries (a destination named after its country) that have at least 2 places; this adds the
 *    countries production shows (Japan, Kenya, New Zealand, Norway, South Africa, Turkey, USA) with 4 places each.
 *  - Mauritius and Sri Lanka already exist locally but have no places, so they only get places added (when empty).
 *
 * Places carry no photo, so the storefront shows its illustrated placeholder until covers are uploaded in the admin portal.
 * Nothing is written unless --apply is passed; without it the plan is printed. Existing destinations are never overwritten
 * (only an empty places list is filled), so it is safe to run again. Afterwards restart the API (the home page is cached for a minute).
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

type Place = { name: string; description: string };
type Country = { slug: string; name: string; country: string; region: string; summary: string; places: Place[] };

const COUNTRIES: Country[] = [
  { slug: 'japan', name: 'Japan', country: 'Japan', region: 'East Asia', summary: 'Neon cities, temples and the shadow of Mount Fuji.', places: [
    { name: 'Tokyo', description: 'Neon crossings, tiny bars and quiet shrines.' },
    { name: 'Mount Fuji & Hakone', description: 'Lake views, hot springs and the famous cone.' },
    { name: 'Kyoto', description: 'Wooden lanes, geisha districts and bamboo groves.' },
    { name: 'Osaka', description: 'Street food, castle walls and late-night canals.' },
  ] },
  { slug: 'kenya', name: 'Kenya', country: 'Kenya', region: 'East Africa', summary: 'Savannah safaris and the great migration.', places: [
    { name: 'Maasai Mara', description: 'Big-cat country and the wildebeest crossing.' },
    { name: 'Amboseli', description: 'Elephants under Kilimanjaro.' },
    { name: 'Lake Nakuru', description: 'Flamingos, rhinos and rift-valley light.' },
    { name: 'Diani Beach', description: 'White sand and warm Indian Ocean water.' },
  ] },
  { slug: 'mauritius', name: 'Mauritius', country: 'Mauritius', region: 'Indian Ocean', summary: 'Lagoons, waterfalls and Creole flavours.', places: [
    { name: 'Le Morne', description: 'A basalt peak above a kite-surfing lagoon.' },
    { name: 'Chamarel', description: 'Seven-coloured earth and a tall waterfall.' },
    { name: 'Île aux Cerfs', description: 'A sandbar island of clear shallow water.' },
    { name: 'Port Louis', description: 'Markets, harbour and street snacks.' },
  ] },
  { slug: 'new-zealand', name: 'New Zealand', country: 'New Zealand', region: 'Oceania', summary: 'Fiords, glaciers and adventure capitals.', places: [
    { name: 'Queenstown', description: 'Bungy, jet boats and lakeside evenings.' },
    { name: 'Milford Sound', description: 'Waterfalls dropping into a deep fiord.' },
    { name: 'Rotorua', description: 'Geysers, hot pools and Maori culture.' },
    { name: 'Franz Josef Glacier', description: 'A glacier that runs down to rainforest.' },
  ] },
  { slug: 'norway', name: 'Norway', country: 'Norway', region: 'Scandinavia', summary: 'Fjords, northern lights and midnight sun.', places: [
    { name: 'Geirangerfjord', description: 'Steep green walls and waterfalls on a narrow fjord.' },
    { name: 'Tromsø', description: 'The northern lights capital.' },
    { name: 'Bergen', description: 'Coloured wharf houses and fjord ferries.' },
    { name: 'Lofoten Islands', description: 'Fishing villages under jagged peaks.' },
  ] },
  { slug: 'south-africa', name: 'South Africa', country: 'South Africa', region: 'Southern Africa', summary: 'Safari, wine country and the Cape.', places: [
    { name: 'Cape Town', description: 'Table Mountain, penguins and a lively waterfront.' },
    { name: 'Kruger National Park', description: 'The Big Five on open bushveld.' },
    { name: 'Garden Route', description: 'Forests, lagoons and cliff-top drives.' },
    { name: 'Stellenbosch', description: 'Vineyards below the mountains.' },
  ] },
  { slug: 'sri-lanka', name: 'Sri Lanka', country: 'Sri Lanka', region: 'South Asia', summary: 'Tea hills, temples and golden beaches.', places: [
    { name: 'Kandy', description: 'The Temple of the Tooth and a hill-top lake.' },
    { name: 'Ella', description: 'Tea country, rail bridges and misty hikes.' },
    { name: 'Sigiriya', description: 'An ancient rock fortress above the plains.' },
    { name: 'Galle Fort', description: 'Dutch ramparts beside the sea.' },
  ] },
  { slug: 'turkey', name: 'Turkey', country: 'Turkey', region: 'West Asia', summary: 'Where Europe meets Asia.', places: [
    { name: 'Istanbul', description: 'Mosques, bazaars and Bosphorus ferries.' },
    { name: 'Cappadocia', description: 'Fairy chimneys and sunrise balloons.' },
    { name: 'Pamukkale', description: 'White travertine terraces and warm pools.' },
    { name: 'Antalya', description: 'Old harbour town on a turquoise coast.' },
  ] },
  { slug: 'usa', name: 'USA', country: 'United States', region: 'North America', summary: 'Big cities, parks and open roads.', places: [
    { name: 'New York City', description: 'Skyline, Central Park and Broadway.' },
    { name: 'Grand Canyon', description: 'A mile-deep canyon of red rock.' },
    { name: 'San Francisco', description: 'Golden Gate views and steep streets.' },
    { name: 'Yellowstone', description: 'Geysers, bison and hot springs.' },
  ] },
];

async function main(): Promise<void> {
  console.log(apply ? 'APPLYING changes.' : 'Dry run: nothing will be written. Pass --apply to write.');
  const now = new Date();
  let order = await prisma.destination.count();

  for (const c of COUNTRIES) {
    const highlights = c.places.map((p) => ({ name: p.name, description: p.description }));
    const existing = await prisma.destination.findFirst({ where: { deletedAt: null, OR: [{ slug: c.slug }, { name: { equals: c.name, mode: 'insensitive' }, country: { equals: c.country, mode: 'insensitive' } }] } });
    if (!existing) {
      console.log(`+ destination ${c.name} with ${highlights.length} places`);
      if (apply) {
        await prisma.destination.create({
          data: { id: uuid7(), slug: c.slug, name: c.name, country: c.country, region: c.region, summary: c.summary, description: { text: c.summary }, highlights, status: 'PUBLISHED', publishedAt: now, sortOrder: order++ },
        });
      }
      continue;
    }
    const has = Array.isArray(existing.highlights) && existing.highlights.length > 0;
    if (has) {
      // Places that exist without a description (an older load) get the text added; photos and edited text are kept.
      const current = existing.highlights as Array<{ name: string; description?: string; mediaId?: string }>;
      const filled = current.map((h) => ({ ...h, description: h.description || c.places.find((p) => p.name === h.name)?.description }));
      if (filled.some((h, i) => h.description !== current[i].description)) {
        console.log(`~ ${c.name}: add missing place descriptions`);
        if (apply) await prisma.destination.update({ where: { id: existing.id }, data: { highlights: filled } });
      } else {
        console.log(`= ${c.name} already has places; left as is`);
      }
      continue;
    }
    console.log(`~ ${c.name} exists without places: add ${highlights.length}`);
    if (apply) await prisma.destination.update({ where: { id: existing.id }, data: { highlights } });
  }
}

main()
  .catch((e: Error) => {
    console.error(`Failed: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
