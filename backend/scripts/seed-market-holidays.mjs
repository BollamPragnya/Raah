// Create Anytymfly holidays that follow the shape of the real market: same destinations, durations and price points
// as the reference listings, but with our own names, summaries and itineraries (no competitor text is used).
// Run from backend: node scripts/seed-market-holidays.mjs   (after: node scripts/seed-menu-holidays.mjs)
// Local development database only. Existing packages (matched by slug) are preserved, so re-running is safe.
// Packages are normal Package / PackageDay / Destination rows, editable in the admin portal (Content > Packages).
// Prices and itineraries are indicative placeholders; no reviews, departures or photos are invented.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { P } from './holiday-places.mjs';

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const SHAPES = load('./market-shapes.json'); // [{ ref, pages: [{ page, group }], days, nights, price }] facts only
const PPD = load('./holiday-price-per-day.json');
const MENU_TITLES = load('../../apps/customer-web/src/components/navbar/holiday-titles.json');

import { PAGE } from './holiday-pages.mjs';

// Short place names used in titles (the long form in P is a package title for some trending places).
const LABEL = { 'north-east': 'North East India', himachal: 'Himachal', 'ladakh-bike': 'Ladakh Bike Trip', 'spiti-bike': 'Spiti Bike Trip', kaziranga: 'Kaziranga', 'south-india': 'South India', 'golden-triangle': 'Golden Triangle', 'shimla-manali': 'Shimla & Manali', 'sg-cruise': 'Singapore Cruise', 'masai-mara': 'Masai Mara', scandinavia: 'Scandinavia', africa: 'Africa', philippines: 'Philippines', 'seychelles-island': 'Seychelles', 'sg-my-th': 'Singapore, Malaysia & Thailand', 'sg-my': 'Singapore & Malaysia', 'abu-dhabi': 'Abu Dhabi', spiti: 'Spiti Valley', usa: 'USA' };
const label = (key) => LABEL[key] ?? P[key][0];

// Title wording, by trip style and place theme. Several options each so titles stay unique and varied.
const FLAVOR = {
  Mountain: ['Mountain Escape', 'Valley Trails', 'Peaks & Passes', 'High-Altitude Break', 'Scenic Mountain Journey', 'Snow & Summits', 'Himalayan Discovery', 'Hill Country Break'],
  Beach: ['Beach Break', 'Island Escape', 'Coastal Getaway', 'Sun & Sand', 'Seaside Retreat', 'Lagoon Days', 'Tropical Break', 'Island Hopper'],
  City: ['City Lights', 'Urban Explorer', 'Highlights Tour', 'Skyline Break', 'City & Culture', 'Sightseeing Break', 'Metropolitan Escape', 'Landmarks Trail'],
  Nature: ['Nature Trail', 'Green Escape', 'Scenic Journey', 'Wild & Wonderful', 'Landscape Break', 'Outdoor Discovery', 'Slow Travel Break', 'Open-Air Escape'],
  Culture: ['Heritage Trail', 'Culture Journey', 'Old & New', 'Historic Highlights', 'Traditions & Tastes', 'Landmarks & Legends', 'Cultural Circuit', 'Story Trail'],
  Wildlife: ['Safari Trail', 'Wild Escape', 'Wildlife Journey', 'Into the Wild', 'Game-Drive Break', 'Safari Adventure', 'Nature Safari', 'Wild Encounters'],
  Adventure: ['Adventure Trail', 'Open Road Ride', 'High-Pass Adventure', 'Rider’s Route', 'Thrill Seeker’s Trip', 'Off the Beaten Track', 'Road-Trip Adventure', 'Trail Blazer'],
};
const ROMANCE = ['Sunset Escape', 'Cosy Retreat', 'Scenic Romance', 'Private Getaway', 'Dreamy Days', 'Moments for Two', 'Love & Landscapes', 'Slow Romance', 'Candlelit Break', 'Together Time'];
const FAMILY = ['Adventure', 'Break', 'Getaway', 'Journey', 'Fun Trip', 'Holiday', 'Escape', 'Explorer Trip', 'Discovery', 'Vacation'];
const FILLER = ['Free day to relax', 'Optional local excursions', 'Markets, cafés and free time', 'Easy day at leisure'];

