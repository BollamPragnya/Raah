// Create the "Popular Short Breaks" international holidays (Dubai, Thailand, Singapore ... Qatar) with their listed USD prices.
// Run from backend: node scripts/seed-short-break-usd.mjs   (after: node scripts/seed-menu-holidays.mjs)
// Local development database only. Packages are matched by slug, so re-running is safe.
// Facts only come from short-break-usd.json ({ country, days, usd }); names, summaries and itineraries are our own.
// Bookings are priced in INR, so the base price is the USD price at USD_INR and the USD price is kept in a "usd:<amount>" tag
// that the holiday listing shows. Earlier INR "Long Break" packages for these places are archived (not deleted).
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { P } from './holiday-places.mjs';

const USD_INR = Number(process.env.USD_INR ?? 85);
const DATA = JSON.parse(readFileSync(new URL('./short-break-usd.json', import.meta.url), 'utf8'));
const slugify = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const FLAVOR = {
  Mountain: ['Alpine Escape', 'Peaks & Valleys', 'Scenic Rail Journey', 'Lakes & Summits', 'Mountain Discovery'],
  Beach: ['Island Escape', 'Lagoon Days', 'Sun & Sand', 'Coastal Retreat', 'Tropical Break'],
  City: ['City Lights', 'Highlights Tour', 'Skyline Break', 'Landmarks Trail', 'Urban Explorer'],
  Nature: ['Scenic Journey', 'Wild & Wonderful', 'Landscape Trail', 'Outdoor Discovery', 'Nature Escape'],
  Culture: ['Heritage Trail', 'Culture Journey', 'Historic Highlights', 'Old & New', 'Landmarks & Legends'],
  Wildlife: ['Safari Trail', 'Wildlife Journey', 'Into the Wild', 'Game-Drive Adventure', 'Savannah Escape'],
};
// Trip type (from the listing: honeymoon, family, group, self-drive, cruise; anything else is a regular tour).
const TYPE = {
  tour: { tag: 'Tour', lead: 'holiday', title: (l, f) => `${l}: ${f}`, flavor: null },
  honeymoon: { tag: 'Honeymoon', lead: 'romantic holiday', title: (l, f) => `${l} Honeymoon: ${f}`, flavor: ['Sunset Escape', 'Cosy Retreat', 'Scenic Romance', 'Moments for Two', 'Love & Landscapes', 'Dreamy Days'] },
  family: { tag: 'Family', lead: 'family holiday', title: (l, f) => `${l} Family ${f}`, flavor: ['Adventure', 'Getaway', 'Journey', 'Fun Trip', 'Discovery'] },
  group: { tag: 'Group', lead: 'group tour', title: (l, f) => `${l} Group Tour: ${f}`, flavor: ['Fixed Departure', 'Shared Journey', 'Escorted Highlights', 'Guided Circuit', 'Travel Together'] },
  'self-drive': { tag: 'Self Drive', lead: 'self-drive holiday', title: (l, f) => `${l} Self-Drive: ${f}`, flavor: ['Open Road', 'Your Own Pace', 'Road Trip', 'Drive & Discover', 'Scenic Route'] },
  cruise: { tag: 'Cruise', lead: 'holiday with a cruise', title: (l, f) => `${l} Cruise Holiday: ${f}`, flavor: ['Sail & Explore', 'Waters & Ports', 'Cruise Highlights', 'Onboard Escape'] },
};
const FILLER = ['Free day to relax', 'Optional local excursions', 'Markets, cafés and free time'];
const KEYS = [...new Set(DATA.map((d) => d.country))];
const counter = {};
const holidays = [...DATA].sort((a, b) => a.country.localeCompare(b.country) || a.days - b.days || a.usd - b.usd).map((d) => {
  const [label, dest, country, theme, tagline, gateway, , stopStr] = P[d.country];
  const t = TYPE[d.type ?? 'tour'];
  const ck = `${d.country}:${d.type ?? 'tour'}`;
  const n = (counter[ck] = (counter[ck] ?? -1) + 1);
  const options = t.flavor ?? FLAVOR[theme] ?? FLAVOR.Nature;
  const tier = n >= options.length ? ` · ${['Classic', 'Comfort', 'Signature', 'Premium'][(Math.floor(n / options.length) - 1) % 4]}` : '';
  const title = `${t.title(label, options[n % options.length])} · ${d.days} Days${tier}`;
  const slug = `${slugify(label)}-${d.days}-days-usd-${d.usd}`;
  const nights = d.days - 1, stops = stopStr.split('|'), middle = Math.max(0, d.days - 2);
  const plan = Array.from({ length: middle }, (_, j) => (j < stops.length ? stops[j] : null));
  const itinerary = [
    [`Arrival in ${gateway}`, `Arrive in ${gateway} and transfer to your hotel. Check in and spend the rest of the day at leisure.`, ['Arrival transfer', 'Hotel check-in', 'Evening at leisure']],
    ...plan.map((stop, j) => stop
      ? [stop, `Spend the day at ${stop}, with sightseeing and free time. Timings depend on local conditions and are confirmed in your quotation.`, [stop, 'Local sightseeing', 'Time at leisure']]
      : [`${FILLER[j % FILLER.length]} in ${stops[j % stops.length]}`, `Enjoy a flexible day in ${dest}. Optional activities are charged separately.`, ['Free time', 'Optional activities']]),
    ['Departure', 'Have breakfast and check out. Transfer to the airport or station for your onward journey.', ['Breakfast', 'Hotel checkout', 'Departure transfer']],
  ];
  return { slug, title, dest, country, theme, tagline, days: d.days, nights, usd: d.usd, paise: Math.round(d.usd * USD_INR) * 100, itinerary, stops: stops.slice(0, middle),
    type: t.tag, summary: `A ${d.days}-day ${t.lead} in ${dest}, built around ${tagline}.` };
});
const tagsOf = (h) => ['Popular', 'Short Break', 'International', h.type, h.theme, 'USD', `usd:${h.usd}`];
const describe = (h) => `${h.summary} Starting price: USD ${h.usd.toLocaleString('en-US')} per person (indicative, to be confirmed). Accommodation, transfers and sightseeing follow the itinerary; exact hotels, room categories and dates are confirmed in your quotation.`;

