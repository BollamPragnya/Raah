import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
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

/**
 * In-process gateway for development and tests. It behaves like Razorpay:
 * the "checkout" callback is signed, webhooks are HMAC'd over the raw body.
 * `simulatePayment` plays the role of the customer paying at the gateway.
 */
export class MockGateway implements PaymentGateway {
  readonly name = 'mock' as const;
  private readonly orders = new Map<string, { amountPaise: number; receipt: string }>();
  private readonly payments = new Map<string, GatewayPayment>();
  private readonly links = new Map<string, 'created' | 'cancelled'>();

  constructor(private readonly secret: string) {}

  async createOrder(req: CreateGatewayOrder): Promise<GatewayOrder> {
    if (req.amountPaise <= 0) throw new GatewayError('invalid amount', false, 400);
    const id = `mock_order_${randomBytes(6).toString('hex')}`;
    this.orders.set(id, { amountPaise: req.amountPaise, receipt: req.receipt });
    return { gatewayOrderId: id, checkout: { key: 'mock', orderId: id } };
  }

  /** A payment link behaves like an order here: simulatePayment(linkId) pays it. */
  async createPaymentLink(req: CreatePaymentLink): Promise<GatewayPaymentLink> {
    if (req.amountPaise <= 0) throw new GatewayError('invalid amount', false, 400);
    const id = `plink_mock_${randomBytes(6).toString('hex')}`;
    this.orders.set(id, { amountPaise: req.amountPaise, receipt: req.referenceId });
    this.links.set(id, 'created');
    return { linkId: id, shortUrl: `https://rzp.mock/${id}` };
  }

  async cancelPaymentLink(linkId: string): Promise<void> {
    // A link of ours from before an API restart: this mock keeps links in memory, the database still has it.
    if (!this.links.has(linkId) && !linkId.startsWith('plink_mock_')) throw new GatewayError('link not found', false, 404);
    this.links.set(linkId, 'cancelled');
  }

  /** Local testing: takes back a link created before an API restart, as a real gateway would still have it. */
  remember(linkId: string, amountPaise: number, receipt: string): void {
    if (this.orders.has(linkId)) return;
    this.orders.set(linkId, { amountPaise, receipt });
    // A link cancelled since the restart stays cancelled.
    if (!this.links.has(linkId)) this.links.set(linkId, 'created');
  }

  linkStatus(linkId: string): string | undefined {
    return this.links.get(linkId);
  }

  /** Test helper: the customer pays (or fails to) at the gateway. */
  simulatePayment(gatewayOrderId: string, outcome: 'success' | 'failure' = 'success', over: Partial<GatewayPayment> = {}) {
    const order = this.orders.get(gatewayOrderId);
    if (!order) throw new Error(`unknown order ${gatewayOrderId}`);
    if (this.links.get(gatewayOrderId) === 'cancelled') throw new GatewayError('payment link cancelled', false, 400);
    const payment: GatewayPayment = {
      gatewayPaymentId: `mock_pay_${randomBytes(6).toString('hex')}`,
      gatewayOrderId,
      status: outcome === 'success' ? 'CAPTURED' : 'FAILED',
      amountPaise: order.amountPaise,
      method: 'card',
      cardBin: '411111',
      failureReason: outcome === 'failure' ? 'card declined' : undefined,
      ...over,
    };
    this.payments.set(payment.gatewayPaymentId, payment);
    return { payment, signature: this.sign(gatewayOrderId, payment.gatewayPaymentId) };
  }

  /** Builds a signed webhook delivery exactly as the gateway would send it. */
  buildWebhook(event: 'payment.captured' | 'payment.failed' | 'refund.processed' | 'refund.failed', data: { payment?: GatewayPayment; refund?: { id: string; paymentId: string; amountPaise: number } }, eventId = randomBytes(8).toString('hex')) {
    const body = Buffer.from(JSON.stringify({ event, eventId, ...data }));
    return { body, headers: { 'x-mock-signature': createHmac('sha256', this.secret).update(body).digest('hex'), 'x-mock-event-id': eventId } };
  }

  sign(orderId: string, paymentId: string): string {
    return createHmac('sha256', this.secret).update(`${orderId}|${paymentId}`).digest('hex');
  }

  verifySignature(input: VerifyPaymentInput): boolean {
    if (!input.signature) return false;
    const a = Buffer.from(this.sign(input.gatewayOrderId, input.gatewayPaymentId));
    const b = Buffer.from(input.signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async fetchPayment(input: VerifyPaymentInput): Promise<GatewayPayment> {
    const p = this.payments.get(input.gatewayPaymentId);
    if (!p) throw new GatewayError('payment not found', false, 404);
    return p;
  }

  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ParsedWebhook | undefined {
    const sig = String(headers['x-mock-signature'] ?? '');
    const expected = createHmac('sha256', this.secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(sig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;
    const body = JSON.parse(rawBody.toString('utf8')) as { event: string; eventId: string; payment?: GatewayPayment; refund?: { id: string; paymentId: string; amountPaise: number } };
    const eventId = String(headers['x-mock-event-id'] ?? body.eventId);
    switch (body.event) {
      case 'payment.captured':
        return { eventId, eventType: body.event, kind: 'PAYMENT_CAPTURED', payment: body.payment };
      case 'payment.failed':
        return { eventId, eventType: body.event, kind: 'PAYMENT_FAILED', payment: body.payment };
      case 'refund.processed':
        return { eventId, eventType: body.event, kind: 'REFUND_PROCESSED', refund: { gatewayRefundId: body.refund!.id, gatewayPaymentId: body.refund!.paymentId, amountPaise: body.refund!.amountPaise, status: 'PROCESSED' } };
      case 'refund.failed':
        return { eventId, eventType: body.event, kind: 'REFUND_FAILED', refund: { gatewayRefundId: body.refund!.id, gatewayPaymentId: body.refund!.paymentId, amountPaise: body.refund!.amountPaise, status: 'FAILED' } };
      default:
        return { eventId, eventType: body.event, kind: 'IGNORED' };
    }
  }

  async refund(req: { gatewayPaymentId: string; amountPaise: number; refundId: string }): Promise<GatewayRefundResult> {
    // Our own payments survive an API restart in the database, even though this mock forgets them.
    if (!this.payments.has(req.gatewayPaymentId) && !req.gatewayPaymentId.startsWith('mock_pay_')) throw new GatewayError('payment not found', false, 404);
    return { gatewayRefundId: `mock_rfnd_${req.refundId}`, status: 'PROCESSED' };
  }

  async fetchSettlements(): Promise<SettlementEntry[]> {
    return [...this.payments.values()]
      .filter((p) => p.status === 'CAPTURED')
      .map((p) => ({ gatewayPaymentId: p.gatewayPaymentId, gatewayOrderId: p.gatewayOrderId, type: 'PAYMENT' as const, amountPaise: p.amountPaise, feePaise: Math.round(p.amountPaise * 0.02), settlementRef: 'mock-settlement' }));
  }
}
