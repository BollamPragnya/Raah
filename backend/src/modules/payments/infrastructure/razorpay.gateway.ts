import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  CreateGatewayOrder,
  CreatePaymentLink,
  GatewayError,
  GatewayOrder,
  GatewayPayment,
  GatewayPaymentLink,
  GatewayRefundResult,
  ParsedWebhook,
  PaymentGateway,
  SettlementEntry,
  VerifyPaymentInput,
} from '../domain/gateway';
import { jsonRequest } from './gateway-http';

const BASE = 'https://api.razorpay.com/v1';

interface RzpPayment {
  id: string;
  order_id: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  amount: number;
  currency?: string;
  method?: string;
  card?: { iin?: string; international?: boolean };
  error_description?: string;
}

const safe = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Razorpay Orders/Payments/Refunds API. Untested against a live sandbox here: verify with test keys before launch. */
export class RazorpayGateway implements PaymentGateway {
  readonly name = 'razorpay' as const;

  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
  ) {}

  private get auth(): Record<string, string> {
    return { authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}` };
  }

  async createOrder(req: CreateGatewayOrder, signal?: AbortSignal): Promise<GatewayOrder> {
    const order = await jsonRequest<{ id: string }>({
      method: 'POST',
      url: `${BASE}/orders`,
      headers: this.auth,
      body: { amount: req.amountPaise, currency: req.currency, receipt: req.receipt.slice(0, 40), notes: req.notes },
      signal,
    });
    return { gatewayOrderId: order.id, checkout: { key: this.keyId, orderId: order.id } };
  }

  /**
   * A Payment Link: Razorpay hosts the payment page and (with notify) SMSes/emails it. reference_id is our PaymentOrder
   * id; the link id (plink_...) is stored as the order's gatewayOrderId so the paid webhook finds it.
   */
  async createPaymentLink(req: CreatePaymentLink, signal?: AbortSignal): Promise<GatewayPaymentLink> {
    const link = await jsonRequest<{ id: string; short_url: string }>({
      method: 'POST',
      url: `${BASE}/payment_links`,
      headers: this.auth,
      body: {
        amount: req.amountPaise,
        currency: req.currency,
        accept_partial: false,
        reference_id: req.referenceId.slice(0, 40),
        description: req.description.slice(0, 2048),
        customer: { name: req.customer.name ?? undefined, contact: req.customer.phone ?? undefined, email: req.customer.email ?? undefined },
        notify: req.notify,
        reminder_enable: true,
        expire_by: Math.floor(req.expireBy.getTime() / 1000),
        notes: req.notes,
      },
      signal,
    });
    return { linkId: link.id, shortUrl: link.short_url };
  }

  async cancelPaymentLink(linkId: string, signal?: AbortSignal): Promise<void> {
    await jsonRequest({ method: 'POST', url: `${BASE}/payment_links/${linkId}/cancel`, headers: this.auth, signal });
  }

  /** HMAC_SHA256(order_id + "|" + payment_id, key_secret) from the checkout callback. */
  verifySignature(input: VerifyPaymentInput): boolean {
    if (!input.signature) return false;
    const expected = createHmac('sha256', this.keySecret).update(`${input.gatewayOrderId}|${input.gatewayPaymentId}`).digest('hex');
    return safe(expected, input.signature);
  }

  async fetchPayment(input: VerifyPaymentInput, signal?: AbortSignal): Promise<GatewayPayment> {
    let p = await jsonRequest<RzpPayment>({ method: 'GET', url: `${BASE}/payments/${input.gatewayPaymentId}`, headers: this.auth, signal });
    if (p.status === 'authorized') {
      // Manual-capture accounts: money is only ours once we capture exactly the order amount.
      await jsonRequest({ method: 'POST', url: `${BASE}/payments/${p.id}/capture`, headers: this.auth, body: { amount: p.amount, currency: p.currency ?? 'INR' }, signal });
      p = await jsonRequest<RzpPayment>({ method: 'GET', url: `${BASE}/payments/${p.id}`, headers: this.auth, signal });
    }
    return toPayment(p);
  }

  /** Header X-Razorpay-Signature = HMAC_SHA256(raw body, webhook secret); id in X-Razorpay-Event-Id. */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ParsedWebhook | undefined {
    const signature = String(headers['x-razorpay-signature'] ?? '');
    const expected = createHmac('sha256', this.webhookSecret).update(rawBody).digest('hex');
    if (!signature || !safe(expected, signature)) return undefined;

    const body = JSON.parse(rawBody.toString('utf8')) as {
      event: string;
      payload: {
        payment?: { entity: RzpPayment };
        refund?: { entity: { id: string; payment_id: string; amount: number; status: string } };
        payment_link?: { entity: { id: string; reference_id?: string; status: string } };
      };
    };
    const eventId = String(headers['x-razorpay-event-id'] ?? `${body.event}:${body.payload.payment?.entity.id ?? body.payload.refund?.entity.id}`);

    switch (body.event) {
      case 'payment.captured':
      case 'order.paid':
        return { eventId, eventType: body.event, kind: 'PAYMENT_CAPTURED', payment: body.payload.payment && toPayment(body.payload.payment.entity) };
      case 'payment.failed':
        return { eventId, eventType: body.event, kind: 'PAYMENT_FAILED', payment: body.payload.payment && toPayment(body.payload.payment.entity) };
      case 'payment_link.paid': {
        // Keyed by the link id (our order's gatewayOrderId); the payment's own order_id is Razorpay's internal one.
        const link = body.payload.payment_link?.entity;
        const pay = body.payload.payment?.entity;
        if (!link || !pay) return { eventId, eventType: body.event, kind: 'IGNORED' };
        return { eventId, eventType: body.event, kind: 'PAYMENT_CAPTURED', payment: { ...toPayment(pay), gatewayOrderId: link.id } };
      }
      case 'refund.processed':
      case 'refund.failed': {
        const r = body.payload.refund!.entity;
        return {
          eventId,
          eventType: body.event,
          kind: body.event === 'refund.processed' ? 'REFUND_PROCESSED' : 'REFUND_FAILED',
          refund: { gatewayRefundId: r.id, gatewayPaymentId: r.payment_id, amountPaise: r.amount, status: body.event === 'refund.processed' ? 'PROCESSED' : 'FAILED' },
        };
      }
      default:
        return { eventId, eventType: body.event, kind: 'IGNORED' };
    }
  }

  async refund(req: { gatewayPaymentId: string; amountPaise: number; refundId: string; note?: string }, signal?: AbortSignal): Promise<GatewayRefundResult> {
    const r = await jsonRequest<{ id: string; status: string }>({
      method: 'POST',
      url: `${BASE}/payments/${req.gatewayPaymentId}/refund`,
      headers: { ...this.auth, 'x-refund-idempotency': req.refundId },
      body: { amount: req.amountPaise, receipt: req.refundId.slice(0, 40), notes: { reason: (req.note ?? '').slice(0, 200) } },
      signal,
    });
    return { gatewayRefundId: r.id, status: r.status === 'processed' ? 'PROCESSED' : 'PENDING' };
  }

  async fetchSettlements(day: string, signal?: AbortSignal): Promise<SettlementEntry[]> {
    const [year, month, d] = day.split('-');
    const out: SettlementEntry[] = [];
    for (let skip = 0; ; skip += 100) {
      const page = await jsonRequest<{ items: Array<{ entity_id: string; type: string; amount: number; fee: number; tax: number; settlement_id?: string; order_id?: string; settled_at?: number; currency?: string }> }>({
        method: 'GET',
        url: `${BASE}/settlements/recon/combined?year=${year}&month=${month}&day=${d}&count=100&skip=${skip}`,
        headers: this.auth,
        signal,
      });
      for (const i of page.items) {
        out.push({
          gatewayPaymentId: i.type === 'payment' ? i.entity_id : undefined,
          gatewayOrderId: i.order_id,
          type: i.type === 'refund' ? 'REFUND' : 'PAYMENT',
          amountPaise: i.amount,
          feePaise: (i.fee ?? 0) + (i.tax ?? 0),
          currency: i.currency,
          settlementRef: i.settlement_id ?? 'unsettled',
          settledAt: i.settled_at ? new Date(i.settled_at * 1000).toISOString() : undefined,
        });
      }
      if (page.items.length < 100) break;
    }
    return out;
  }
}

function toPayment(p: RzpPayment): GatewayPayment {
  const status = p.status === 'captured' ? 'CAPTURED' : p.status === 'authorized' ? 'AUTHORIZED' : p.status === 'failed' ? 'FAILED' : 'PENDING';
  return {
    gatewayPaymentId: p.id,
    gatewayOrderId: p.order_id,
    status,
    amountPaise: p.amount,
    currency: p.currency,
    method: p.method,
    cardBin: p.card?.iin,
    cardCountry: p.card?.international ? 'XX' : p.card ? 'IN' : undefined,
    failureReason: p.error_description,
  };
}

export { GatewayError };
