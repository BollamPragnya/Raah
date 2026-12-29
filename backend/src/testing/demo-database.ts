import { Client } from 'pg';

/** The throw-away PostgreSQL that `npm run db:local` starts. */
export const EMBEDDED_DB = 'postgresql://postgres:postgres@localhost:54329/anytymfly?schema=public';

const SAFE_NAME = /^[A-Za-z0-9_]+$/;

/** Same server and credentials, different database (a bare name keeps the URL's query string, e.g. ?schema=public). */
export function siblingDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

export const databaseName = (url: string): string => decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));

/** The demo gets its own database next to the real one, so sample data and known staff passwords never touch real data. */
export const demoDatabaseName = (name: string): string => (name.endsWith('_demo') ? name : `${name}_demo`);

/** For logs: everything except the password. */
export function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.username}:****@${u.host}${u.pathname}`;
  } catch {
    return '(unparseable URL)';
  }
}

async function withMaintenanceDb<T>(url: string, fn: (c: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: siblingDatabase(url, 'postgres'), connectionTimeoutMillis: 2500 });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

export const canConnect = (url: string): Promise<boolean> =>
  withMaintenanceDb(url, async () => true).then(
    () => true,
    () => false,
  );

/** Creates the database named in the URL when it is missing. Returns true if it had to create it. */
export async function ensureDatabase(url: string): Promise<boolean> {
  const name = databaseName(url);
  if (!SAFE_NAME.test(name)) throw new Error(`Refusing to create a database named "${name}": use letters, digits and underscores only.`);
  return withMaintenanceDb(url, async (c) => {
    const exists = (await c.query('select 1 from pg_database where datname = $1', [name])).rowCount! > 0;
    // Older Windows clusters may default to WIN1252; demo names and currency symbols require UTF-8.
    if (!exists) await c.query(`CREATE DATABASE "${name}" WITH TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`);
    return !exists;
  });
}

export interface DemoDatabase {
  url: string;
  why: string;
}

/**
 * Where the demo API keeps its data:
 *  1. TEST_DATABASE_URL or DEMO_DATABASE_URL, when set;
 *  2. otherwise a separate "<name>_demo" database on the server that backend/.env's DATABASE_URL points at, when reachable;
 *  3. otherwise the throw-away database from `npm run db:local`.
 */
export async function chooseDemoDatabase(env: NodeJS.ProcessEnv = process.env): Promise<DemoDatabase> {
  const explicit = env.TEST_DATABASE_URL ?? env.DEMO_DATABASE_URL;
  if (explicit) return { url: explicit, why: 'from TEST_DATABASE_URL / DEMO_DATABASE_URL' };

  const fromDotenv = env.DEMO_ENV_DATABASE_URL;
  if (fromDotenv) {
    const candidate = siblingDatabase(fromDotenv, demoDatabaseName(databaseName(fromDotenv)));
    if (await canConnect(candidate)) return { url: candidate, why: 'a separate demo database on the server in backend/.env' };
    console.warn(`Could not reach the PostgreSQL server in backend/.env (${maskUrl(fromDotenv)}); falling back to the local throw-away database.`);
  }
  return { url: EMBEDDED_DB, why: 'the throw-away database from `npm run db:local`' };
}