const prisma = new PrismaClient();
try {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use this script only with a local development database.');
  const destNames = [...new Set(KEYS.map((k) => P[k][1]))];
  let created = 0, kept = 0;
  const destCache = new Map();
  for (let i = 0; i < holidays.length; i += 40) {
    await prisma.$transaction(async (tx) => {
      for (const h of holidays.slice(i, i + 40)) {
        const existing = await tx.package.findUnique({ where: { slug: h.slug } });
        if (existing) {
          // Re-running refreshes the trip type wording; prices and itineraries are left alone.
          if (existing.title !== h.title || !existing.tags.includes(h.type)) {
            await tx.package.update({ where: { id: existing.id }, data: { title: h.title, summary: h.summary, description: describe(h), tags: tagsOf(h) } });
            await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: existing.id, payload: { entityType: 'package', entityId: existing.id, slug: h.slug } } });
          }
          kept++; continue;
        }
        const now = new Date(), ds = slugify(h.dest);
        let destination = destCache.get(ds);
        if (!destination) {
          destination = await tx.destination.upsert({ where: { slug: ds }, update: {}, create: { id: randomUUID(), slug: ds, name: h.dest, country: h.country, summary: `${h.dest}: ${h.tagline}.`, status: 'PUBLISHED', publishedAt: now } });
          destCache.set(ds, destination);
        }
        const id = randomUUID();
        await tx.package.create({ data: {
          id, slug: h.slug, title: h.title, summary: h.summary, description: describe(h), destinationId: destination.id,
          durationDays: h.days, durationNights: h.nights, basePricePaise: h.paise, currency: 'INR', isInternational: true,
          tags: tagsOf(h),
          inclusions: [`${h.nights} nights accommodation on twin-sharing basis`, 'Daily breakfast', 'Arrival and departure transfers as described', 'Sightseeing and transfers described in the itinerary'],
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
  // Retire earlier INR long-break packages for these places so each listing shows the USD set only.
  const old = await prisma.package.updateMany({ where: { status: 'PUBLISHED', deletedAt: null, tags: { has: 'Short Break' }, NOT: { tags: { has: 'USD' } }, destination: { name: { in: destNames } } }, data: { status: 'ARCHIVED' } });
  const rows = await prisma.package.findMany({ where: { slug: { in: holidays.map((h) => h.slug) } }, include: { _count: { select: { days: true } } } });
  for (const p of rows) if (p.status !== 'PUBLISHED' || p._count.days !== p.durationDays) throw new Error(`Incomplete holiday: ${p.title}`);
  console.log(`Planned ${holidays.length} | created ${created} | already existed ${kept} | archived ${old.count} older long-break packages | verified ${rows.length}.`);
} finally {
  await prisma.$disconnect();
}
