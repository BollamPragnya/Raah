#!/usr/bin/env node
// One command for all seed data, local and production:
//
//   npm run seed                  migrations, then every seed below, in order
//   npm run seed -- --list        show the step names
//
// Docker/production:  docker compose run --rm seed   (runs this same script)
//
// Safe to run again: each step skips what already exists. The holiday seeds are the exception; they are meant to run
// once, in order (later ones rewrite packages the first one created), so they are skipped once the catalogue is loaded
// (FORCE_HOLIDAYS=1 runs them anyway).
//
// Optional extras, switched on with environment variables:
//   WITH_EXPLORER=1            home page "One place, many stops": countries, descriptions, photos (internet, ~5 min)
//   WITH_EXPERIENCES_INDIA=1   India experiences catalogue as DRAFT (add WITH_EXPERIENCES_PUBLISH=1 to publish)
//   WITH_HOME_DEMO=1           home page demo videos to S3 (internet + S3 settings, ~10 min)
//
// ADDING A SEED: put the file in prisma/ (.ts, run with tsx) or scripts/ (.mjs), then add one line to STEPS below.
// Keep it idempotent (running it twice must not duplicate or fail). Order matters only where a step builds on another.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const on = (name) => process.env[name] === '1';

const tsx = (file, ...args) => `npx tsx ${file} ${args.join(' ')}`.trim();
const mjs = (file) => `node ${file}`;

// name -> command. Runs top to bottom. `when` (optional) decides whether the step is part of a plain `npm run seed`.
const STEPS = [
  { name: 'bootstrap', title: 'bootstrap data (admin, pricing, tax)', run: tsx('prisma/seed.ts') },

  // Holidays: order matters, the menu holidays come first and the others build on them.
  ...[
    'menu-holidays', 'reference-holidays', 'popular-destinations', 'market-holidays', 'family-inr',
    'honeymoon-inr', 'honeymoon-usd', 'short-break-usd', 'long-break-usd', 'destination-images',
  ].map((s) => ({ name: `holidays:${s}`, group: 'holidays', title: `holidays: ${s}`, run: mjs(`scripts/seed-${s}.mjs`), when: 'holidays' })),

  { name: 'explorer', title: 'explorer countries and places', when: () => on('WITH_EXPLORER'),
    run: [tsx('prisma/seed-explorer-countries.ts', '--apply'), tsx('prisma/seed-explorer-photos.ts', '--apply')] },
  { name: 'experiences-india', title: 'india experiences', when: () => on('WITH_EXPERIENCES_INDIA'),
    run: [tsx('prisma/seed-experiences-india.ts', '--apply', on('WITH_EXPERIENCES_PUBLISH') ? '--publish' : ''),
      tsx('prisma/seed-experience-images.ts', '--apply')] },
  { name: 'home-demo', title: 'home page demo', when: () => on('WITH_HOME_DEMO'), build: true,
    run: 'node dist/testing/seed-home-media.js', env: { NODE_ENV: 'development' } },
];

function sh(command, env = {}) {
  const r = spawnSync(command, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (r.status !== 0) {
    console.error(`\nFAILED (exit ${r.status}): ${command}`);
    process.exit(r.status ?? 1);
  }
}

function packageCount() {
  const code = "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.package.count().then(n=>{console.log(n);return p.$disconnect()})";
  const r = spawnSync(process.execPath, ['-e', code], { cwd: root, encoding: 'utf8', env: process.env });
  return Number.parseInt(String(r.stdout).trim().split('\n').pop(), 10) || 0;
}

const args = process.argv.slice(2);
if (args.includes('--list')) {
  console.log(['migrate', ...STEPS.map((s) => s.name)].join('\n'));
  process.exit(0);
}

const wanted = args.filter((a) => !a.startsWith('-'));
const names = new Set(STEPS.map((s) => s.name).concat(STEPS.map((s) => s.group).filter(Boolean)));
const unknown = wanted.filter((w) => w !== 'migrate' && !names.has(w));
if (unknown.length) {
  console.error(`Unknown step: ${unknown.join(', ')}. Run "npm run seed -- --list" for the names.`);
  process.exit(1);
}

const step = (title) => console.log(`\n==> ${title}`);

if (wanted.length === 0 || wanted.includes('migrate')) {
  step('migrations');
  sh('npx prisma migrate deploy');
}

// Decided once, before the first holiday step runs (the first step itself loads the catalogue).
let holidaysLoaded;
for (const s of STEPS) {
  const picked = wanted.length > 0
    ? wanted.includes(s.name) || (s.group && wanted.includes(s.group))
    : s.when === undefined || s.when === 'holidays' || s.when();
  if (!picked) continue;

  if (s.when === 'holidays' && !on('FORCE_HOLIDAYS')) {
    if (holidaysLoaded === undefined) {
      const n = packageCount();
      holidaysLoaded = n > 100;
      if (holidaysLoaded) step(`holidays: already loaded (${n} packages), skipped (FORCE_HOLIDAYS=1 to run anyway)`);
    }
    if (holidaysLoaded) continue;
  }
  step(s.title);
  if (s.build && !existsSync(resolve(root, 'dist/testing/seed-home-media.js'))) sh('npx nest build');
  for (const cmd of Array.isArray(s.run) ? s.run : [s.run]) sh(cmd, s.env);
}

if (wanted.length === 0 || wanted.some((w) => w !== 'migrate')) console.log('\nAll seed data loaded.');
