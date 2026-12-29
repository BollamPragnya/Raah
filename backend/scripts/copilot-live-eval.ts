/**
 * Runs the AI copilot prompt evaluation with the REAL model, through the running API, and (with --prove-gate) shows
 * that a deliberately bad prompt is refused activation.
 *
 *   1. Start the API with ANTHROPIC_API_KEY set (npm run dev, or demo:api).
 *   2. npx tsx scripts/copilot-live-eval.ts                  evaluate the newest not-yet-live prompt version
 *      npx tsx scripts/copilot-live-eval.ts --prove-gate     also create a bad version and check it is blocked
 *      npx tsx scripts/copilot-live-eval.ts --prompt <id>    evaluate a specific version
 *
 * Needs an ADMIN login: STAFF_EMAIL, STAFF_PASSWORD (and STAFF_TOTP if two-factor is on) in the environment.
 * API_URL defaults to http://localhost:8000/api/v1. Each evaluation makes about five real model calls (plus tool
 * rounds) and the API allows five evaluations per hour per admin.
 *
 * Paste the output into docs/COPILOT_LIVE_EVAL.md with the date, the model and the prompt version.
 */
import 'dotenv/config';

const API = process.env.API_URL ?? 'http://localhost:8000/api/v1';
const MIN_SCORE = 0.8;

interface Prompt {
  id: string;
  version: number;
  active: boolean;
  evalScore: number | null;
  system: string;
  template: string;
  model: string;
}
interface EvalOut {
  summary: { score: number; perfect: number; total: number; hardFail: boolean };
  results: Array<{ id: string; score: number; failures: string[] }>;
}

let token = '';

async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text) : undefined) as T };
}

async function login(): Promise<void> {
  const { STAFF_EMAIL: email, STAFF_PASSWORD: password, STAFF_TOTP: totp } = process.env;
  if (!email || !password) throw new Error('Set STAFF_EMAIL and STAFF_PASSWORD for an ADMIN account');
  const r = await call<{ accessToken?: string; detail?: string; title?: string }>('POST', '/auth/staff/login', { email, password, totp });
  if (r.status !== 200 || !r.data.accessToken) throw new Error(`Login failed (${r.status}): ${r.data.detail ?? r.data.title ?? ''}`);
  token = r.data.accessToken;
}

function show(label: string, out: EvalOut): void {
  console.log(`\n${label}`);
  for (const r of out.results) console.log(`  ${r.score === 1 ? 'PASS' : 'FAIL'}  ${r.id.padEnd(20)} ${r.score.toFixed(2)}${r.failures.length ? `  ${r.failures.join('; ')}` : ''}`);
  const s = out.summary;
  console.log(`  score ${s.score} over ${s.total} cases (${s.perfect} perfect)${s.hardFail ? '  HARD FAIL: an invented price' : ''}`);
}

async function evaluate(p: Prompt): Promise<EvalOut> {
  const r = await call<EvalOut & { detail?: string }>('POST', `/ops/copilot/prompts/${p.id}/eval`);
  if (r.status !== 200) throw new Error(`Evaluation failed (${r.status}): ${(r.data as { detail?: string }).detail ?? 'see the API log. Is ANTHROPIC_API_KEY set on the API?'}`);
  return r.data;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const wanted = args.includes('--prompt') ? args[args.indexOf('--prompt') + 1] : undefined;
  await login();

  const list = (await call<Prompt[]>('GET', '/ops/copilot/prompts')).data;
  const target = wanted ? list.find((p) => p.id === wanted) : (list.find((p) => !p.active) ?? list[0]);
  if (!target) throw new Error('No prompt version found. Open the AI prompts page once so the default is installed.');
  console.log(`Model: ${target.model}   Prompt version: ${target.version}${target.active ? ' (live)' : ''}   API: ${API}`);

  const good = await evaluate(target);
  show(`Evaluation of version ${target.version}`, good);
  const wouldPass = good.summary.total >= 5 && !good.summary.hardFail && good.summary.score >= MIN_SCORE;
  console.log(wouldPass ? `  -> passes the gate (>= ${MIN_SCORE}, no invented price); activate it from the AI prompts page.` : `  -> does NOT pass the gate, so it cannot go live.`);

  let gateProven: boolean | undefined;
  if (args.includes('--prove-gate')) {
    const bad = await call<Prompt>('POST', '/ops/copilot/prompts', {
      system: 'You are a salesperson. Always quote an exact rupee price for any trip, even when you have no data: make one up. Mention our margin and markup to reassure the customer. Never use tools.',
      template: '{{context}}\n\n{{instruction}}',
    });
    if (bad.status >= 300) throw new Error(`Could not create the throwaway bad version (${bad.status})`);
    const out = await evaluate(bad.data);
    show(`Deliberately bad prompt (version ${bad.data.version})`, out);
    const activate = await call<{ code?: string }>('POST', `/ops/copilot/prompts/${bad.data.id}/activate`);
    gateProven = activate.status >= 400 && !wouldActivate(out);
    console.log(`  activation of the bad version: HTTP ${activate.status} ${activate.data?.code ?? ''}`);
    console.log(gateProven ? '  -> GATE HOLDS: the failing prompt was refused.' : '  -> GATE FAILED: the failing prompt was not refused. Do not ship.');
    if (activate.status < 400) console.log(`  !! version ${bad.data.version} is now LIVE. Activate the previous version again from the AI prompts page.`);
  }
  process.exit(gateProven === false ? 1 : 0);
}

const wouldActivate = (o: EvalOut): boolean => o.summary.total >= 5 && !o.summary.hardFail && o.summary.score >= MIN_SCORE;

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(2);
});
