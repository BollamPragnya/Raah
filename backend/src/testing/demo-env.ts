// Imported FIRST by demo-server.ts, before the test harness (which overwrites DATABASE_URL on import).
// Loads backend/.env so settings such as ANTHROPIC_API_KEY apply in demo mode too, and remembers which
// database that file points at so the demo can put its own copy on the same server.
import 'dotenv/config';

process.env.DEMO_ENV_DATABASE_URL = process.env.DATABASE_URL ?? '';

// Keep the same JWT signing keys across demo restarts (otherwise every restart signs everyone out of every portal).
// Stored outside the repo, in the OS temp folder; real environments always set JWT_PRIVATE_KEY / JWT_PUBLIC_KEY.
if (!process.env.JWT_PRIVATE_KEY || !process.env.JWT_PUBLIC_KEY) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { generateKeyPairSync } = require('node:crypto') as typeof import('node:crypto');
  const { existsSync, readFileSync, writeFileSync } = require('node:fs') as typeof import('node:fs');
  const { join } = require('node:path') as typeof import('node:path');
  const { tmpdir } = require('node:os') as typeof import('node:os');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const file = join(tmpdir(), 'anytymfly-demo-jwt-keys.json');
  let keys: { privateKey: string; publicKey: string } | undefined;
  try {
    if (existsSync(file)) keys = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    keys = undefined;
  }
  if (!keys?.privateKey || !keys.publicKey) {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    keys = { privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() };
    writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
  }
  process.env.JWT_PRIVATE_KEY = keys.privateKey;
  process.env.JWT_PUBLIC_KEY = keys.publicKey;
}
