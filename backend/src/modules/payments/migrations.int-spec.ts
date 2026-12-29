import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { TEST_DATABASE_URL } from '../../testing/integration-env';

/**
 * The money schema changes (multi-currency, wallet at checkout, currency settings, tax rates, statement reviews) must
 * apply cleanly to a brand new database AND to one that already holds customers, orders and refunds, and in both cases
 * end up exactly where schema.prisma says.
 */
const MIGRATIONS = join(__dirname, '..', '..', '..', 'prisma', 'migrations');
const SCHEMA = join(__dirname, '..', '..', '..', 'prisma', 'schema.prisma');
const BACKEND = join(__dirname, '..', '..', '..');

const names = readdirSync(MIGRATIONS).filter((n) => /^\d{14}_/.test(n)).sort();
const sqlOf = (name: string): string => readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8');
const MULTI_CURRENCY = names.find((n) => n.endsWith('_multi_currency'))!;

const url = new URL(TEST_DATABASE_URL);
const adminUrl = (db: string): string => {
  const u = new URL(TEST_DATABASE_URL);
  u.pathname = `/${db}`;
  u.search = '';
  return u.toString();
};

async function withDatabase<T>(fn: (db: Client, dbUrl: string) => Promise<T>): Promise<T> {
  const name = `migtest_${randomUUID().slice(0, 8)}`;
  const admin = new Client({ connectionString: adminUrl('postgres') });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const db = new Client({ connectionString: adminUrl(name) });
  await db.connect();
  try {
    return await fn(db, adminUrl(name));
  } finally {
    await db.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  }
}

/** Empty output means the database matches schema.prisma exactly. */
function drift(dbUrl: string): string {
  try {
    execFileSync('npx', ['prisma', 'migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', SCHEMA, '--exit-code'], { cwd: BACKEND, stdio: 'pipe', shell: true, encoding: 'utf8' });
    return '';
  } catch (err) {
    return String((err as { stdout?: string }).stdout ?? err);
  }
}

describe(`money migrations (${url.hostname}:${url.port})`, () => {
  it('apply in order to an empty database and leave no drift', async () => {
    await withDatabase(async (db, dbUrl) => {
      for (const n of names) await db.query(sqlOf(n));
      const tables = (await db.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public'`)).rows.map((r) => r.table_name);
      for (const t of ['fx_rates', 'currency_settings', 'tax_rates', 'partner_statement_reviews']) expect(tables).toContain(t);
      expect(drift(dbUrl)).toBe('');
    });
  }, 240_000);

  it('apply on top of an existing database without touching its data, and leave no drift', async () => {
    await withDatabase(async (db, dbUrl) => {
      const before = names.filter((n) => n < MULTI_CURRENCY);
      const after = names.filter((n) => n >= MULTI_CURRENCY);
      expect(before.length).toBeGreaterThan(3);
      expect(after.length).toBeGreaterThanOrEqual(4);
      for (const n of before) await db.query(sqlOf(n));

      // customers, a captured order, a processed refund and a settlement already exist on the old schema
      const user = randomUUID();
      const booking = randomUUID();
      const order = randomUUID();
      const refund = randomUUID();
      await db.query(`INSERT INTO users (id, phone, "updatedAt") VALUES ($1, '9000000011', now())`, [user]);
      await db.query(
        `INSERT INTO payment_orders (id, "bookingId", "userId", gateway, "gatewayOrderId", purpose, "amountPaise", currency, status, receipt, "refundedPaise", "updatedAt")
         VALUES ($1, $2, $3, 'razorpay', 'order_old', 'BOOKING_FULL', 250000, 'INR', 'CAPTURED', 'r', 50000, now())`,
        [order, booking, user],
      );
      await db.query(
        `INSERT INTO refunds (id, "requestRef", "orderId", "bookingId", "amountPaise", status, reason) VALUES ($1, 'old-refund', $2, $3, 50000, 'PROCESSED', 'cancelled')`,
        [refund, order, booking],
      );
      await db.query(
        `INSERT INTO settlements (id, gateway, "settlementRef", "periodStart", "periodEnd", "grossPaise", "feesPaise", "netPaise", status)
         VALUES ($1, 'razorpay', 'old-settlement', now(), now(), 250000, 5000, 245000, 'MATCHED')`,
        [randomUUID()],
      );

      for (const n of after) await db.query(sqlOf(n));

      const u = (await db.query(`SELECT country, "preferredCurrency" FROM users WHERE id=$1`, [user])).rows[0];
      expect(u).toEqual({ country: null, preferredCurrency: null }); // existing customers are untouched, INR by default
      const o = (await db.query(`SELECT "amountPaise", currency, status, "refundedPaise" FROM payment_orders WHERE id=$1`, [order])).rows[0];
      expect(o).toEqual({ amountPaise: 250000, currency: 'INR', status: 'CAPTURED', refundedPaise: 50000 });
      const r = (await db.query(`SELECT "amountPaise", "walletPaise", status FROM refunds WHERE id=$1`, [refund])).rows[0];
      expect(r).toEqual({ amountPaise: 50000, walletPaise: 0, status: 'PROCESSED' }); // an old refund went wholly to the gateway
      expect((await db.query(`SELECT count(*)::int AS n FROM settlements WHERE "settlementRef"='old-settlement'`)).rows[0].n).toBe(1);
      expect((await db.query(`SELECT count(*)::int AS n FROM currency_settings`)).rows[0].n).toBe(0); // no row: the environment defaults apply until finance saves
      expect(drift(dbUrl)).toBe('');
    });
  }, 240_000);
});
