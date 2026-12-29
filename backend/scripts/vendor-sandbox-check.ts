/**
 * Runs the real SES, FCM and WhatsApp Cloud adapters against sandbox accounts and prints a PASS / FAIL / SKIP line
 * per check. Nothing is faked: this is the proof the adapters work, and docs/VENDOR_SANDBOX_CHECKLIST.md is where the
 * result gets written down.
 *
 *   npx tsx scripts/vendor-sandbox-check.ts            all vendors that are configured
 *   npx tsx scripts/vendor-sandbox-check.ts ses fcm    only these
 *
 * Settings come from backend/.env (the same ones the app uses) plus a few for the check itself:
 *   SES       AWS_REGION, EMAIL_FROM (a verified identity), SES_CONFIGURATION_SET (optional), AWS credentials
 *             Sends to the SES mailbox simulator, so no real inbox is mailed and reputation is untouched.
 *   FCM       FCM_SERVICE_ACCOUNT_JSON, FCM_PROJECT_ID, and FCM_TEST_TOKEN (a real device token from the app)
 *             Uses validate_only, so nothing is delivered to the device.
 *   WhatsApp  WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_API_TOKEN, WHATSAPP_TEST_TO (a number added as a test recipient),
 *             WHATSAPP_TEST_TEMPLATE (an approved template with no parameters, e.g. hello_world), WHATSAPP_GRAPH_VERSION
 */
import 'dotenv/config';
import { DeliveryError, FcmProvider, SesEmailProvider, WhatsAppCloudProvider, type DeliveryRequest } from '../src/modules/notifications/infrastructure/providers';

type Outcome = 'PASS' | 'FAIL' | 'SKIP';
const results: Array<{ vendor: string; check: string; outcome: Outcome; note: string }> = [];
const env = process.env;

function record(vendor: string, check: string, outcome: Outcome, note = ''): void {
  results.push({ vendor, check, outcome, note });
  console.log(`${outcome.padEnd(4)}  ${vendor.padEnd(9)} ${check}${note ? `  - ${note}` : ''}`);
}

async function check(vendor: string, name: string, fn: () => Promise<string>): Promise<void> {
  try {
    record(vendor, name, "PASS", await fn());
  } catch (err) {
    record(vendor, name, 'FAIL', (err as Error).message);
  }
}

const expectFailure = async (p: Promise<unknown>, want: { retryable: boolean; deadRecipient?: boolean }): Promise<string> => {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!(err instanceof DeliveryError)) throw new Error(err ? `expected a DeliveryError, got: ${(err as Error).message}` : 'expected a failure, but the call succeeded');
  if (err.retryable !== want.retryable) throw new Error(`classified retryable=${err.retryable}, expected ${want.retryable} (${err.message})`);
  if (want.deadRecipient !== undefined && err.deadRecipient !== want.deadRecipient) throw new Error(`deadRecipient=${err.deadRecipient}, expected ${want.deadRecipient} (${err.message})`);
  return err.message;
};

const base = (channel: DeliveryRequest['channel'], to: string): DeliveryRequest => ({ channel, to, subject: 'AnytymFly sandbox check', text: 'Sandbox check. Please ignore.', locale: 'en', logId: `sandbox-${Date.now()}` });

async function ses(): Promise<void> {
  if (!env.EMAIL_FROM || env.EMAIL_FROM.endsWith('.local')) return record('SES', 'configured', 'SKIP', 'set EMAIL_FROM to a verified SES identity (and AWS credentials)');
  const p = new SesEmailProvider(env.AWS_REGION ?? 'ap-south-1', env.EMAIL_FROM, env.SES_CONFIGURATION_SET || undefined);
  await check('SES', 'send to mailbox simulator (success)', async () => `message id ${(await p.send(base('EMAIL', 'success@simulator.amazonses.com'))).providerMessageId}`);
  await check('SES', 'send to mailbox simulator (bounce) is accepted; the bounce arrives later by SNS', async () => `message id ${(await p.send(base('EMAIL', 'bounce@simulator.amazonses.com'))).providerMessageId}`);
  await check('SES', 'send to mailbox simulator (complaint) is accepted; the complaint arrives later by SNS', async () => `message id ${(await p.send(base('EMAIL', 'complaint@simulator.amazonses.com'))).providerMessageId}`);
  const bad = new SesEmailProvider(env.AWS_REGION ?? 'ap-south-1', 'not-verified@example.invalid');
  await check('SES', 'an unverified sender is a permanent failure (not retried)', () => expectFailure(bad.send(base('EMAIL', 'success@simulator.amazonses.com')), { retryable: false }));
}

async function fcm(): Promise<void> {
  if (!env.FCM_SERVICE_ACCOUNT_JSON || !env.FCM_PROJECT_ID) return record('FCM', 'configured', 'SKIP', 'set FCM_SERVICE_ACCOUNT_JSON and FCM_PROJECT_ID');
  const dry = new FcmProvider(env.FCM_SERVICE_ACCOUNT_JSON, env.FCM_PROJECT_ID, true);
  if (env.FCM_TEST_TOKEN) await check('FCM', 'validate-only push to a real device token', async () => `accepted: ${(await dry.send(base('PUSH', env.FCM_TEST_TOKEN!))).providerMessageId}`);
  else record('FCM', 'validate-only push to a real device token', 'SKIP', 'set FCM_TEST_TOKEN from a device that has the app');
  await check('FCM', 'a malformed token is permanent and marks the token dead', () => expectFailure(dry.send(base('PUSH', 'not-a-real-token')), { retryable: false, deadRecipient: true }));
}

async function whatsapp(): Promise<void> {
  if (!env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_API_TOKEN) return record('WhatsApp', 'configured', 'SKIP', 'set WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_API_TOKEN');
  const p = new WhatsAppCloudProvider(env.WHATSAPP_PHONE_NUMBER_ID, env.WHATSAPP_API_TOKEN, env.WHATSAPP_GRAPH_VERSION ?? 'v23.0');
  if (env.WHATSAPP_TEST_TO && env.WHATSAPP_TEST_TEMPLATE) {
    await check('WhatsApp', 'approved template to a test recipient', async () => `message id ${(await p.send({ ...base('WHATSAPP', env.WHATSAPP_TEST_TO!), providerTemplateId: env.WHATSAPP_TEST_TEMPLATE })).providerMessageId}`);
    await check('WhatsApp', 'an unknown template is permanent (not retried)', () => expectFailure(p.send({ ...base('WHATSAPP', env.WHATSAPP_TEST_TO!), providerTemplateId: 'no_such_template_zz' }), { retryable: false }));
  } else record('WhatsApp', 'approved template to a test recipient', 'SKIP', 'set WHATSAPP_TEST_TO and WHATSAPP_TEST_TEMPLATE');
}

const RUN: Record<string, () => Promise<void>> = { ses, fcm, whatsapp };

async function main(): Promise<void> {
  const wanted = process.argv.slice(2).map((s) => s.toLowerCase());
  for (const name of wanted.length ? wanted : Object.keys(RUN)) {
    if (!RUN[name]) throw new Error(`Unknown vendor "${name}". Choose from: ${Object.keys(RUN).join(', ')}`);
    await RUN[name]!();
  }
  const failed = results.filter((r) => r.outcome === 'FAIL').length;
  console.log(`\n${results.filter((r) => r.outcome === 'PASS').length} passed, ${failed} failed, ${results.filter((r) => r.outcome === 'SKIP').length} skipped`);
  console.log('Copy the lines above into docs/VENDOR_SANDBOX_CHECKLIST.md with the date.');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(2);
});
