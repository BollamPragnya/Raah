/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Runs the whole API WITHOUT Redis, for local frontend work and demos:
 *   npm run demo:api
 *
 * It needs a PostgreSQL server: the one named in backend/.env (it gets its own "<name>_demo" database there), or the
 * throw-away one from `npm run db:local`. Set TEST_DATABASE_URL to choose a database yourself. The database is created
 * and migrated for you.
 *
 * It is the same application the integration tests boot (in-memory stand-ins for Redis
 * and the queue; events delivered in-process; mock payment gateway) plus a small
 * catalogue and two staff logins. Nothing here is used in production.
 */
import './demo-env';
import { Prisma } from '@prisma/client';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../common/crypto/hash';
import { uuid7 } from '../common/ids/uuid7';
import { InventoryService } from '../modules/inventory';
import { QUEUES } from '../common/queue/queues';
import { CrmFacade } from '../modules/crm';
import { MediaResizeProcessor } from '../modules/media';
import { IndexerService } from '../modules/search';
import { createTestApp } from './app-harness';
import { chooseDemoDatabase, ensureDatabase, maskUrl } from './demo-database';
import { DEMO_PHONES, seedBookingAndPayments } from './demo-seed-booking-payments';
import { seedCatalogueMedia } from './demo-seed-catalogue-media';
import { seedExperienceCategories, seedHome } from './demo-seed-home';
import { seedHomeVideos } from './demo-seed-videos';
import { InvoiceService, type DocumentJob } from '../modules/invoicing';

const PORT = Number(process.env.PORT ?? 8000);
// So publishing in the admin portal refreshes the storefront straight away (same secret as apps/customer-web/.env).
process.env.REVALIDATE_SECRET ||= 'dev-revalidate-secret'; // ||=: backend/.env may hold an empty REVALIDATE_SECRET=
process.env.PUBLIC_WEB_URL ||= 'http://localhost:3000';
const ADMIN = { email: 'admin@anytymfly.test', password: 'Admin#12345678', roles: ['ADMIN'] as const };
const CONSULTANT = { email: 'consultant@anytymfly.test', password: 'Consult#12345678', roles: ['CONSULTANT'] as const };
// A second consultant, so reassignment, the consultant-only view and escalation to someone else can be tried.
const CONSULTANT2 = { email: 'consultant2@anytymfly.test', password: 'Consult#12345678', roles: ['CONSULTANT'] as const, name: 'Second Consultant' };

const CATALOGUE = [
  {
    slug: 'goa',
    name: 'Goa',
    region: 'West coast',
    summary: 'Beaches, Portuguese lanes and seafood shacks.',
    packages: [
      { slug: 'goa-beach-escape-4n', title: 'Goa Beach Escape', nights: 4, price: 1_200_000, summary: 'Sun, sand and sunset cruises in North and South Goa.', tags: ['beach', 'couples'] },
      { slug: 'goa-heritage-and-food-3n', title: 'Goa Heritage and Food Trail', nights: 3, price: 950_000, summary: 'Old Goa churches, spice farms and a market-to-table cooking class.', tags: ['culture', 'food'] },
    ],
    experiences: [{ slug: 'goa-dolphin-cruise', title: 'Dolphin Spotting Cruise', hours: 3, price: 150_000, summary: 'Early-morning boat ride off Sinquerim.' }],
    stay: { slug: 'palm-grove-resort-goa', name: 'Palm Grove Resort', rooms: [{ name: 'Garden Room', occ: 2, price: 450_000 }, { name: 'Pool Villa', occ: 4, price: 1_100_000 }] },
  },
  {
    slug: 'kerala',
    name: 'Kerala',
    region: 'South India',
    summary: 'Backwaters, tea hills and Ayurveda.',
    packages: [
      { slug: 'kerala-backwaters-5n', title: 'Kerala Backwaters and Hills', nights: 5, price: 1_650_000, summary: 'Munnar tea estates and a private houseboat in Alleppey.', tags: ['nature', 'family'] },
    ],
    experiences: [{ slug: 'alleppey-houseboat-day', title: 'Alleppey Houseboat Day Cruise', hours: 6, price: 400_000, summary: 'Lunch on the water with a local crew.' }],
    stay: undefined,
  },
  {
    slug: 'rajasthan',
    name: 'Rajasthan',
    region: 'North India',
    summary: 'Forts, palaces and desert camps.',
    packages: [
      { slug: 'royal-rajasthan-6n', title: 'Royal Rajasthan', nights: 6, price: 2_100_000, summary: 'Jaipur, Jodhpur and Udaipur with heritage stays.', tags: ['culture', 'heritage'] },
    ],
    experiences: [],
    stay: undefined,
  },
] as const;

