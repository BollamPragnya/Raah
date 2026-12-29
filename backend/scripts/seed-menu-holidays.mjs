// Seed every India and International holiday listed in the reference menus (India Packages / International Packages).
// Run from backend: node scripts/seed-menu-holidays.mjs
// Local development database only. Existing packages (matched by slug) are preserved, so re-running is safe.
// Packages are stored as normal Package / PackageDay / Destination rows, so each one can be edited in the admin portal
// (Content > Packages). Prices and itineraries are indicative placeholders for the team to review; no reviews,
// departures or photos are invented (hero images can be uploaded per package in the admin portal).
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

import { P } from './holiday-places.mjs';
import { PAGE } from './holiday-pages.mjs';

// How each menu group becomes a package. Slugs come from the plain names; display titles come from holiday-titles.json.
const STYLE = {
  tour: { suffix: 'Highlights', slug: 'highlights', mult: 1, tags: ['Popular'] },
  long: { suffix: 'Highlights', slug: 'highlights', mult: 1, tags: ['Popular', 'Long Break'] },
  short: { suffix: 'Short Break', slug: 'short-break', mult: 1, tags: ['Short Break'], maxStops: 3 },
  honeymoon: { suffix: 'Honeymoon Getaway', slug: 'honeymoon-getaway', mult: 1.2, tags: ['Honeymoon', 'Romantic'] },
  family: { suffix: 'Family Holiday', slug: 'family-holiday', mult: 1.05, tags: ['Family'] },
  trending: { suffix: '', slug: '', mult: 1, tags: ['Trending'] },
};
const MENU = [
  ['tour', ['ladakh', 'spiti', 'kashmir', 'kerala', 'andaman', 'north-east', 'sikkim', 'meghalaya', 'rajasthan', 'himachal', 'manali', 'uttarakhand', 'darjeeling']],
  ['honeymoon', ['kerala', 'kashmir', 'andaman', 'sikkim', 'meghalaya', 'rajasthan', 'ladakh', 'munnar', 'manali', 'shimla', 'darjeeling', 'nainital', 'ooty']],
  ['family', ['kerala', 'kashmir', 'andaman', 'rajasthan', 'sikkim', 'meghalaya', 'ladakh', 'himachal', 'manali', 'shimla', 'uttarakhand', 'darjeeling', 'ooty']],
  ['trending', ['ladakh-bike', 'spiti-bike', 'kaziranga', 'south-india', 'golden-triangle', 'shimla-manali']],
  ['long', ['europe', 'switzerland', 'italy', 'france', 'turkey', 'iceland', 'usa', 'norway', 'finland', 'kenya', 'south-africa', 'japan', 'mauritius', 'new-zealand', 'egypt', 'australia']],
  ['short', ['dubai', 'thailand', 'singapore', 'bali', 'vietnam', 'malaysia', 'maldives', 'bhutan', 'sri-lanka', 'qatar']],
  ['honeymoon', ['bali', 'maldives', 'europe', 'switzerland', 'paris', 'turkey', 'dubai', 'thailand', 'singapore', 'vietnam', 'malaysia', 'japan', 'greece', 'mauritius', 'seychelles']],
  ['trending', ['sg-cruise', 'masai-mara', 'scandinavia', 'africa', 'philippines', 'seychelles-island', 'sg-my-th', 'sg-my', 'abu-dhabi']],
];

// Display titles live in one file shared with the customer-web Holidays menu, keyed by slug.
const TITLES = JSON.parse(readFileSync(new URL('../../apps/customer-web/src/components/navbar/holiday-titles.json', import.meta.url), 'utf8'));
// Typical INR price per person per day, per place and trip style (key = '<place>:<style>'), taken from the median of real
// listings on a competitor travel site in Oct 2026. The day count of each package multiplies it. Falls back to the rough rate in P.
const PPD = JSON.parse(readFileSync(new URL('./holiday-price-per-day.json', import.meta.url), 'utf8'));
// Real reference listings (days + starting price only). A package takes the price of the listing of the same place and
// trip style whose length is closest to its own, so prices follow what the market actually charges for that duration.
const SHAPES = JSON.parse(readFileSync(new URL('./market-shapes.json', import.meta.url), 'utf8'));
const BY_PLACE = {};
for (const sh of SHAPES) for (const pg of sh.pages) { const t = PAGE[pg.page]; if (t && sh.price) (BY_PLACE[t.join(':')] ??= []).push(sh); }
const marketPrice = (key, style, days) => {
  const list = (BY_PLACE[`${key}:${style}`] ?? []).filter((l) => l.days);
  if (!list.length) return null;
  const gap = Math.min(...list.map((l) => Math.abs(l.days - days)));
  const near = list.filter((l) => Math.abs(l.days - days) === gap).map((l) => l.price).sort((a, b) => a - b);
  return near[Math.floor((near.length - 1) / 2)];
};
// The menu package for a page mirrors the cheapest real listing on that page, so its headline price and length match the
// page's own "from" price.
const cheapest = (key, style) => (BY_PLACE[`${key}:${style}`] ?? []).slice().sort((a, b) => a.price - b.price || a.days - b.days)[0] ?? null;
const FILLER = ['Free day to relax', 'Optional local excursions', 'Markets, cafés and free time', 'Easy day at leisure'];
const slugify = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const money = (n) => Math.round(n / 500) * 500;
const MOUNTAIN_NOTE = ' Mountain roads and passes depend on weather, so the order of the itinerary may change.';

