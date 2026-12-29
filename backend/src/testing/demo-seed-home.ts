/**
 * Demo content for the storefront home page: more destinations with named places to see, trips tagged by mood and length,
 * experiences, small-group departures, and collections (the banner carousel).
 * Runs once (it stops if the photo credits page exists). Ratings and reviews are left empty: a site that has not launched
 * has none, and the home page hides those numbers until real reviews arrive.
 *
 * Photos are linked where they were published (Wikimedia Commons and Unsplash) and credited at /photo-credits.
 */
import { uuid7 } from '../common/ids/uuid7';
import { InventoryService } from '../modules/inventory';
import type { TestApp } from './app-harness';
import { HOME_PHOTOS, type HomePhotoKey } from './demo-home-photos';

const DAY = 86_400_000;

interface Place {
  name: string;
  note: string;
  photo: HomePhotoKey;
}

interface DestinationSeed {
  slug: string;
  name: string;
  country: string;
  region: string;
  summary: string;
  photo: HomePhotoKey;
  places: Place[];
}

export const DESTINATIONS: DestinationSeed[] = [
  { slug: 'goa', name: 'Goa', country: 'India', region: 'West coast', summary: 'Beaches, Portuguese lanes and seafood shacks.', photo: 'anjuna', places: [
    { name: 'Anjuna beach shacks', note: 'Lazy afternoons and sunset music on the north coast.', photo: 'anjuna' },
    { name: "Anjuna's rocky shore", note: 'Tide pools and quiet coves below the cliffs.', photo: 'vagator' },
  ] },
  { slug: 'kerala', name: 'Kerala', country: 'India', region: 'South India', summary: 'Backwaters, tea hills and Ayurveda.', photo: 'munnar', places: [
    { name: 'Eravikulam, Munnar', note: 'Rolling tea country and grassland high in the Western Ghats.', photo: 'munnar' },
    { name: 'Mattupetty Lake', note: 'A still reservoir ringed by tea estates.', photo: 'munnar-lake' },
    { name: 'Alleppey backwaters', note: 'Palm-lined canals best seen from a slow boat.', photo: 'alleppey-canal' },
    { name: 'A night on a houseboat', note: 'Dinner on the water and sunrise over the paddy fields.', photo: 'houseboat' },
  ] },
  { slug: 'rajasthan', name: 'Rajasthan', country: 'India', region: 'North India', summary: 'Forts, palaces and desert camps.', photo: 'lake-palace', places: [
    { name: 'Lake Palace, Udaipur', note: 'The white palace that seems to float on Lake Pichola.', photo: 'lake-palace' },
    { name: 'Sunset on Lake Pichola', note: 'A boat ride as the ghats turn gold.', photo: 'pichola-sunset' },
    { name: 'City Palace, Udaipur', note: 'Courtyards, balconies and lake views.', photo: 'udaipur-city-palace' },
    { name: 'Jantar Mantar, Jaipur', note: 'Giant stone instruments that still tell the time.', photo: 'jantar-mantar' },
    { name: 'Mubarak Mahal, Jaipur', note: 'The guest palace inside the City Palace.', photo: 'jaipur-city-palace' },
  ] },
  { slug: 'ladakh', name: 'Ladakh', country: 'India', region: 'The Himalaya', summary: 'High passes, cold deserts and cliff-top monasteries.', photo: 'leh', places: [
    { name: 'The road to Leh', note: 'Over Baralacha La on one of the highest roads on earth.', photo: 'leh' },
    { name: 'Nubra Valley', note: 'Sand dunes and a wide river valley below the Karakoram.', photo: 'nubra' },
    { name: 'Diskit Monastery', note: 'A 14th-century gompa above the Nubra Valley.', photo: 'diskit' },
    { name: 'Leh to Nubra', note: 'Switchbacks, prayer flags and endless views.', photo: 'leh-valley' },
  ] },
  { slug: 'kashmir', name: 'Kashmir', country: 'India', region: 'The Himalaya', summary: 'Houseboats, meadows and snow at Gulmarg.', photo: 'dal-lake', places: [
    { name: 'Dal Lake, Srinagar', note: 'Shikaras gliding past the Hazratbal shrine.', photo: 'dal-lake' },
    { name: 'Houseboats of Dal Lake', note: 'Carved cedar houseboats to stay the night on.', photo: 'dal-houseboats' },
    { name: 'Gulmarg Gondola', note: 'One of the highest cable cars in the world.', photo: 'gulmarg-gondola' },
    { name: 'Gulmarg in winter', note: 'Snow-buried slopes and pine forest.', photo: 'gulmarg-snow' },
  ] },
  { slug: 'himachal', name: 'Himachal Pradesh', country: 'India', region: 'The Himalaya', summary: 'Pine valleys, river camps and snow at Solang.', photo: 'manali', places: [
    { name: 'Beas Valley', note: 'Orchards and pine forest below snowy peaks.', photo: 'manali' },
    { name: 'Old Manali', note: 'Wooden cottages, cafés and apple trees.', photo: 'old-manali' },
    { name: 'Solang Valley', note: 'Snow play and skiing in winter.', photo: 'solang-snow' },
    { name: 'Paragliding at Solang', note: 'Tandem flights over the valley.', photo: 'solang-paragliding' },
  ] },
  { slug: 'sikkim', name: 'Sikkim', country: 'India', region: 'North East', summary: 'Monasteries, mountain views and momos.', photo: 'ravangla-buddha', places: [
    { name: 'Buddha Park, Ravangla', note: 'A 130-foot Buddha facing the Kanchenjunga range.', photo: 'ravangla-buddha' },
    { name: 'Monastery gates', note: 'Painted gateways to quiet hillside gompas.', photo: 'sikkim-gate' },
    { name: 'Paragliding near Gangtok', note: 'A tandem glide over the valley.', photo: 'gangtok-paragliding' },
  ] },
  { slug: 'meghalaya', name: 'Meghalaya', country: 'India', region: 'North East', summary: 'Waterfalls, living root bridges and clouds.', photo: 'nohkalikai', places: [
    { name: 'Nohkalikai Falls', note: "India's tallest plunge waterfall, near Cherrapunji.", photo: 'nohkalikai' },
    { name: 'The Nohkalikai gorge', note: 'Green cliffs and a turquoise pool after the rains.', photo: 'nohkalikai-close' },
  ] },
  { slug: 'andaman', name: 'Andaman Islands', country: 'India', region: 'Bay of Bengal', summary: 'Clear water, coral and quiet beaches.', photo: 'andaman-sea', places: [
    { name: 'The Andaman Sea', note: 'Shallow turquoise water for snorkelling.', photo: 'andaman-sea' },
    { name: 'Island shores', note: 'Rocky coves and waves on the open side.', photo: 'andaman-shore' },
  ] },
  { slug: 'bali', name: 'Bali', country: 'Indonesia', region: 'South East Asia', summary: 'Temples, rice terraces and surf.', photo: 'unsplash-bali', places: [
    { name: 'Tanah Lot', note: 'The sea temple on a rock, best at sunset.', photo: 'tanah-lot' },
    { name: 'Ubud rice fields', note: 'Green paddies and palm groves around Ubud.', photo: 'ubud-rice' },
  ] },
  { slug: 'dubai', name: 'Dubai', country: 'United Arab Emirates', region: 'Middle East', summary: 'Skyscrapers, souks and the desert.', photo: 'unsplash-dubai', places: [
    { name: 'Desert dune drive', note: 'Red dunes outside the city at sunset.', photo: 'dubai-desert' },
  ] },
  { slug: 'maldives', name: 'Maldives', country: 'Maldives', region: 'Indian Ocean', summary: 'Overwater villas and coral lagoons.', photo: 'unsplash-maldives', places: [
    { name: 'Island resorts', note: 'Thatched villas a few steps from the lagoon.', photo: 'maldives-villa' },
    { name: 'White-sand beaches', note: 'Powder sand and water every shade of blue.', photo: 'maldives-beach' },
  ] },
  { slug: 'thailand', name: 'Thailand', country: 'Thailand', region: 'South East Asia', summary: 'Islands, street food and temples.', photo: 'unsplash-thailand', places: [
    { name: 'Ko Phi Phi', note: 'Longtail boats on a curve of white sand.', photo: 'phi-phi' },
    { name: 'Krabi islands', note: 'Limestone islands and clear shallow bays.', photo: 'krabi' },
  ] },
  { slug: 'singapore', name: 'Singapore', country: 'Singapore', region: 'South East Asia', summary: 'Gardens, hawker food and the waterfront.', photo: 'unsplash-singapore', places: [
    { name: 'Marina Bay Sands', note: 'The skyline icon above the bay.', photo: 'marina-bay-sands' },
    { name: 'Gardens by the Bay', note: 'A cloud forest and flowers under glass.', photo: 'gardens-by-the-bay' },
  ] },
  { slug: 'switzerland', name: 'Switzerland', country: 'Switzerland', region: 'Europe', summary: 'Alpine lakes, trains and peaks.', photo: 'matterhorn', places: [
    { name: 'The Matterhorn, Zermatt', note: 'The most famous peak in the Alps.', photo: 'matterhorn' },
    { name: 'Eiger and Mönch', note: 'The great north faces above Grindelwald.', photo: 'grindelwald' },
  ] },
  { slug: 'vietnam', name: 'Vietnam', country: 'Vietnam', region: 'South East Asia', summary: 'Lantern towns, bays and coffee.', photo: 'hoi-an', places: [
    { name: 'Hoi An old town', note: 'Yellow shophouses and boats on the Thu Bon river.', photo: 'hoi-an' },
    { name: 'Assembly halls of Hoi An', note: 'Carved gates and incense-filled courtyards.', photo: 'hoi-an-temple' },
  ] },
];

