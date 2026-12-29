// Export every package (with its destination and day-by-day itinerary) to docs/anytymfly-packages.csv and .json.
// Run from backend: node scripts/export-packages.mjs
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
try {
  const rows = await prisma.package.findMany({
    where: { deletedAt: null },
    orderBy: [{ destination: { name: 'asc' } }, { durationDays: 'asc' }, { basePricePaise: 'asc' }],
    include: { destination: { select: { name: true, country: true } }, days: { orderBy: { dayNumber: 'asc' }, select: { dayNumber: true, title: true } } },
  });
  const data = rows.map((p) => ({
    title: p.title, slug: p.slug, status: p.status, destination: p.destination.name, country: p.destination.country,
    region: p.isInternational ? 'International' : 'India', days: p.durationDays, nights: p.durationNights,
    priceInr: p.basePricePaise / 100, tags: p.tags.join('; '), summary: p.summary ?? '',
    itinerary: p.days.map((d) => `Day ${d.dayNumber}: ${d.title}`).join(' | '),
    inclusions: p.inclusions.join('; '), exclusions: p.exclusions.join('; '), url: `http://localhost:3000/packages/${p.slug}`,
  }));
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ['Title', 'Slug', 'Status', 'Destination', 'Country', 'Region', 'Days', 'Nights', 'Price (INR per person)', 'Tags', 'Summary', 'Itinerary', 'Inclusions', 'Exclusions', 'Page'];
  const csv = '\ufeff' + [head.map(q).join(','), ...data.map((r) => [r.title, r.slug, r.status, r.destination, r.country, r.region, r.days, r.nights, r.priceInr, r.tags, r.summary, r.itinerary, r.inclusions, r.exclusions, r.url].map(q).join(','))].join('\r\n');
  const dir = new URL('../../docs/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('anytymfly-packages.csv', dir), csv);
  writeFileSync(new URL('anytymfly-packages.json', dir), JSON.stringify(data, null, 1));
  console.log(`Exported ${data.length} packages (${data.filter((r) => r.region === 'India').length} India, ${data.filter((r) => r.region === 'International').length} International) to docs/anytymfly-packages.csv and .json`);
} finally {
  await prisma.$disconnect();
}
