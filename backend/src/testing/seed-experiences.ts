/**
 * Fills the Experiences categories in YOUR development database without the rest of the home page demo:
 *   npm run db:seed:experiences
 *
 * Adds the Karnataka destination and the Western Ghats treks (placeholder prices to correct in the admin portal) and
 * gives the demo experiences their category tags. Runs against the database in backend/.env (TEST_DATABASE_URL to
 * choose another) and is safe to run again. Restart the API afterwards so search picks the changes up.
 * Never run it against production.
 */
import './demo-env';

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? process.env.DEMO_ENV_DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set in backend/.env');
  if (process.env.NODE_ENV === 'production' || /prod/i.test(url)) throw new Error('Refusing to seed demo experiences into what looks like a production database.');
  process.env.TEST_DATABASE_URL = url;
  const { createTestApp } = await import('./app-harness');
  const { seedExperienceCategories } = await import('./demo-seed-home');

  const t = await createTestApp();
  try {
    await seedExperienceCategories(t);
  } finally {
    await t.close();
  }
}

main().then(
  () => process.exit(0),
  (e: Error) => {
    console.error(`Seeding experiences failed: ${e.message}`);
    process.exit(1);
  },
);