const slugify = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const money = (n) => Math.round(n / 500) * 500;
const MOUNTAIN_NOTE = ' Mountain roads and passes depend on weather, so the order of the itinerary may change.';
const PRIORITY = ['tour', 'long', 'short', 'honeymoon', 'family', 'trending'];
const median = (a) => { const s = a.filter(Boolean).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

// Typical duration per reference page, used where a listing did not show one.
const pageDays = {};
for (const s of SHAPES) for (const p of s.pages) if (s.days) (pageDays[p.page] ??= []).push(s.days);

const usedTitles = new Set(Object.values(MENU_TITLES));
const usedSlugs = new Set();
const counter = {};
const holidays = [];
for (const shape of SHAPES) {
  const known = shape.pages.filter((p) => PAGE[p.page]);
  if (!known.length) continue;
  known.sort((a, b) => PRIORITY.indexOf(PAGE[a.page][1]) - PRIORITY.indexOf(PAGE[b.page][1]));
  const [key] = PAGE[known[0].page];
  const styles = new Set(known.map((p) => PAGE[p.page][1]));
  const style = styles.has('honeymoon') ? 'honeymoon' : styles.has('family') ? 'family' : PAGE[known[0].page][1];
  const [, dest, country, theme, tagline, gateway, , stopStr] = P[key];
  const days = Math.max(2, Math.min(16, shape.days ?? (shape.nights ? shape.nights + 1 : median(pageDays[known[0].page]) ?? 6)));
  const nights = shape.nights != null && Math.abs(shape.nights - (days - 1)) <= 1 ? shape.nights : days - 1;
  const price = Math.round(shape.price ?? money((PPD[`${key}:${style}`] ?? 5000) * days));
  const roundedPrice = shape.price ? money(shape.price) : price;

  // Title: place + style wording + duration, rotated through options so every title is different.
  const n = (counter[`${key}:${style}`] = (counter[`${key}:${style}`] ?? 0) + 1) - 1;
  const options = style === 'honeymoon' ? ROMANCE : style === 'family' ? FAMILY : FLAVOR[theme] ?? FLAVOR.Nature;
  let title = '', pick = n;
  for (let tries = 0; tries < options.length * 3; tries++, pick++) {
    const f = options[pick % options.length];
    const base = style === 'honeymoon' ? `${label(key)} Honeymoon: ${f}` : style === 'family' ? `${label(key)} Family ${f}` : `${label(key)}: ${f}`;
    title = `${base} · ${days} Days`;
    if (tries >= options.length) title = `${base} · ${days} Days · ${['Classic', 'Comfort', 'Signature'][(tries - options.length) % 3]}`;
    if (!usedTitles.has(title)) break;
  }
  usedTitles.add(title);
  let slug = `${slugify(title)}`;
  for (let i = 2; usedSlugs.has(slug) || Object.keys(MENU_TITLES).includes(slug); i++) slug = `${slugify(title)}-${i}`;
  usedSlugs.add(slug);

  // Itinerary: arrival, one day per featured stop (free days fill any extra), departure.
  const stops = stopStr.split('|');
  const middle = days - 2;
  const plan = [];
  for (let j = 0; j < middle; j++) plan.push(j < stops.length ? stops[j] : null);
  const itinerary = [
    [`Arrival in ${gateway}`, `Arrive in ${gateway} and transfer to your hotel. Check in and spend the rest of the day at leisure.`, ['Arrival transfer', 'Hotel check-in', 'Evening at leisure']],
    ...plan.map((stop, j) => stop
      ? [stop, `Spend the day at ${stop}, with sightseeing and free time. Timings and entry depend on local conditions and are confirmed in your quotation.${theme === 'Mountain' ? MOUNTAIN_NOTE : ''}`, [stop, 'Local sightseeing', 'Time at leisure']]
      : [`${FILLER[j % FILLER.length]} in ${stops[j % stops.length]}`, `Enjoy a flexible day in ${dest}. Add optional activities or simply relax; extra activities are charged separately.`, ['Free time', 'Optional activities']]),
    ['Departure', 'Have breakfast and check out. Transfer to the airport, station or onward point according to your travel schedule.', ['Breakfast', 'Hotel checkout', 'Departure transfer']],
  ];
  const lead = style === 'honeymoon' ? `A romantic ${days}-day holiday` : style === 'family' ? `A relaxed ${days}-day family holiday` : `A ${days}-day holiday`;
  const summary = `${lead} in ${dest}, built around ${tagline}.`;
  const inclusions = [`${nights} nights accommodation on twin-sharing basis`, 'Daily breakfast', 'Arrival and departure transfers as described', 'Sightseeing and transfers described in the itinerary'];
  if (style === 'honeymoon') inclusions.push('Honeymoon room arrangements on request, subject to hotel availability');
  if (style === 'family') inclusions.push('Family or interconnecting room options on request');
  if (key.endsWith('-bike')) inclusions.push('Motorbike hire and fuel as confirmed in your quotation');
  const exclusions = ['International and domestic flights', 'Visa fees', 'Personal expenses, tips and optional activities', 'Meals other than those specified', 'Peak-season supplements and mandatory destination charges, if applicable'];
  if (key === 'sg-cruise') exclusions.push('Cruise fare, unless confirmed in your quotation');
  const tagSet = new Set([...[...styles].flatMap((s) => ({ tour: ['Popular'], long: ['Popular', 'Long Break'], short: ['Short Break'], honeymoon: ['Honeymoon', 'Romantic'], family: ['Family'], trending: ['Trending'] })[s]), theme, country === 'India' ? 'India' : 'International']);
  holidays.push({ slug, title, roundedPrice, summary, dest, country, price, days, nights, itinerary, inclusions, exclusions, tags: [...tagSet], stops: stops.slice(0, middle), tagline });
}

const describe = (h) => `${h.summary} Starting price: INR ${h.price.toLocaleString('en-IN')} per person on twin-sharing basis (indicative, to be confirmed). Accommodation, transfers and sightseeing follow the itinerary; exact hotels, room categories and dates are confirmed in your quotation. The itinerary may be reordered for weather, opening days or local conditions.`;

const prisma = new PrismaClient();
try {
  // This script is deliberately limited to the local development database.
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use this script only with a local development database.');
  let created = 0, kept = 0, repriced = 0;
  const destCache = new Map();
  for (let i = 0; i < holidays.length; i += 40) {
    await prisma.$transaction(async (tx) => {
      for (const h of holidays.slice(i, i + 40)) {
        const existing = await tx.package.findUnique({ where: { slug: h.slug } });
        if (existing) {
          // Move an earlier rounded price to the exact reference price; an admin-edited price is never touched.
          if (existing.basePricePaise === h.roundedPrice * 100 && h.price !== h.roundedPrice) {
            await tx.package.update({ where: { id: existing.id }, data: { basePricePaise: h.price * 100, description: describe(h) } });
            await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: existing.id, payload: { entityType: 'package', entityId: existing.id, slug: h.slug } } });
            repriced++;
          } else kept++;
          continue;
        }
        const now = new Date();
        const destinationSlug = slugify(h.dest);
        let destination = destCache.get(destinationSlug);
        if (!destination) {
          destination = await tx.destination.upsert({ where: { slug: destinationSlug }, update: {}, create: { id: randomUUID(), slug: destinationSlug, name: h.dest, country: h.country, summary: `${h.dest}: ${h.tagline}.`, status: 'PUBLISHED', publishedAt: now } });
          destCache.set(destinationSlug, destination);
        }
        const id = randomUUID();
        await tx.package.create({ data: {
          id, slug: h.slug, title: h.title, summary: h.summary, description: describe(h),
          destinationId: destination.id, durationDays: h.days, durationNights: h.nights,
          basePricePaise: h.price * 100, currency: 'INR', isInternational: h.country !== 'India', tags: h.tags,
          inclusions: h.inclusions, exclusions: h.exclusions, highlights: h.stops.map((name) => ({ name })),
          status: 'PUBLISHED', publishedAt: now,
          days: { create: h.itinerary.map(([title, description, activities], index) => ({ id: randomUUID(), dayNumber: index + 1, title, description, activities: activities.map((t) => ({ title: t })) })) },
        } });
        await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: id, payload: { entityType: 'package', entityId: id, slug: h.slug } } });
        created++;
      }
    }, { timeout: 120000, maxWait: 20000 });
    console.log(`... ${Math.min(i + 40, holidays.length)}/${holidays.length}`);
  }
  const rows = await prisma.package.findMany({ where: { slug: { in: holidays.map((h) => h.slug) } }, include: { _count: { select: { days: true } } } });
  for (const p of rows) if (p.status !== 'PUBLISHED' || p.deletedAt || p._count.days !== p.durationDays) throw new Error(`Incomplete holiday: ${p.title}`);
  console.log(`Planned ${holidays.length} | created ${created} | repriced ${repriced} | already existed ${kept} | verified ${rows.length} published with complete itineraries.`);
} finally {
  await prisma.$disconnect();
}