interface TripSeed {
  slug: string;
  title: string;
  destination: string;
  nights: number;
  pricePaise: number;
  tags: string[];
  summary: string;
  photo: HomePhotoKey;
  /** Names of the destination's places, in route order. */
  route: string[];
  /** Fixed small-group departures every this many days. */
  groupEveryDays?: number;
}

const TRIPS: TripSeed[] = [
  { slug: 'ladakh-bike-expedition-8n', title: 'Ladakh Bike Expedition', destination: 'ladakh', nights: 8, pricePaise: 2_850_000, tags: ['Adventure', 'Bike', 'Group'], photo: 'leh', route: ['The road to Leh', 'Leh to Nubra', 'Nubra Valley', 'Diskit Monastery'], groupEveryDays: 12, summary: 'Ride Royal Enfields over the high passes to Nubra with a mechanic and backup vehicle.' },
  { slug: 'kashmir-honeymoon-5n', title: 'Kashmir Honeymoon', destination: 'kashmir', nights: 5, pricePaise: 2_490_000, tags: ['Honeymoon', 'Romantic', 'Nature'], photo: 'dal-lake', route: ['Dal Lake, Srinagar', 'Houseboats of Dal Lake', 'Gulmarg Gondola'], summary: 'A houseboat night on Dal Lake, a day in the Gulmarg meadows and time to slow down.' },
  { slug: 'manali-solang-weekend-3n', title: 'Manali and Solang Weekend', destination: 'himachal', nights: 3, pricePaise: 1_150_000, tags: ['Adventure', 'Snow', 'Group'], photo: 'solang-snow', route: ['Old Manali', 'Solang Valley', 'Paragliding at Solang'], groupEveryDays: 7, summary: 'A long weekend of mountain air, snow at Solang and an optional tandem flight.' },
  { slug: 'sikkim-monasteries-5n', title: 'Sikkim Monasteries and Mountains', destination: 'sikkim', nights: 5, pricePaise: 2_280_000, tags: ['Culture', 'Nature'], photo: 'ravangla-buddha', route: ['Paragliding near Gangtok', 'Monastery gates', 'Buddha Park, Ravangla'], summary: 'Gangtok, Ravangla and the monastery trail with views of Kanchenjunga.' },
  { slug: 'meghalaya-waterfalls-4n', title: 'Meghalaya Waterfalls Trek', destination: 'meghalaya', nights: 4, pricePaise: 1_990_000, tags: ['Adventure', 'Trek', 'Group'], photo: 'nohkalikai', route: ['Nohkalikai Falls', 'The Nohkalikai gorge'], groupEveryDays: 14, summary: 'Short treks to the plunge pools and viewpoints around Cherrapunji.' },
  { slug: 'andaman-island-escape-5n', title: 'Andaman Island Escape', destination: 'andaman', nights: 5, pricePaise: 3_450_000, tags: ['Beach', 'Honeymoon'], photo: 'andaman-sea', route: ['The Andaman Sea', 'Island shores'], summary: 'Port Blair and the islands, with time to snorkel the shallow reefs.' },
  { slug: 'bali-temples-and-terraces-6n', title: 'Bali Temples and Terraces', destination: 'bali', nights: 6, pricePaise: 5_299_900, tags: ['Honeymoon', 'Beach', 'Culture'], photo: 'unsplash-bali', route: ['Ubud rice fields', 'Tanah Lot'], summary: 'Ubud, the rice terraces and the sea temples, with beach days in the south.' },
  { slug: 'dubai-city-and-desert-4n', title: 'Dubai City and Desert', destination: 'dubai', nights: 4, pricePaise: 4_990_000, tags: ['City', 'Family', 'Adventure'], photo: 'unsplash-dubai', route: ['Desert dune drive'], summary: 'Downtown, the souks and an evening in the desert with a camp dinner.' },
  { slug: 'maldives-lagoon-retreat-3n', title: 'Maldives Lagoon Retreat', destination: 'maldives', nights: 3, pricePaise: 12_499_900, tags: ['Honeymoon', 'Luxury', 'Beach'], photo: 'unsplash-maldives', route: ['Island resorts', 'White-sand beaches'], summary: 'Three nights on a resort island with speedboat transfers and breakfast.' },
  { slug: 'thailand-phi-phi-and-krabi-6n', title: 'Phi Phi and Krabi Islands', destination: 'thailand', nights: 6, pricePaise: 6_199_900, tags: ['Beach', 'Adventure', 'Group'], photo: 'phi-phi', route: ['Krabi islands', 'Ko Phi Phi'], groupEveryDays: 10, summary: 'Island hopping by longtail and speedboat between Krabi and Phi Phi.' },
  { slug: 'singapore-family-break-4n', title: 'Singapore Family Break', destination: 'singapore', nights: 4, pricePaise: 5_699_900, tags: ['Family', 'City'], photo: 'unsplash-singapore', route: ['Marina Bay Sands', 'Gardens by the Bay'], summary: 'Gardens, the waterfront and a Sentosa day, easy with children.' },
  { slug: 'swiss-alps-by-train-8n', title: 'Swiss Alps by Train', destination: 'switzerland', nights: 8, pricePaise: 14_999_900, tags: ['Mountain', 'Family', 'Group'], photo: 'matterhorn', route: ['Eiger and Mönch', 'The Matterhorn, Zermatt'], groupEveryDays: 21, summary: 'Lucerne, Grindelwald and Zermatt on scenic trains, with a small group.' },
  { slug: 'vietnam-lantern-towns-7n', title: 'Vietnam Lantern Towns', destination: 'vietnam', nights: 7, pricePaise: 6_850_000, tags: ['Culture', 'Food'], photo: 'hoi-an', route: ['Hoi An old town', 'Assembly halls of Hoi An'], summary: 'Hanoi street food and the old town of Hoi An by lantern light.' },
];

