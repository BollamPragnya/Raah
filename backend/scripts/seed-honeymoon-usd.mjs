// Create the "Honeymoon Escapes" international holidays (Bali, Maldives, Europe ... Seychelles) with their listed USD prices.
// Run from backend: node scripts/seed-honeymoon-usd.mjs   (after: node scripts/seed-menu-holidays.mjs)
// Local development database only. Re-running is safe.
// Facts only come from honeymoon-usd.json ({ country, days, usd }); names, summaries and itineraries are our own.
// A listed package that already exists for the same place, duration and USD price (from the long/short-break seeds) is not
// duplicated: it just gains the "Honeymoon" tag. Earlier INR honeymoon packages for these places are archived (not deleted).
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { P } from './holiday-places.mjs';

const USD_INR = Number(process.env.USD_INR ?? 85);
const DATA = JSON.parse(readFileSync(new URL('./honeymoon-usd.json', import.meta.url), 'utf8'));
const slugify = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ROMANCE = ['Sunset Escape', 'Cosy Retreat', 'Scenic Romance', 'Moments for Two', 'Love & Landscapes', 'Dreamy Days', 'Slow Romance', 'Candlelit Break', 'Together Time', 'Private Getaway'];
const FILLER = ['Free day to relax', 'Optional local excursions', 'Markets, cafés and free time'];
const counter = {};
const holidays = [...DATA].sort((a, b) => a.country.localeCompare(b.country) || a.days - b.days || a.usd - b.usd).map((d) => {
  const [label, dest, country, theme, tagline, gateway, , stopStr] = P[d.country];
  const n = (counter[d.country] = (counter[d.country] ?? -1) + 1);
  const tier = n >= ROMANCE.length ? ` · ${['Classic', 'Comfort', 'Signature', 'Premium', 'Luxe', 'Select'][(Math.floor(n / ROMANCE.length) - 1) % 6]}` : '';
  const title = `${label} Honeymoon: ${ROMANCE[n % ROMANCE.length]} · ${d.days} Days${tier}`;
  const slug = `${slugify(label)}-honeymoon-${d.days}-days-usd-${d.usd}`;
  const nights = d.days - 1, stops = stopStr.split('|'), middle = Math.max(0, d.days - 2);
  const plan = Array.from({ length: middle }, (_, j) => (j < stops.length ? stops[j] : null));
  const itinerary = [
    [`Arrival in ${gateway}`, `Arrive in ${gateway} and transfer to your hotel. Check in and spend the rest of the day at leisure.`, ['Arrival transfer', 'Hotel check-in', 'Evening at leisure']],
    ...plan.map((stop, j) => stop
      ? [stop, `Spend the day at ${stop}, with sightseeing and free time. Timings depend on local conditions and are confirmed in your quotation.`, [stop, 'Local sightseeing', 'Time at leisure']]
      : [`${FILLER[j % FILLER.length]} in ${stops[j % stops.length]}`, `Enjoy a flexible day in ${dest}. Optional activities are charged separately.`, ['Free time', 'Optional activities']]),
    ['Departure', 'Have breakfast and check out. Transfer to the airport or station for your onward journey.', ['Breakfast', 'Hotel checkout', 'Departure transfer']],
  ];
  return { key: d.country, slug, title, dest, country, theme, tagline, days: d.days, nights, usd: d.usd, paise: Math.round(d.usd * USD_INR) * 100, itinerary, stops: stops.slice(0, middle),
    summary: `A romantic ${d.days}-day holiday in ${dest}, built around ${tagline}.` };
});
const tagsOf = (h) => ['Popular', 'Honeymoon', 'Romantic', 'International', h.theme, 'USD', `usd:${h.usd}`];
const describe = (h) => `${h.summary} Starting price: USD ${h.usd.toLocaleString('en-US')} per person (indicative, to be confirmed). Accommodation, transfers and sightseeing follow the itinerary; exact hotels, room categories and dates are confirmed in your quotation.`;

