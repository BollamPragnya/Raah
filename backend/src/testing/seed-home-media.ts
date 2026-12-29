/**
 * Loads the home page demo into YOUR development database, for teams who run `npm run start:dev` rather than
 * `npm run demo:api`:
 *   npm run db:seed:home
 *
 * Adds the destinations, trips, departures, places to see and their photos, then downloads the drone footage (Pexels
 * License) and cuts it into short loops. Data goes to the database in backend/.env; video files go to the local storage
 * folder the API serves (backend/.local-storage unless LOCAL_STORAGE_DIR says otherwise). Safe to run again: whatever is
 * already there is kept and finished clips are reused. The first run takes about 10 minutes and needs the internet.
 * Never run it against production.
 */
import './demo-env';
import { resolve } from 'node:path';

async function main(): Promise<void> {
  const url = process.env.DEMO_ENV_DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set in backend/.env');
  if (process.env.NODE_ENV === 'production' || /prod/i.test(url)) throw new Error('Refusing to seed demo data into what looks like a production database.');
  // The harness reads these when it is imported, so set them first: the real dev database and the folder start:dev serves.
  process.env.TEST_DATABASE_URL = url;
  process.env.LOCAL_STORAGE_DIR = resolve(process.env.LOCAL_STORAGE_DIR || '.local-storage');
  const { createTestApp } = await import('./app-harness');
  const { seedExperienceCategories, seedHome } = await import('./demo-seed-home');
  const { seedHomeVideos } = await import('./demo-seed-videos');

  console.log(`Seeding the home page into ${url.replace(/\/\/[^@]*@/, '//***@')}, files in ${process.env.LOCAL_STORAGE_DIR}`);
  const t = await createTestApp();
  try {
    await seedHome(t);
    await seedExperienceCategories(t);
    console.log('Home page data ready. Cutting the drone footage (about 10 minutes the first time)...');
    await seedHomeVideos(t);
    await t.drain();
  } finally {
    await t.close();
  }
  console.log('Done. Start the API with npm run start:dev and reload the storefront.');
}

main().then(
  () => process.exit(0),
  (e: Error) => {
    console.error(`Seeding failed: ${e.message}`);
    process.exit(1);
  },
);