function build(style, key) {
  const [name, dest, country, theme, tagline, gateway, perDay, stopStr] = P[key];
  const s = STYLE[style];
  const allStops = stopStr.split('|');
  const oldStops = allStops.slice(0, s.maxStops ?? Infinity);
  const oldDays = oldStops.length + 2;
  const real = cheapest(key, style);
  const days = real?.days ? Math.max(2, Math.min(16, real.days)) : oldDays;
  const stops = real?.days ? allStops.slice(0, days - 2) : oldStops;
  const legacyTitle = s.suffix ? `${name} ${s.suffix}` : name;
  const slug = s.slug ? `${slugify(name)}-${s.slug}` : slugify(name);
  const title = TITLES[slug] ?? legacyTitle;
  const perDayPrice = money((PPD[`${key}:${style}`] ?? perDay * s.mult) * oldDays);
  const price = real ? real.price : (marketPrice(key, style, days) ?? perDayPrice);
  const legacyPrice = money(perDay * s.mult * oldDays);
  const oldNearest = marketPrice(key, style, oldDays);
  const withDays = (BY_PLACE[`${key}:${style}`] ?? []).filter((l) => l.days).sort((a, b) => a.price - b.price || a.days - b.days)[0];
  const oldPrices = [legacyPrice, perDayPrice, ...(oldNearest ? [oldNearest] : []), ...(withDays ? [withDays.price] : [])];
  const itinerary = [
    [`Arrival in ${gateway}`, `Arrive in ${gateway} and transfer to your hotel. Check in and spend the rest of the day at leisure.`, ['Arrival transfer', 'Hotel check-in', 'Evening at leisure']],
    ...Array.from({ length: days - 2 }, (_, j) => stops[j] ?? null).map((label, j) => label === null ? [`${FILLER[j % FILLER.length]} in ${allStops[j % allStops.length]}`, `Enjoy a flexible day in ${dest}. Add optional activities or simply relax; extra activities are charged separately.`, ['Free time', 'Optional activities']] : [label, `Spend the day at ${label}, with sightseeing and free time. Timings and entry depend on local conditions and are confirmed in your quotation.${theme === 'Mountain' ? MOUNTAIN_NOTE : ''}`, [label, 'Local sightseeing', 'Time at leisure']]),
    ['Departure', 'Have breakfast and check out. Transfer to the airport, station or onward point according to your travel schedule.', ['Breakfast', 'Hotel checkout', 'Departure transfer']],
  ];
  const lead = style === 'honeymoon' ? `A romantic ${days}-day holiday` : style === 'family' ? `A relaxed ${days}-day family holiday` : `A ${days}-day holiday`;
  const summary = `${lead} in ${dest}, built around ${tagline}.`;
  const inclusions = [`${days - 1} nights accommodation on twin-sharing basis`, 'Daily breakfast', 'Arrival and departure transfers as described', 'Sightseeing and transfers described in the itinerary'];
  if (style === 'honeymoon') inclusions.push('Honeymoon room arrangements on request, subject to hotel availability');
  if (style === 'family') inclusions.push('Family or interconnecting room options on request');
  if (key.endsWith('-bike')) inclusions.push('Motorbike hire and fuel as confirmed in your quotation');
  const exclusions = ['International and domestic flights', 'Visa fees', 'Personal expenses, tips and optional activities', 'Meals other than those specified', 'Peak-season supplements and mandatory destination charges, if applicable'];
  if (key === 'sg-cruise') exclusions.push('Cruise fare, unless confirmed in your quotation');
  return {
    slug, title, oldPrices, summary, destination: dest, country, price, days, itinerary, inclusions, exclusions,
    tags: [...s.tags, theme, ...(country === 'India' ? ['India'] : ['International'])],
    stops, tagline,
  };
}

