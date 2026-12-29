/**
 * Checks a Razorpay account end to end before real money flows: a rupee order, an order in another currency, the
 * webhook secret, and (after you pay) the payment as our server sees it.
 *
 *   npx tsx scripts/razorpay-live-check.ts                      create INR 1.00 and USD 1.00 test orders
 *   npx tsx scripts/razorpay-live-check.ts verify <order_id> <payment_id>
 *                                                               read back what Razorpay says was paid
 *
 * Uses RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET from backend/.env. With rzp_test_ keys nothing real
 * is charged (pay with Razorpay's test cards); with rzp_live_ keys use a real card for the smallest amount and refund it.
 * The foreign-currency order only works if International Payments is enabled on the account in the Razorpay dashboard.
 */
import 'dotenv/config';
import { createHmac } from 'node:crypto';
import { RazorpayGateway } from '../src/modules/payments/infrastructure/razorpay.gateway';

const { RAZORPAY_KEY_ID: key, RAZORPAY_KEY_SECRET: secret, RAZORPAY_WEBHOOK_SECRET: hook } = process.env;

async function main(): Promise<void> {
  if (!key || !secret) throw new Error('Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env first');
  const live = key.startsWith('rzp_live_');
  console.log(`Mode: ${live ? 'LIVE (real money)' : 'test'}`);

  // 1. The webhook secret must be its own, and the delivery signature must round-trip.
  if (!hook) console.log('WEBHOOK SECRET: not set. Webhooks would be checked against your API secret. Set RAZORPAY_WEBHOOK_SECRET to the secret you typed into Razorpay Dashboard > Webhooks.');
  else if (hook === secret) console.log('WEBHOOK SECRET: the same as the API secret. Use a separate one.');
  else console.log('WEBHOOK SECRET: set and separate from the API secret.');
  const gw = new RazorpayGateway(key, secret, hook ?? secret);
  const body = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_selftest', order_id: 'order_selftest', status: 'captured', amount: 100, currency: 'INR' } } } }));
  const signed = { 'x-razorpay-signature': createHmac('sha256', hook ?? secret).update(body).digest('hex'), 'x-razorpay-event-id': 'selftest' };
  console.log(`Webhook signature round trip: ${gw.parseWebhook(body, signed)?.kind === 'PAYMENT_CAPTURED' ? 'ok' : 'FAILED'}`);
  console.log('In the Razorpay dashboard the webhook URL is  <your API>/api/v1/webhooks/razorpay  with events payment.captured, payment.failed, refund.processed, refund.failed.');

  const [, , cmd, orderId, paymentId] = process.argv;
  if (cmd === 'verify') {
    if (!orderId || !paymentId) throw new Error('usage: razorpay-live-check.ts verify <order_id> <payment_id>');
    const p = await gw.fetchPayment({ gatewayOrderId: orderId, gatewayPaymentId: paymentId });
    console.log('PAYMENT', p);
    return;
  }

  // 2. One order in rupees and one in another currency (1.00 in each).
  for (const [currency, minor] of [['INR', 100], ['USD', 100]] as const) {
    try {
      const o = await gw.createOrder({ amountPaise: minor, currency, receipt: `check-${currency}-${Date.now()}` });
      console.log(`ORDER ${currency}: ${o.gatewayOrderId}   pay it with Razorpay Checkout, then run:  verify ${o.gatewayOrderId} <payment_id>`);
    } catch (e) {
      console.log(`ORDER ${currency} FAILED: ${(e as Error).message}${currency === 'USD' ? '   (is International Payments enabled on this account?)' : ''}`);
    }
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
