// Creates the database named in DATABASE_URL if it does not exist yet:  npm run db:create
// Connects to the server's maintenance database ("postgres") with the same credentials. Never prints the password.
import 'dotenv/config';
import pg from 'pg';

const raw = process.env.DATABASE_URL;
if (!raw) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env first.');
  process.exit(1);
}

const url = new URL(raw);
const dbName = decodeURIComponent(url.pathname.replace(/^\//, ''));
if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
  console.error(`Refusing to create a database named "${dbName}": use letters, digits and underscores only.`);
  process.exit(1);
}
const server = `${url.hostname}:${url.port || 5432}`;
url.pathname = '/postgres';

const client = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
try {
  await client.connect();
  const exists = (await client.query('select 1 from pg_database where datname = $1', [dbName])).rowCount > 0;
  if (exists) {
    console.log(`Database "${dbName}" already exists on ${server}. Nothing to do.`);
  } else {
    await client.query(`CREATE DATABASE "${dbName}"`);
    console.log(`Created database "${dbName}" on ${server}. Next: npm run db:deploy`);
  }
} catch (e) {
  const hint =
    e.code === 'ECONNREFUSED' ? `Cannot reach PostgreSQL at ${server}. Is it running?`
    : e.code === '28P01' ? `PostgreSQL at ${server} refused the user name or password. URL-encode special characters in the password (@ becomes %40).`
    : e.message;
  console.error(hint);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