// The first tags are Experiences categories (the tabs on /search?type=experience and the chips in the admin editor);
// the first one is shown on the card.
const EXPERIENCES: Array<{ slug: string; title: string; destination: string; hours: number; pricePaise: number; tags: string[]; photo: HomePhotoKey; summary: string }> = [
  { slug: 'dal-lake-shikara-ride', title: 'Shikara Ride on Dal Lake', destination: 'kashmir', hours: 2, pricePaise: 120_000, tags: ['Water sports', 'Cultural', 'Romantic', 'Relaxing'], photo: 'dal-houseboats', summary: 'An hour on the water past houseboats and floating markets.' },
  { slug: 'gulmarg-gondola-ride', title: 'Gulmarg Gondola Ride', destination: 'kashmir', hours: 4, pricePaise: 250_000, tags: ['Adventure', 'Snow'], photo: 'gulmarg-gondola', summary: 'Both phases of the cable car to Apharwat, with a guide.' },
  { slug: 'solang-tandem-paragliding', title: 'Tandem Paragliding at Solang', destination: 'himachal', hours: 2, pricePaise: 350_000, tags: ['Adventure'], photo: 'solang-paragliding', summary: 'A licensed pilot, a short climb and a flight over the valley.' },
  { slug: 'nubra-valley-day-trip', title: 'Nubra Valley Day Trip', destination: 'ladakh', hours: 10, pricePaise: 450_000, tags: ['Adventure', 'Solo travel', 'Nature'], photo: 'nubra', summary: 'Over Khardung La to the dunes and Diskit Monastery.' },
  { slug: 'pichola-sunset-boat-ride', title: 'Sunset Boat Ride on Lake Pichola', destination: 'rajasthan', hours: 1, pricePaise: 90_000, tags: ['Water sports', 'Cultural', 'Romantic', 'Culture'], photo: 'pichola-sunset', summary: 'The palaces and ghats of Udaipur from the water at golden hour.' },
  { slug: 'munnar-tea-estate-walk', title: 'Munnar Tea Estate Walk', destination: 'kerala', hours: 3, pricePaise: 80_000, tags: ['Solo travel', 'Relaxing', 'Nature'], photo: 'munnar-lake', summary: 'A gentle walk through the estates with a tasting at the factory.' },
  { slug: 'tanah-lot-sunset-tour', title: 'Tanah Lot Sunset Tour', destination: 'bali', hours: 5, pricePaise: 300_000, tags: ['Cultural', 'Culture', 'Romantic'], photo: 'tanah-lot', summary: 'The sea temple at sunset, with a stop in the rice fields.' },
  { slug: 'phi-phi-speedboat-day', title: 'Phi Phi Islands Speedboat Day', destination: 'thailand', hours: 8, pricePaise: 420_000, tags: ['Adventure', 'Water sports', 'Beach'], photo: 'krabi', summary: 'Maya Bay viewpoints, snorkelling stops and lunch on Phi Phi Don.' },
  { slug: 'dubai-desert-safari', title: 'Dubai Desert Safari', destination: 'dubai', hours: 6, pricePaise: 350_000, tags: ['Adventure', 'Wildlife', 'Family'], photo: 'dubai-desert', summary: 'Dune driving, a camel ride and a barbecue dinner at a desert camp.' },
  { slug: 'gardens-by-the-bay-evening', title: 'Gardens by the Bay Evening', destination: 'singapore', hours: 3, pricePaise: 280_000, tags: ['Cultural', 'City', 'Family'], photo: 'gardens-by-the-bay', summary: 'The cloud forest dome and the Supertree light show.' },
];