// Build, then drop exact duplicate slugs (a place can appear in more than one menu group with the same style).
const holidays = [];
const seen = new Set();
for (const [style, keys] of MENU) for (const key of keys) {
  const h = build(style, key);
  if (seen.has(h.slug)) { console.log(`Skipping duplicate menu entry: ${h.title}`); continue; }
  seen.add(h.slug);
  holidays.push(h);
}

const describe = (h, price) => `${h.summary} Starting price: INR ${price.toLocaleString('en-IN')} per person on twin-sharing basis (indicative, to be confirmed). Accommodation, transfers and sightseeing follow the itinerary; exact hotels, room categories and dates are confirmed in your quotation. The itinerary may be reordered for weather, opening days or local conditions.`;

const prisma = new PrismaClient();
try {
  // This script is deliberately limited to the local development database.
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use this script only with a local development database.');
  let created = 0;
  let repriced = 0;
  await prisma.$transaction(async (tx) => {
    for (const h of holidays) {
      const existing = await tx.package.findUnique({ where: { slug: h.slug } });
      if (existing) {
        // Rebuild the package only while it still carries a price this script generated, so admin edits are never overwritten.
        if (h.oldPrices.some((p) => p * 100 === existing.basePricePaise) && (existing.basePricePaise !== h.price * 100 || existing.durationDays !== h.days)) {
          await tx.packageDay.deleteMany({ where: { packageId: existing.id } });
          await tx.package.update({ where: { id: existing.id }, data: {
            summary: h.summary, description: describe(h, h.price), durationDays: h.days, durationNights: h.days - 1, basePricePaise: h.price * 100,
            inclusions: h.inclusions, highlights: h.stops.map((name) => ({ name })),
            days: { create: h.itinerary.map(([title, description, activities], index) => ({ id: randomUUID(), dayNumber: index + 1, title, description, activities: activities.map((t) => ({ title: t })) })) },
          } });
          await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: 'package', aggregateId: existing.id, payload: { entityType: 'package', entityId: existing.id, slug: h.slug } } });
          repriced++;
          console.log(`Updated: ${h.title} | ${existing.durationDays}D INR ${existing.basePricePaise / 100} -> ${h.days}D INR ${h.price}`);
        } else console.log(`Preserved existing package: ${h.title}`);
        continue;
      }
      const now = new Date();
      const destinationSlug = slugify(h.destination);
      const destination = await tx.destination.upsert({
        where: { slug: destinationSlug }, update: {},
        create: { id: randomUUID(), slug: destinationSlug, name: h.destination, country: h.country, summary: `${h.destination}: ${h.tagline}.`, status: 'PUBLISHED', publishedAt: now },
      });
      const id = randomUUID();
      await tx.package.create({ data: {
        id, slug: h.slug, title: h.title, summary: h.summary,
        description: describe(h, h.price),
        destinationId: destination.id, durationDays: h.days, durationNights: h.days - 1,
        basePricePaise: h.price * 100, currency: 'INR', isInternational: h.country !== 'India', tags: h.tags,
        inclusions: h.inclusions, exclusions: h.exclusions,
        highlights: h.stops.map((name) => ({ name })),
        status: 'PUBLISHED', publishedAt: now,
        days: { create: h.itinerary.map(([title, description, activities], index) => ({ id: randomUUID(), dayNumber: index + 1, title, description, activities: activities.map((t) => ({ title: t })) })) },
      } });
      for (const [entityType, entityId, slug] of [['destination', destination.id, destination.slug], ['package', id, h.slug]]) {
        await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: entityType, aggregateId: entityId, payload: { entityType, entityId, slug } } });
      }
      created++;
      console.log(`Created: ${h.title} | ${h.days}D/${h.days - 1}N | INR ${h.price}`);
    }
  }, { timeout: 120000, maxWait: 20000 });
  const packages = await prisma.package.findMany({ where: { slug: { in: holidays.map((h) => h.slug) } }, include: { _count: { select: { days: true } } } });
  for (const p of packages) {
    if (p.status !== 'PUBLISHED' || p.deletedAt || p._count.days !== p.durationDays) throw new Error(`Incomplete holiday: ${p.title}`);
  }
  console.log(`Created ${created} new, repriced ${repriced}, verified ${packages.length}/${holidays.length} published holidays with complete daily itineraries.`);
} finally {
  await prisma.$disconnect();
}