async function main(): Promise<void> {
  // Pick the database, create it if it is missing, and bring it up to date, so `npm run demo:api` works on a bare machine.
  const db = await chooseDemoDatabase();
  process.env.DATABASE_URL = db.url;
  const created = await ensureDatabase(db.url);
  console.log(`Demo database: ${maskUrl(db.url)} (${db.why}${created ? '; created just now' : ''})`);
  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: db.url } });
  // Any local origin may call the API directly (photo uploads go from the browser straight to storage).
  const t = await createTestApp({ cors: { origin: true, credentials: true, exposedHeaders: ['x-correlation-id', 'Idempotent-Replayed'] } });
  const prisma = t.prisma;
  const inventory = t.app.get(InventoryService);
  const longAgo = new Date('2020-01-01');

  // Pricing rules: exactly one set in force.
  if ((await prisma.markupRule.count({ where: { effectiveTo: null } })) === 0) {
    await prisma.markupRule.create({ data: { id: uuid7(), name: 'Default service charge', scope: 'GLOBAL', kind: 'PERCENT', valueBps: 800, effectiveFrom: longAgo } });
  }
  if ((await prisma.taxRule.count({ where: { effectiveTo: null } })) === 0) {
    await prisma.taxRule.createMany({
      data: [
        { id: uuid7(), code: 'GST', name: 'GST packages (demo)', productType: 'PACKAGE', region: 'ALL', rateBps: 500, effectiveFrom: longAgo },
        { id: uuid7(), code: 'GST', name: 'GST default (demo)', productType: null, region: 'ALL', rateBps: 1800, effectiveFrom: longAgo },
      ],
    });
  }

  // Staff.
  for (const s of [ADMIN, CONSULTANT, CONSULTANT2]) {
    if (await prisma.user.findUnique({ where: { email: s.email } })) continue;
    await prisma.user.create({
      data: { id: uuid7(), kind: 'STAFF', email: s.email, name: s === CONSULTANT2 ? CONSULTANT2.name : s.roles[0] === 'ADMIN' ? 'Demo Admin' : 'Demo Consultant', roles: [...s.roles], staff: { create: { passwordHash: await hashPassword(s.password), ipAllowlist: [] } } },
    });
  }

  // Catalogue.
  const now = new Date();
  for (const d of CATALOGUE) {
    let dest = await prisma.destination.findUnique({ where: { slug: d.slug } });
    if (!dest) {
      dest = await prisma.destination.create({ data: { id: uuid7(), slug: d.slug, name: d.name, country: 'India', region: d.region, summary: d.summary, description: { text: `${d.summary} A great place to unwind with someone you like.` }, status: 'PUBLISHED', publishedAt: now } });
    }
    for (const p of d.packages) {
      if (await prisma.package.findUnique({ where: { slug: p.slug } })) continue;
      const pkg = await prisma.package.create({
        data: {
          id: uuid7(), slug: p.slug, title: p.title, summary: p.summary, description: { text: `${p.summary}\n\nTravel with a small group and a local guide. Transfers and breakfast are included.` },
          destinationId: dest.id, durationDays: p.nights + 1, durationNights: p.nights, basePricePaise: p.price, tags: [...p.tags],
          inclusions: ['Daily breakfast', 'Airport transfers', 'Local guide', 'All taxes'], exclusions: ['Flights', 'Lunch and dinner', 'Personal expenses'],
          status: 'PUBLISHED', publishedAt: now, ratingAvg: 4.6, ratingCount: 38,
          days: { create: Array.from({ length: p.nights + 1 }, (_, i) => ({ id: uuid7(), dayNumber: i + 1, title: i === 0 ? 'Arrival' : i === p.nights ? 'Departure' : `Day ${i + 1} exploring`, description: i === 0 ? 'Meet your host and settle in.' : 'A relaxed day with time for your own plans.', activities: i === 0 || i === p.nights ? [] : ['Sightseeing', 'Local lunch'] })) },
        },
      });
      await openDepartures('PACKAGE', pkg.id, 14);
    }
    for (const e of d.experiences) {
      if (await prisma.experience.findUnique({ where: { slug: e.slug } })) continue;
      const exp = await prisma.experience.create({ data: { id: uuid7(), slug: e.slug, title: e.title, summary: e.summary, description: { text: e.summary }, destinationId: dest.id, durationHours: e.hours, basePricePaise: e.price, tags: ['activity'], status: 'PUBLISHED', publishedAt: now, ratingAvg: 4.4, ratingCount: 21 } });
      await openDepartures('EXPERIENCE', exp.id, 20);
    }
  }

  async function openDepartures(itemType: 'PACKAGE' | 'EXPERIENCE', itemId: string, everyDays: number) {
    for (let day = 10; day <= 150; day += everyDays) {
      await inventory.createDeparture({ itemType, itemId, date: new Date(new Date(Date.now() + day * 86_400_000).toISOString().slice(0, 10)), total: 12 });
    }
  }

  // Everything the storefront and portal screens need to be exercised end to end.
  // The customiser needs a package with swappable slots.
  await prisma.package.updateMany({
    where: { slug: 'goa-beach-escape-4n', customisationGraph: { equals: Prisma.DbNull } },
    data: {
      customisationGraph: {
        slots: [
          { id: 'stay1', dayNumber: 1, kind: 'STAY', defaultOptionId: 'std', options: [{ id: 'std', label: 'Standard sea-view room', costPaise: 0 }, { id: 'prem', label: 'Beachfront villa', costPaise: 250_000 }] },
          { id: 'act2', dayNumber: 2, kind: 'ACTIVITY', defaultOptionId: 'cruise', options: [{ id: 'cruise', label: 'Sunset cruise', costPaise: 0 }, { id: 'para', label: 'Parasailing and jet-ski', costPaise: 180_000 }, { id: 'spa', label: 'Ayurvedic spa afternoon', costPaise: 120_000 }] },
          { id: 'tr3', dayNumber: 3, kind: 'TRANSFER', defaultOptionId: 'shared', options: [{ id: 'shared', label: 'Shared transfer', costPaise: 0 }, { id: 'private', label: 'Private cab', costPaise: 60_000 }] },
        ],
      },
    },
  });
  if ((await prisma.bankOffer.count()) === 0) {
    await prisma.bankOffer.create({ data: { id: uuid7(), name: 'HDFC card offer', bankName: 'HDFC Bank', binPrefixes: ['411111', '4000'], kind: 'PERCENT', valueBps: 500, maxDiscountPaise: 300_000, minOrderPaise: 1_000_000, validFrom: longAgo } });
  }
  // Offers tab: a package whose original price is above its price is on offer.
  if ((await prisma.package.count({ where: { originalPricePaise: { not: null } } })) === 0) {
    const pkgs = await prisma.package.findMany({ where: { status: 'PUBLISHED', deletedAt: null }, orderBy: { createdAt: 'asc' }, take: 3 });
    for (const [i, p] of pkgs.entries()) {
      await prisma.package.update({ where: { id: p.id }, data: { originalPricePaise: Math.round(p.basePricePaise / (1 - [0.15, 0.1, 0.2][i]!) / 100) * 100 } });
    }
  }
  if (!(await prisma.page.findUnique({ where: { slug: 'about-us' } }))) {
    await prisma.page.create({
      data: {
        id: uuid7(), slug: 'about-us', title: 'About AnytymFly', status: 'PUBLISHED', publishedAt: now,
        blocks: [
          { type: 'hero', heading: 'Travel planned by people who care', subheading: 'A small team, honest prices, a phone that gets answered.', cta: { label: 'Request a callback', href: '/callback' } },
          // The script, the inline handler and the javascript: link are here on purpose: the storefront must strip them.
          { type: 'richText', html: '<h2>Our story</h2><p>We started AnytymFly because <strong>booking a holiday</strong> felt harder than taking one.</p><p>See our <a href="/destinations">destinations</a>.</p><script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">bad link</a>' },
          { type: 'faq', items: [{ question: 'Are prices final?', answer: 'Yes. The price you see includes all taxes.' }, { question: 'Can I pay in parts?', answer: 'For trips more than 30 days away you can pay a deposit.' }] },
          { type: 'testimonial', quote: 'Best planned trip we have had.', author: 'Meera N.' },
          { type: 'cta', heading: 'Ready to go?', body: 'Browse holidays or ask us.', button: { label: 'See holidays', href: '/search?type=package' } },
        ],
      },
    });
  }
  if (!(await prisma.redirect.findUnique({ where: { fromPath: '/about' } }))) {
    await prisma.redirect.create({ data: { id: uuid7(), fromPath: '/about', toPath: '/about-us', status: 301 } });
  }

  await seedBookingAndPayments(t);
  await seedCatalogueMedia(t);
  await seedHome(t);
  await seedExperienceCategories(t);

  const { indexed } = await t.app.get(IndexerService).reindexAll();

  await t.app.listen(PORT);
  // Drone footage is cut in the background (a few minutes the first time, instant afterwards), so the API is usable at once.
  void seedHomeVideos(t).catch((e: Error) => console.warn(`Home videos not loaded: ${e.message}`));
  // Events (confirmation, invoices ...) are delivered by the outbox relay; poll it so payments confirm like in production.
  // There is no BullMQ worker here, so uploaded photos are resized the same way: take the queued jobs and run them.
  const resizer = t.app.get(MediaResizeProcessor);
  const documents = t.app.get(InvoiceService);
  const resizeQueued = async () => {
    // Take this tick's jobs out first, oldest first: jobs added while these run wait for the next tick, none are skipped.
    const taken = t.jobs.filter((j) => j.queue === QUEUES.MEDIA || j.queue === QUEUES.NOTIFICATIONS || j.queue === QUEUES.PDF);
    for (const job of taken) t.jobs.splice(t.jobs.indexOf(job), 1);
    for (const job of taken) {
      if (job.queue === QUEUES.MEDIA) {
        await resizer.process(job.data.mediaId).catch((e: Error) => console.warn(`resize failed for ${job.data.mediaId}: ${e.message}`));
      } else if (job.queue === QUEUES.PDF) {
        // Invoices, vouchers, confirmations, receipts and the messages that carry them (the PDF worker in production).
        await documents.generate(job.data as DocumentJob).catch((e: Error) => console.warn(`document job ${(job.data as DocumentJob).kind} failed: ${e.message}`));
      } else {
        // No SMS, email or push vendor here: show what would have been sent, so the flows can be followed in this log.
        const d = job.data as { kind: string; channel?: string; to?: string; templateKey?: string; event?: string; userId?: string; data?: Record<string, unknown> };
        const who = d.kind === 'direct' ? `${d.channel} to ${d.to}` : `staff ${d.userId?.slice(0, 8)}`;
        console.log(`[notification] ${d.templateKey ?? d.event} -> ${who} ${JSON.stringify(d.data ?? {}).slice(0, 220)}`);
      }
    }
  };
  // The 15-second SLA job (BullMQ in production): escalate late requests, route queued ones.
  const crm = t.app.get(CrmFacade);
  const slaTimer = setInterval(() => void crm.runSlaTimers().catch((e: Error) => console.warn(`SLA check failed: ${e.message}`)), 15_000);
  slaTimer.unref?.();
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void Promise.all([t.drain().catch(() => undefined), resizeQueued()]).finally(() => (busy = false));
  }, 1500);
  timer.unref?.();

  console.log(`\nDemo API ready on http://localhost:${PORT}/api/v1  (${indexed} search documents, id ${randomUUID().slice(0, 8)})`);
  console.log(`  Admin portal login:      ${ADMIN.email} / ${ADMIN.password}`);
  console.log(`  Consultant login:        ${CONSULTANT.email} / ${CONSULTANT.password}`);
  console.log(`  Second consultant:       ${CONSULTANT2.email} / ${CONSULTANT2.password}`);
  console.log('  Finance login:           finance@anytymfly.test / Finance#12345678');
  console.log('  Partner login:           partner@anytymfly.test / Partner#12345 (partner portal)');
  console.log('  Hotel partner login:     hotel@anytymfly.test / Partner#12345 (photos, rooms, bulk rates)');
  console.log(`  Customers: ${DEMO_PHONES.trip} paid trip to change · ${DEMO_PHONES.wallet} wallet + booking to pay`);
  console.log('  Customers sign in with any mobile number; the OTP is shown on screen in this mode.\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