/**
 * Western Ghats treks, listed first under Experiences. Prices and durations are placeholders for the team to correct in
 * the admin portal. They have no cover photo: the storefront shows its own photo of each trek until one is uploaded.
 */
const TREKS: Array<{ slug: string; match: string; title: string; hours: number; pricePaise: number; summary: string }> = [
  { slug: 'kumara-parvatha-trek', match: 'kumara', title: 'Kumara Parvatha Trek', hours: 48, pricePaise: 249_900, summary: "Mountain trails and sweeping Western Ghats views on one of Karnataka's toughest treks." },
  { slug: 'kudremukha-trek', match: 'kudremukh', title: 'Kudremukha Trek', hours: 48, pricePaise: 299_900, summary: 'Rolling shola grassland and misty ridges to the horse-face peak of Kudremukha.' },
  { slug: 'bandaje-falls-trek', match: 'bandaje', title: 'Bandaje Falls Trek', hours: 48, pricePaise: 279_900, summary: 'Forest trails to a tall waterfall in the Western Ghats, with a night under the stars.' },
];

const tagKey = (t: string) => t.toLowerCase().replace(/[^a-z]/g, '');

/**
 * Keeps the Experiences categories filled: adds Karnataka and the Western Ghats treks, and gives the demo experiences
 * their category tags (their other tags are kept). Unlike seedHome this runs every time, so databases seeded before
 * the categories existed catch up. Experiences someone already made for a trek, under any slug, are left alone.
 */