const prisma = new PrismaClient();
try {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use this script only with a local development database.');
  const destNames = [...new Set(DATA.map((d) => P[d.country][1]))];
  let created = 0, tagged = 0, kept = 0;
  const destCache = new Map();
  for (let i = 0; i < holidays.length; i += 40) {
    await prisma.$transaction(async (tx) => {
      for (const h of holidays.slice(i, i + 40)) {
        const now = new Date(), ds = slugify(h.dest);
        let destination = destCache.get(ds);
        if (!destination) {
          destination = await tx.destination.upsert({ where: { slug: ds }, update: {}, create: { id: randomUUID(), slug: ds, name: h.dest, country: h.country, summary: `${h.dest}: ${h.tagline}.`, status: 'PUBLISHED', publishedAt: now } });
          destCache.set(ds, destination);
        }
        if (await tx.package.findUnique({ where: { slug: h.slug } })) { kept++; continue; }
        const twin = await tx.package.findFirst({ where: { destinationId: destination.id, status: 'PUBLISHED', deletedAt: null, durationDays: h.days, tags: { hasEvery: ['USD', `usd:${h.usd}`] } } });
        if (twin) {
          if (!twin.tags.includes('Honeymoon')) {
            await tx.package.update({ where: { id: twin.id }, data: { tags: [...twin.tags, 'Honeymoon'] } });
            await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: twin.id, payload: { entityType: 'package', entityId: twin.id, slug: twin.slug } } });
            tagged++;
          } else kept++;
          continue;
        }
        const id = randomUUID();
        await tx.package.create({ data: {
          id, slug: h.slug, title: h.title, summary: h.summary, description: describe(h), destinationId: destination.id,
          durationDays: h.days, durationNights: h.nights, basePricePaise: h.paise, currency: 'INR', isInternational: true,
          tags: tagsOf(h),
          inclusions: [`${h.nights} nights accommodation on twin-sharing basis`, 'Daily breakfast', 'Arrival and departure transfers as described', 'Sightseeing and transfers described in the itinerary', 'Honeymoon room arrangements on request, subject to hotel availability'],
          exclusions: ['International flights', 'Visa fees', 'Personal expenses, tips and optional activities', 'Meals other than those specified'],
          highlights: h.stops.map((name) => ({ name })), status: 'PUBLISHED', publishedAt: now,
          days: { create: h.itinerary.map(([title, description, activities], index) => ({ id: randomUUID(), dayNumber: index + 1, title, description, activities: activities.map((t) => ({ title: t })) })) },
        } });
        await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: id, payload: { entityType: 'package', entityId: id, slug: h.slug } } });
        created++;
      }
    }, { timeout: 120000, maxWait: 20000 });
    console.log(`... ${Math.min(i + 40, holidays.length)}/${holidays.length}`);
  }
  // Retire earlier INR honeymoon packages for these places so each listing shows the USD set only.
  const old = await prisma.package.findMany({ where: { status: 'PUBLISHED', deletedAt: null, tags: { has: 'Honeymoon' }, NOT: { tags: { has: 'USD' } }, destination: { name: { in: destNames } } }, select: { id: true, slug: true } });
  await prisma.package.updateMany({ where: { id: { in: old.map((o) => o.id) } }, data: { status: 'ARCHIVED' } });
  await prisma.outboxEvent.createMany({ data: old.map((o) => ({ id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: o.id, payload: { entityType: 'package', entityId: o.id, slug: o.slug } })) });
  const rows = await prisma.package.findMany({ where: { slug: { in: holidays.map((h) => h.slug) } }, include: { _count: { select: { days: true } } } });
  for (const p of rows) if (p.status !== 'PUBLISHED' || p._count.days !== p.durationDays) throw new Error(`Incomplete holiday: ${p.title}`);
  console.log(`Planned ${holidays.length} | created ${created} | existing packages tagged Honeymoon ${tagged} | already done ${kept} | archived ${old.length} older honeymoon packages | verified ${rows.length}.`);
} finally {
  await prisma.$disconnect();
}
