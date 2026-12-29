// Create the India "Popular Destinations" holidays (Ladakh, Spiti ... Darjeeling) with their listed INR prices.
// Run from backend: node scripts/seed-popular-destinations.mjs   (after: node scripts/seed-menu-holidays.mjs)
// Local development database only. Packages are matched by slug, so re-running is safe.
// Facts only come from popular-destinations-inr.json ({ place, days, inr, tags }); names, summaries and itineraries are our own.
// Earlier generic packages for these destinations are archived (not deleted).
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { P } from './holiday-places.mjs';

const DATA = JSON.parse(readFileSync(new URL('./popular-destinations-inr.json', import.meta.url), 'utf8')).filter((d) => d.days >= 2);
const slugify = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const FLAVOR = {
  Mountain: ['Himalayan Escape', 'Peaks & Valleys', 'Scenic Journey', 'Mountain Discovery', 'High-Altitude Trail'],
  Beach: ['Island Escape', 'Sun & Sand', 'Coastal Retreat', 'Tropical Break', 'Island Hopping'],
  Nature: ['Scenic Journey', 'Green Trails', 'Landscape Trail', 'Outdoor Discovery', 'Nature Escape'],
  Culture: ['Heritage Trail', 'Royal Journey', 'Historic Highlights', 'Forts & Palaces', 'Culture Circuit'],
};
const LEAD = { Honeymoon: 'romantic holiday', Family: 'family holiday', Group: 'group tour', Biking: 'motorbike trip', Trekking: 'trek' };
const FILLER = ['Free day to relax', 'Optional local excursions', 'Markets, cafés and free time'];
const counter = {};
const holidays = [...DATA].sort((a, b) => a.place.localeCompare(b.place) || a.days - b.days || a.inr - b.inr).map((d) => {
  const [label, dest, country, theme, tagline, gateway, , stopStr] = P[d.place];
  const kind = ['Honeymoon', 'Family', 'Group', 'Biking', 'Trekking'].find((k) => d.tags.includes(k));
  const n = (counter[d.place] = (counter[d.place] ?? -1) + 1);
  const options = FLAVOR[theme] ?? FLAVOR.Nature;
  const tier = n >= options.length ? ` · ${['Classic', 'Comfort', 'Signature', 'Premium', 'Select'][(Math.floor(n / options.length) - 1) % 5]}` : '';
  const prefix = kind === 'Honeymoon' ? `${label} Honeymoon` : kind === 'Family' ? `${label} Family` : kind === 'Group' ? `${label} Group Tour` : kind === 'Biking' ? `${label} Bike Trip` : kind === 'Trekking' ? `${label} Trek` : label;
  const title = `${prefix}: ${options[n % options.length]} · ${d.days} Days${tier}`;
  const slug = `${slugify(label)}-${d.days}-days-inr-${d.inr}-${n + 1}`;
  const nights = Math.max(0, d.days - 1), stops = stopStr.split('|'), middle = Math.max(0, d.days - 2);
  const plan = Array.from({ length: middle }, (_, j) => (j < stops.length ? stops[j] : null));
  const itinerary = [
    [`Arrival in ${gateway}`, `Arrive in ${gateway} and transfer to your hotel. Check in and spend the rest of the day at leisure.`, ['Arrival transfer', 'Hotel check-in', 'Evening at leisure']],
    ...plan.map((stop, j) => stop
      ? [stop, `Spend the day at ${stop}, with sightseeing and free time. Timings depend on local conditions and are confirmed in your quotation.`, [stop, 'Local sightseeing', 'Time at leisure']]
      : [`${FILLER[j % FILLER.length]} in ${stops[j % stops.length]}`, `Enjoy a flexible day in ${dest}. Optional activities are charged separately.`, ['Free time', 'Optional activities']]),
    ['Departure', 'Have breakfast and check out. Transfer to the airport or station for your onward journey.', ['Breakfast', 'Hotel checkout', 'Departure transfer']],
  ];
  return { slug, title, dest, country, theme, tagline, days: d.days, nights, inr: d.inr, itinerary, stops: stops.slice(0, middle), extra: d.tags,
    summary: `A ${d.days}-day ${LEAD[kind] ?? 'holiday'} in ${dest}, built around ${tagline}.` };
});
const tagsOf = (h) => [...new Set(['Popular', 'Popular Destination', 'India', h.theme, ...h.extra])];
const describe = (h) => `${h.summary} Starting price: ₹${h.inr.toLocaleString('en-IN')} per person (indicative, to be confirmed). Accommodation, transfers and sightseeing follow the itinerary; exact hotels, room categories and dates are confirmed in your quotation.`;

