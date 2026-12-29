import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  CreateGatewayOrder,
  GatewayOrder,
  GatewayPayment,
  GatewayRefundResult,
  ParsedWebhook,
  PaymentGateway,
  SettlementEntry,
  VerifyPaymentInput,
} from '../domain/gateway';
import { jsonRequest, paiseToRupees, rupeesToPaise } from './gateway-http';

interface CfPayment {
  cf_payment_id: string | number;
  order_id?: string;
  payment_status: 'SUCCESS' | 'FAILED' | 'PENDING' | 'NOT_ATTEMPTED' | 'USER_DROPPED' | 'CANCELLED' | 'VOID';
  payment_amount: number;
  payment_group?: string;
  payment_method?: { card?: { card_bin?: string; card_country?: string; card_network?: string } };
  error_details?: { error_description?: string };
}

/** Cashfree PG (API version 2023-08-01). Amounts are rupees with 2 decimals on their API. */
export class CashfreeGateway implements PaymentGateway {
  readonly name = 'cashfree' as const;
  private readonly base: string;

  constructor(
    private readonly appId: string,
    private readonly secret: string,
    env: 'sandbox' | 'production',
  ) {
    this.base = env === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
  }

  private get headers(): Record<string, string> {
    return { 'x-client-id': this.appId, 'x-client-secret': this.secret, 'x-api-version': '2023-08-01' };
  }

  async createOrder(req: CreateGatewayOrder, signal?: AbortSignal): Promise<GatewayOrder> {
    const order = await jsonRequest<{ order_id: string; payment_session_id: string }>({
      method: 'POST',
      url: `${this.base}/orders`,
      headers: this.headers,
      body: {
        order_id: req.receipt,
        order_amount: Number(paiseToRupees(req.amountPaise)),
        order_currency: req.currency,
        customer_details: {
          customer_id: req.customer?.id ?? 'guest',
          customer_phone: (req.customer?.phone ?? '').replace(/\D/g, '').slice(-10) || '9999999999',
          customer_email: req.customer?.email ?? undefined,
        },
        order_note: 'Raah booking',
        order_tags: req.notes,
      },
      signal,
    });
    return { gatewayOrderId: order.order_id, checkout: { paymentSessionId: order.payment_session_id } };
  }

  /** Cashfree has no client-side signature: the server asks Cashfree (see fetchPayment). */
  verifySignature(_input: VerifyPaymentInput): boolean {
    return true;
  }

  async fetchPayment(input: VerifyPaymentInput, signal?: AbortSignal): Promise<GatewayPayment> {
    const list = await jsonRequest<CfPayment[]>({ method: 'GET', url: `${this.base}/orders/${input.gatewayOrderId}/payments`, headers: this.headers, signal });
    const p = list.find((x) => String(x.cf_payment_id) === input.gatewayPaymentId) ?? list.find((x) => x.payment_status === 'SUCCESS');
    if (!p) return { gatewayPaymentId: input.gatewayPaymentId, gatewayOrderId: input.gatewayOrderId, status: 'PENDING', amountPaise: 0 };
    return toPayment(p, input.gatewayOrderId);
  }

