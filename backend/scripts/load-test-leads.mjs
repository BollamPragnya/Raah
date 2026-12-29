// Load test for request capture: fires RATE requests a second for SECONDS seconds at POST /leads, each a new customer
// (unique phone and idempotency key), plus one deliberate double submit in every 10. Then checks, in the database,
// that every accepted request was saved exactly once and that no request was assigned twice.
//
//   node scripts/load-test-leads.mjs                      (50 a second for 60 seconds against the demo API)
//   API=http://localhost:8000/api/v1 RATE=50 SECONDS=600 DATABASE_URL=... node scripts/load-test-leads.mjs
//
// Point DATABASE_URL at the database the API writes to. Use a test environment: it creates real requests.
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const API = process.env.API ?? 'http://localhost:8000/api/v1';
const RATE = Number(process.env.RATE ?? 50);
const SECONDS = Number(process.env.SECONDS ?? 60);
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:54329/anytymfly';
const BASE = String(Date.now() % 10_000).padStart(4, '0');
const run = `LT${Date.now().toString(36).toUpperCase()}`;
const DESTS = ['Goa', 'Kerala', 'Bali', 'Ladakh', 'Kashmir', 'Dubai', 'Maldives', 'Singapore'];

const latencies = [];
let accepted = 0;
let failed = 0;
const errors = new Map();

async function send(i) {
  const phone = `7${BASE}${String(i).padStart(5, '0')}`; // unique per customer in this run (up to 99,999)
  const body = { phone, name: `${run} customer ${i}`, source: 'CALLBACK', destinationInterest: DESTS[i % DESTS.length], travellers: 2, consent: true, idempotencyKey: `${run}-${i}`, notes: run };
  const once = async () => {
    const t0 = performance.now();
    try {
      const r = await fetch(`${API}/leads`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      latencies.push(performance.now() - t0);
      if (r.status === 202) accepted++;
      else {
        failed++;
        errors.set(r.status, (errors.get(r.status) ?? 0) + 1);
      }
    } catch (e) {
      failed++;
      errors.set(e.message, (errors.get(e.message) ?? 0) + 1);
    }
  };
  // Every tenth customer double-clicks: two submissions with the same key, at the same moment.
  await (i % 10 === 0 ? Promise.all([once(), once()]) : once());
}

const pct = (p) => {
  const s = [...latencies].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))].toFixed(0) : '-';
};

console.log(`Load test ${run}: ${RATE} requests a second for ${SECONDS} seconds against ${API}`);
const inflight = [];
const started = Date.now();
let i = 0;
for (let sec = 0; sec < SECONDS; sec++) {
  const tickStart = Date.now();
  for (let k = 0; k < RATE; k++) inflight.push(send(i++));
  const wait = 1000 - (Date.now() - tickStart);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if ((sec + 1) % 10 === 0) console.log(`  ${sec + 1}s: sent ${i} customers, ${accepted} accepted so far, p95 ${pct(95)} ms`);
}
await Promise.all(inflight);
const elapsed = (Date.now() - started) / 1000;
const expectedCustomers = i;

const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();
// Routing runs after capture (event workers): wait until every request has an owner or a queue place, up to 2 minutes.
const routeStart = Date.now();
let pending = 0;
for (;;) {
  pending = Number((await db.query(`SELECT count(*) FROM leads WHERE notes = $1 AND "assigneeId" IS NULL AND NOT EXISTS (SELECT 1 FROM lead_activities a WHERE a."leadId" = leads.id AND a.type = 'QUEUED')`, [run])).rows[0].count);
  if (pending === 0 || Date.now() - routeStart > 120_000) break;
  await new Promise((r) => setTimeout(r, 2000));
}
console.log(`Routing finished ${((Date.now() - routeStart) / 1000).toFixed(0)} s after the last submission (${pending} still waiting).`);
const saved = Number((await db.query(`SELECT count(*) FROM leads WHERE notes = $1`, [run])).rows[0].count);
const doubleAssigned = Number((await db.query(`SELECT count(*) FROM (SELECT a."leadId" FROM lead_activities a JOIN leads l ON l.id = a."leadId" WHERE l.notes = $1 AND a.type = 'ASSIGNED' GROUP BY a."leadId" HAVING count(*) > 1) x`, [run])).rows[0].count);
const unrouted = Number((await db.query(`SELECT count(*) FROM leads WHERE notes = $1 AND "assigneeId" IS NULL AND NOT EXISTS (SELECT 1 FROM lead_activities a WHERE a."leadId" = leads.id AND a.type = 'QUEUED')`, [run])).rows[0].count);
const noClock = Number((await db.query(`SELECT count(*) FROM leads l WHERE l.notes = $1 AND NOT EXISTS (SELECT 1 FROM sla_timers t WHERE t."leadId" = l.id)`, [run])).rows[0].count);
await db.end();

const checks = [
  ['every customer saved exactly once (double clicks merged)', saved === expectedCustomers, `${saved} saved for ${expectedCustomers} customers`],
  ['no request assigned twice', doubleAssigned === 0, `${doubleAssigned} double-assigned`],
  ['every request has an owner or a queue place', unrouted === 0, `${unrouted} without either`],
  ['every request has a running clock', noClock === 0, `${noClock} without a clock`],
  ['no submission failed', failed === 0, failed ? `${failed} failed: ${[...errors].map(([k, v]) => `${k} x${v}`).join(', ')}` : '0 failed'],
  ['p95 under 300 ms', Number(pct(95)) < 300, `p50 ${pct(50)} ms, p95 ${pct(95)} ms, p99 ${pct(99)} ms`],
];
console.log(`\nSent ${latencies.length} submissions in ${elapsed.toFixed(0)} s (${(latencies.length / elapsed).toFixed(1)} a second)`);
for (const [name, ok, detail] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