const prisma = new PrismaClient();
try {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use this script only with a local development database.');
  const destNames = [...new Set(DATA.map((d) => P[d.place][1]))];
  let created = 0, kept = 0;
  const destCache = new Map();
  for (let i = 0; i < holidays.length; i += 40) {
    await prisma.$transaction(async (tx) => {
      for (const h of holidays.slice(i, i + 40)) {
        if (await tx.package.findUnique({ where: { slug: h.slug } })) { kept++; continue; }
        const now = new Date(), ds = slugify(h.dest);
        let destination = destCache.get(ds);
        if (!destination) {
          destination = await tx.destination.upsert({ where: { slug: ds }, update: {}, create: { id: randomUUID(), slug: ds, name: h.dest, country: h.country, summary: `${h.dest}: ${h.tagline}.`, status: 'PUBLISHED', publishedAt: now } });
          destCache.set(ds, destination);
        }
        const id = randomUUID();
        await tx.package.create({ data: {
          id, slug: h.slug, title: h.title, summary: h.summary, description: describe(h), destinationId: destination.id,
          durationDays: h.days, durationNights: h.nights, basePricePaise: h.inr * 100, currency: 'INR', isInternational: false,
          tags: tagsOf(h),
          inclusions: [`${h.nights} nights accommodation on twin-sharing basis`, 'Daily breakfast', 'Arrival and departure transfers as described', 'Sightseeing and transfers described in the itinerary'],
          exclusions: ['Flights or train tickets to the starting city', 'Personal expenses, tips and optional activities', 'Meals other than those specified'],
          highlights: h.stops.map((name) => ({ name })), status: 'PUBLISHED', publishedAt: now,
          days: { create: h.itinerary.map(([title, description, activities], index) => ({ id: randomUUID(), dayNumber: index + 1, title, description, activities: activities.map((t) => ({ title: t })) })) },
        } });
        await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: id, payload: { entityType: 'package', entityId: id, slug: h.slug } } });
        created++;
      }
    }, { timeout: 120000, maxWait: 20000 });
    console.log(`... ${Math.min(i + 40, holidays.length)}/${holidays.length}`);
  }
  // Retire earlier generic packages for these destinations so each listing shows this set only.
  const old = await prisma.package.findMany({ where: { status: 'PUBLISHED', deletedAt: null, slug: { endsWith: '-highlights' }, NOT: { tags: { has: 'Popular Destination' } }, destination: { name: { in: destNames } } }, select: { id: true, slug: true } });
  await prisma.package.updateMany({ where: { id: { in: old.map((o) => o.id) } }, data: { status: 'ARCHIVED' } });
  await prisma.outboxEvent.createMany({ data: old.map((o) => ({ id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: o.id, payload: { entityType: 'package', entityId: o.id, slug: o.slug } })) });
  const rows = await prisma.package.findMany({ where: { slug: { in: holidays.map((h) => h.slug) } }, include: { _count: { select: { days: true } } } });
  for (const p of rows) if (p.status !== 'PUBLISHED' || p._count.days !== p.durationDays) throw new Error(`Incomplete holiday: ${p.title}`);
  console.log(`Planned ${holidays.length} | created ${created} | already existed ${kept} | archived ${old.length} older packages | verified ${rows.length}.`);
} finally {
  await prisma.$disconnect();
}
