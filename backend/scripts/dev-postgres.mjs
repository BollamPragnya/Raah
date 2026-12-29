// Starts a throw-away local PostgreSQL (no Docker needed) for development and
// integration tests:  node scripts/dev-postgres.mjs [port] [dataDir]
// Stays in the foreground; Ctrl+C stops it.
import EmbeddedPostgres from 'embedded-postgres';
import 'dotenv/config';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const port = Number(process.argv[2] ?? 54329);
// Keep persistent database files out of the OS temporary directory: Windows' Storage Sense (and tmp cleaners
// elsewhere) delete files there that look unused, which silently corrupts the database.
// New setups use backend/.local-postgres (git-ignored); a database already kept in the per-user app-data folder
// (%LOCALAPPDATA%\AnytymFly\pg on Windows, ~/.local/share/anytymfly/pg elsewhere) keeps being used.
const inRepo = fileURLToPath(new URL('../.local-postgres/', import.meta.url));
const appData =
  process.platform === 'win32' && process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'AnytymFly', 'pg')
    : join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'anytymfly', 'pg');
const dataDir = process.argv[3] ?? [inRepo, appData].find((dir) => existsSync(join(dir, 'PG_VERSION'))) ?? inRepo;
const fresh = !existsSync(join(dataDir, 'PG_VERSION'));
const configuredUrl = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : undefined;
const localPassword = configuredUrl && ['localhost', '127.0.0.1', '[::1]'].includes(configuredUrl.hostname) && Number(configuredUrl.port || 5432) === port
  ? decodeURIComponent(configuredUrl.password) || 'postgres'
  : 'postgres';
mkdirSync(dataDir, { recursive: true });

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: localPassword,
  port,
  persistent: true,
  // UTF-8 always: on Windows initdb otherwise takes the system code page (WIN1252), which rejects "₹" and most names.
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase('anytymfly');
const client = pg.getPgClient();
await client.connect();
const { rows } = await client.query('SHOW server_encoding');
await client.end();
if (rows[0]?.server_encoding !== 'UTF8') {
  console.warn(`WARNING: this database (${dataDir}) uses ${rows[0]?.server_encoding}, not UTF8, so text such as "₹" cannot be saved. Delete the folder (it is local demo data) and run this again to recreate it.`);
}
console.log(`READY PostgreSQL at localhost:${port} (database: anytymfly)`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