  /** x-webhook-signature = base64(HMAC_SHA256(x-webhook-timestamp + rawBody, secret)). */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ParsedWebhook | undefined {
    const signature = String(headers['x-webhook-signature'] ?? '');
    const timestamp = String(headers['x-webhook-timestamp'] ?? '');
    if (!signature || !timestamp) return undefined;
    const expected = createHmac('sha256', this.secret).update(timestamp + rawBody.toString('utf8')).digest('base64');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;

    const body = JSON.parse(rawBody.toString('utf8')) as {
      type: string;
      event_time?: string;
      data: { order?: { order_id: string }; payment?: CfPayment; refund?: { cf_refund_id: string | number; cf_payment_id?: string | number; refund_amount: number; refund_status: string } };
    };
    const ref = body.data.payment?.cf_payment_id ?? body.data.refund?.cf_refund_id ?? 'x';
    const eventId = `${body.type}:${ref}:${body.event_time ?? timestamp}`;
    const orderId = body.data.order?.order_id ?? body.data.payment?.order_id ?? '';

    switch (body.type) {
      case 'PAYMENT_SUCCESS_WEBHOOK':
        return { eventId, eventType: body.type, kind: 'PAYMENT_CAPTURED', payment: toPayment(body.data.payment!, orderId) };
      case 'PAYMENT_FAILED_WEBHOOK':
        return { eventId, eventType: body.type, kind: 'PAYMENT_FAILED', payment: toPayment(body.data.payment!, orderId) };
      case 'PAYMENT_USER_DROPPED_WEBHOOK':
        // The customer closed the window: not a failure (it would count towards ending the checkout), and they may pay again.
        return { eventId, eventType: body.type, kind: 'IGNORED' };
      case 'REFUND_STATUS_WEBHOOK': {
        const r = body.data.refund!;
        const status = r.refund_status === 'SUCCESS' ? 'PROCESSED' : r.refund_status === 'PENDING' || r.refund_status === 'ONHOLD' ? 'PENDING' : 'FAILED';
        return {
          eventId,
          eventType: body.type,
          kind: status === 'PROCESSED' ? 'REFUND_PROCESSED' : status === 'FAILED' ? 'REFUND_FAILED' : 'IGNORED',
          refund: { gatewayRefundId: String(r.cf_refund_id), gatewayPaymentId: r.cf_payment_id ? String(r.cf_payment_id) : undefined, amountPaise: rupeesToPaise(r.refund_amount), status },
        };
      }
      default:
        return { eventId, eventType: body.type, kind: 'IGNORED' };
    }
  }

  async refund(req: { gatewayOrderId: string; amountPaise: number; refundId: string; note?: string }, signal?: AbortSignal): Promise<GatewayRefundResult> {
    const r = await jsonRequest<{ cf_refund_id: string | number; refund_status: string }>({
      method: 'POST',
      url: `${this.base}/orders/${req.gatewayOrderId}/refunds`,
      headers: { ...this.headers, 'x-idempotency-key': req.refundId },
      body: { refund_amount: Number(paiseToRupees(req.amountPaise)), refund_id: req.refundId.replace(/-/g, '').slice(0, 40), refund_note: req.note?.slice(0, 100) },
      signal,
    });
    return { gatewayRefundId: String(r.cf_refund_id), status: r.refund_status === 'SUCCESS' ? 'PROCESSED' : 'PENDING' };
  }

  async fetchSettlements(day: string, signal?: AbortSignal): Promise<SettlementEntry[]> {
    const out: SettlementEntry[] = [];
    let cursor: string | undefined;
    do {
      const page = await jsonRequest<{ cursor?: string; data: Array<{ cf_payment_id?: string | number; order_id?: string; event_type: string; event_amount: number; event_settlement_amount?: number; cf_settlement_id?: string | number; settlement_date?: string }> }>({
        method: 'POST',
        url: `${this.base}/settlements/recon`,
        headers: this.headers,
        body: { pagination: { limit: 100, cursor }, filters: { start_date: `${day}T00:00:00Z`, end_date: `${day}T23:59:59Z` } },
        signal,
      });
      for (const e of page.data) {
        const gross = rupeesToPaise(e.event_amount);
        out.push({
          gatewayPaymentId: e.cf_payment_id ? String(e.cf_payment_id) : undefined,
          gatewayOrderId: e.order_id,
          type: /refund/i.test(e.event_type) ? 'REFUND' : 'PAYMENT',
          amountPaise: gross,
          feePaise: e.event_settlement_amount !== undefined ? gross - rupeesToPaise(e.event_settlement_amount) : 0,
          settlementRef: String(e.cf_settlement_id ?? 'unsettled'),
          settledAt: e.settlement_date,
        });
      }
      cursor = page.cursor ?? undefined;
    } while (cursor);
    return out;
  }
}

function toPayment(p: CfPayment, orderId: string): GatewayPayment {
  const status = p.payment_status === 'SUCCESS' ? 'CAPTURED' : p.payment_status === 'PENDING' ? 'PENDING' : 'FAILED';
  const card = p.payment_method?.card;
  return {
    gatewayPaymentId: String(p.cf_payment_id),
    gatewayOrderId: orderId,
    status,
    amountPaise: rupeesToPaise(p.payment_amount),
    method: p.payment_group,
    cardBin: card?.card_bin,
    cardCountry: card?.card_country,
    failureReason: p.error_details?.error_description,
  };
}