export async function seedExperienceCategories(t: TestApp, log: (m: string) => void = console.log): Promise<void> {
  const prisma = t.prisma;
  const now = new Date();
  const karnataka =
    (await prisma.destination.findUnique({ where: { slug: 'karnataka' } })) ??
    (await prisma.destination.create({
      data: {
        id: uuid7(), slug: 'karnataka', name: 'Karnataka', country: 'India', region: 'South India', summary: 'Western Ghats treks, coffee hills and waterfalls.',
        description: { text: 'Western Ghats treks, coffee hills and waterfalls.' }, status: 'PUBLISHED', publishedAt: now, sortOrder: DESTINATIONS.length,
      },
    }));

  let treks = 0;
  for (const trek of TREKS) {
    const existing = await prisma.experience.findFirst({ where: { deletedAt: null, OR: [{ slug: trek.slug }, { title: { contains: trek.match, mode: 'insensitive' } }] } });
    if (existing) continue;
    await prisma.experience.create({
      data: {
        id: uuid7(), slug: trek.slug, title: trek.title, summary: trek.summary, description: { text: trek.summary }, destinationId: karnataka.id, durationHours: trek.hours,
        basePricePaise: trek.pricePaise, tags: ['Trekking', 'Adventure'], status: 'PUBLISHED', publishedAt: now,
      },
    });
    treks++;
  }

  let retagged = 0;
  for (const e of EXPERIENCES) {
    const row = await prisma.experience.findUnique({ where: { slug: e.slug } });
    if (!row) continue;
    const tags = [...e.tags, ...row.tags.filter((tag) => !e.tags.some((x) => tagKey(x) === tagKey(tag)))];
    if (tags.join('|') === row.tags.join('|')) continue;
    await prisma.experience.update({ where: { id: row.id }, data: { tags } });
    retagged++;
  }
  log(`Experiences: ${treks} treks added, ${retagged} demo experiences given their categories.`);
}

