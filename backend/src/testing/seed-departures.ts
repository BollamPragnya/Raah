/**
 * Gives every published package and experience that has no upcoming dates a set of departures, so consultants can
 * quote them and customers can book them:
 *   npm run db:seed:departures
 *
 * One departure on the 10th and the 24th of each of the next six months, 20 seats each. Runs against the database in
 * backend/.env (TEST_DATABASE_URL to choose another). Items that already have an upcoming date are left alone, so it
 * is safe to run again. Never run it against production: real departures come from suppliers and the admin portal.
 */
import './demo-env';

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? process.env.DEMO_ENV_DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set in backend/.env');
  if (process.env.NODE_ENV === 'production' || /prod/i.test(url)) throw new Error('Refusing to create demo departures in what looks like a production database.');
  process.env.TEST_DATABASE_URL = url;
  const { createTestApp } = await import('./app-harness');
  const { InventoryService } = await import('../modules/inventory');

  const t = await createTestApp();
  try {
    const inventory = t.app.get(InventoryService);
    const today = new Date(new Date().toISOString().slice(0, 10));
    const upcoming = await t.prisma.departure.findMany({ where: { date: { gte: today }, status: 'OPEN' }, select: { itemType: true, itemId: true }, distinct: ['itemType', 'itemId'] });
    const has = new Set(upcoming.map((d) => `${d.itemType}:${d.itemId}`));
    const [packages, experiences] = await Promise.all([
      t.prisma.package.findMany({ where: { status: 'PUBLISHED', deletedAt: null }, select: { id: true } }),
      t.prisma.experience.findMany({ where: { status: 'PUBLISHED', deletedAt: null }, select: { id: true } }),
    ]);
    const items = [...packages.map((p) => ({ itemType: 'PACKAGE', itemId: p.id })), ...experiences.map((e) => ({ itemType: 'EXPERIENCE', itemId: e.id }))].filter((i) => !has.has(`${i.itemType}:${i.itemId}`));
    const dates: Date[] = [];
    for (let m = 0; m < 7; m++) {
      for (const day of [10, 24]) {
        const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + m, day));
        if (d > today && dates.length < 12) dates.push(d);
      }
    }
    console.log(`Adding ${dates.length} departures each to ${items.length} items without upcoming dates...`);
    let made = 0;
    const queue = [...items];
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let it = queue.shift(); it; it = queue.shift()) {
          for (const date of dates) {
            await inventory.createDeparture({ ...it, date, total: 20 }).then(() => made++, () => undefined); // an existing date is skipped
          }
          if (made % 1200 === 0) console.log(`  ${made} departures so far`);
        }
      }),
    );
    console.log(`Done: ${made} departures created.`);
  } finally {
    await t.close();
  }
}

main().then(
  () => process.exit(0),
  (e: Error) => {
    console.error(`Seeding departures failed: ${e.message}`);
    process.exit(1);
  },
);