const COLLECTIONS: Array<{ slug: string; name: string; description: string; trips: string[] }> = [
  { slug: 'snow-and-mountains', name: 'Snow and mountains', description: 'High passes, gondolas and Alpine trains.', trips: ['ladakh-bike-expedition-8n', 'manali-solang-weekend-3n', 'kashmir-honeymoon-5n', 'swiss-alps-by-train-8n'] },
  { slug: 'island-escapes', name: 'Island escapes', description: 'Lagoons, longtail boats and slow days by the sea.', trips: ['maldives-lagoon-retreat-3n', 'andaman-island-escape-5n', 'thailand-phi-phi-and-krabi-6n', 'bali-temples-and-terraces-6n'] },
  { slug: 'india-off-the-map', name: 'India off the usual map', description: 'Monasteries, waterfalls and the North East.', trips: ['sikkim-monasteries-5n', 'meghalaya-waterfalls-4n', 'ladakh-bike-expedition-8n'] },
];

export async function seedHome(t: TestApp, log: (m: string) => void = console.log): Promise<void> {
  const prisma = t.prisma;
  if (await prisma.page.findUnique({ where: { slug: 'photo-credits' } })) return;
  const inventory = t.app.get(InventoryService);
  const now = new Date();

  // One media row per photo; the photo stays where it was published.
  const mediaIds = new Map<HomePhotoKey, string>();
  const photo = async (key: HomePhotoKey, alt: string): Promise<string> => {
    const known = mediaIds.get(key);
    if (known) return known;
    const p = HOME_PHOTOS[key];
    const existing = await prisma.media.findUnique({ where: { key: p.url } });
    const id = existing?.id ?? uuid7();
    if (!existing) {
      await prisma.media.create({
        data: {
          id, key: p.url, mime: 'image/jpeg', alt, status: 'READY', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE', ownerType: 'STAFF',
          originalName: p.credit.title, variants: { widths: p.sizes.map(([width, url]) => ({ width, webp: url, avif: url })) },
        },
      });
    }
    mediaIds.set(key, id);
    return id;
  };

  const destinations = new Map<string, { id: string; places: Array<{ name: string; mediaId: string }> }>();
  for (const [i, d] of DESTINATIONS.entries()) {
    const highlights = [];
    for (const pl of d.places) highlights.push({ name: pl.name, description: pl.note, mediaId: await photo(pl.photo, `${pl.name}, ${d.name}`) });
    const hero = await photo(d.photo, `${d.name}: ${d.summary}`);
    const found = await prisma.destination.findUnique({ where: { slug: d.slug } });
    const row = found
      ? await prisma.destination.update({ where: { id: found.id }, data: { heroMediaId: found.heroMediaId ?? hero, highlights: found.highlights ?? highlights, region: found.region ?? d.region, sortOrder: i } })
      : await prisma.destination.create({ data: { id: uuid7(), slug: d.slug, name: d.name, country: d.country, region: d.region, summary: d.summary, description: { text: d.summary }, heroMediaId: hero, highlights, gallery: highlights.map((h) => ({ mediaId: h.mediaId })), status: 'PUBLISHED', publishedAt: now, sortOrder: i } });
    destinations.set(d.slug, { id: row.id, places: highlights });
  }

  // Trips without a cover (from the base demo) get one from their destination.
  for (const p of await prisma.package.findMany({ where: { heroMediaId: null }, include: { destination: true } })) {
    const d = DESTINATIONS.find((x) => x.slug === p.destination.slug);
    if (d) await prisma.package.update({ where: { id: p.id }, data: { heroMediaId: await photo(d.places[d.places.length - 1]!.photo, `${p.title}, ${d.name}`) } });
  }
  for (const e of await prisma.experience.findMany({ where: { heroMediaId: null }, include: { destination: true } })) {
    const d = DESTINATIONS.find((x) => x.slug === e.destination.slug);
    if (d) await prisma.experience.update({ where: { id: e.id }, data: { heroMediaId: await photo(d.places[0]!.photo, `${e.title}, ${d.name}`) } });
  }

  const tripIds = new Map<string, string>();
  for (const trip of TRIPS) {
    const dest = destinations.get(trip.destination)!;
    const found = await prisma.package.findUnique({ where: { slug: trip.slug } });
    if (found) {
      tripIds.set(trip.slug, found.id);
      continue;
    }
    const seed = DESTINATIONS.find((x) => x.slug === trip.destination)!;
    const stops = trip.route.map((name) => dest.places.find((p) => p.name === name)!).filter(Boolean);
    const id = uuid7();
    const hero = await photo(trip.photo, `${trip.title}, ${seed.name}`);
    await prisma.package.create({
      data: {
        id, slug: trip.slug, title: trip.title, summary: trip.summary, description: { text: `${trip.summary}\n\nSmall groups, a local trip leader and stays checked by our team. Exact hotels are confirmed with your booking.` },
        destinationId: dest.id, durationDays: trip.nights + 1, durationNights: trip.nights, basePricePaise: trip.pricePaise, isInternational: seed.country !== 'India', tags: trip.tags,
        inclusions: [`${trip.nights} nights' accommodation`, 'Daily breakfast', 'Transfers and sightseeing as listed', 'A trip leader on group departures'],
        exclusions: ['Flights unless listed', 'Visa fees', 'Personal expenses'],
        heroMediaId: hero, gallery: [{ mediaId: hero }, ...stops.map((s) => ({ mediaId: s.mediaId }))], highlights: stops.map((s) => ({ name: s.name, mediaId: s.mediaId, description: seed.places.find((p) => p.name === s.name)?.note })),
        status: 'PUBLISHED', publishedAt: now,
        days: {
          create: Array.from({ length: trip.nights + 1 }, (_, n) => {
            const stop = stops[Math.min(stops.length - 1, Math.floor((n * stops.length) / (trip.nights + 1)))];
            const title = n === 0 ? `Arrive in ${seed.name}` : n === trip.nights ? 'Departure' : stop ? stop.name : `${seed.name} at your pace`;
            return { id: uuid7(), dayNumber: n + 1, title, description: n === 0 ? 'Meet your team and settle in.' : n === trip.nights ? 'Breakfast, check out and your onward transfer.' : seed.places.find((p) => p.name === stop?.name)?.note ?? 'A day to explore.' };
          }),
        },
      },
    });
    tripIds.set(trip.slug, id);
    if (trip.groupEveryDays) {
      // Stagger first departures so the crew trips do not all leave on the same day.
      for (let day = 6 + ((TRIPS.indexOf(trip) * 5) % 13); day <= 120; day += trip.groupEveryDays) {
        await inventory.createDeparture({ itemType: 'PACKAGE', itemId: id, date: new Date(new Date(now.getTime() + day * DAY).toISOString().slice(0, 10)), total: 16 });
      }
    }
  }

  for (const e of EXPERIENCES) {
    if (await prisma.experience.findUnique({ where: { slug: e.slug } })) continue;
    const dest = destinations.get(e.destination)!;
    const seed = DESTINATIONS.find((x) => x.slug === e.destination)!;
    await prisma.experience.create({
      data: {
        id: uuid7(), slug: e.slug, title: e.title, summary: e.summary, description: { text: e.summary }, destinationId: dest.id, durationHours: e.hours, basePricePaise: e.pricePaise,
        tags: e.tags, heroMediaId: await photo(e.photo, `${e.title}, ${seed.name}`), status: 'PUBLISHED', publishedAt: now,
      },
    });
  }

  for (const c of COLLECTIONS) {
    if (await prisma.collection.findUnique({ where: { slug: c.slug } })) continue;
    const items = c.trips.map((slug, i) => ({ itemType: 'package', itemId: tripIds.get(slug)!, sortOrder: i })).filter((i) => i.itemId);
    await prisma.collection.create({ data: { id: uuid7(), slug: c.slug, name: c.name, description: c.description, status: 'PUBLISHED', publishedAt: now, items } });
  }

  // Credits for every linked photo, as their licences ask.
  const used = [...mediaIds.keys()].map((k) => HOME_PHOTOS[k]);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rows = used.map((p) => `<li><a href="${p.credit.source}">${esc(p.credit.title)}</a> by ${esc(p.credit.author)}, ${p.credit.licenseUrl ? `<a href="${p.credit.licenseUrl}">${esc(p.credit.license)}</a>` : esc(p.credit.license)}</li>`).join('');
  await prisma.page.create({
    data: {
      id: uuid7(), slug: 'photo-credits', title: 'Photo credits', status: 'PUBLISHED', publishedAt: now,
      seo: { title: 'Photo credits', description: 'The photographers whose work appears on AnytymFly.' },
      blocks: [
        { type: 'heading', text: 'Photo credits' },
        { type: 'richText', html: `<p>Some photos on this site are by photographers who share their work under open licences. Thank you to each of them.</p><ul>${rows}</ul>` },
      ],
    },
  });
  log(`Home page demo content: ${DESTINATIONS.length} destinations, ${TRIPS.length} trips, ${EXPERIENCES.length} experiences, ${COLLECTIONS.length} collections, ${used.length} credited photos.`);
}
