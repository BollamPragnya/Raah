/**
 * Payment gateway port. Business code talks only to this interface; Razorpay,
 * Cashfree (and a mock for local work) are adapters behind it.
 * Amounts are always integer paise at this boundary; adapters convert.
 */

export type GatewayName = 'razorpay' | 'cashfree' | 'mock' | 'account';

export interface CreateGatewayOrder {
  amountPaise: number;
  currency: string;
  /** Our order id: round-trips through the gateway for correlation. */
  receipt: string;
  customer?: { id: string; phone?: string | null; email?: string | null };
  notes?: Record<string, string>;
}

/** A hosted payment page sent to the customer (SMS/email/WhatsApp) instead of opening checkout on our site. */
export interface CreatePaymentLink {
  amountPaise: number;
  currency: string;
  /** Our PaymentOrder id: comes back on the paid webhook. */
  referenceId: string;
  description: string;
  customer: { name?: string | null; phone?: string | null; email?: string | null };
  /** Let the gateway itself SMS/email the link too. */
  notify: { sms: boolean; email: boolean };
  expireBy: Date;
  notes?: Record<string, string>;
}

export interface GatewayPaymentLink {
  linkId: string;
  shortUrl: string;
}

export interface GatewayOrder {
  gatewayOrderId: string;
  /** What the client SDK needs to open checkout (key id, session id, ...). */
  checkout: Record<string, string>;
}

export interface GatewayPayment {
  gatewayPaymentId: string;
  gatewayOrderId: string;
  status: 'CAPTURED' | 'AUTHORIZED' | 'FAILED' | 'PENDING';
  /** Minor units of `currency` (paise for INR). */
  amountPaise: number;
  currency?: string;
  method?: string;
  cardBin?: string;
  cardCountry?: string;
  failureReason?: string;
}

export interface VerifyPaymentInput {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  /** Razorpay-style client signature; ignored by gateways that use server-side lookup. */
  signature?: string;
}

export type WebhookEventKind = 'PAYMENT_CAPTURED' | 'PAYMENT_FAILED' | 'REFUND_PROCESSED' | 'REFUND_FAILED' | 'IGNORED';

export interface ParsedWebhook {
  /** Stable id of the delivery; the inbox dedupes on (gateway, eventId). */
  eventId: string;
  kind: WebhookEventKind;
  eventType: string;
  payment?: GatewayPayment;
  refund?: { gatewayRefundId: string; gatewayPaymentId?: string; amountPaise: number; status: 'PROCESSED' | 'FAILED' | 'PENDING' };
}

export interface GatewayRefundResult {
  gatewayRefundId: string;
  status: 'PROCESSED' | 'PENDING';
}

export interface SettlementEntry {
  gatewayPaymentId?: string;
  gatewayOrderId?: string;
  type: 'PAYMENT' | 'REFUND';
  amountPaise: number;
  feePaise: number;
  settlementRef: string;
  settledAt?: string;
  /** Currency of amountPaise / feePaise (minor units). Missing means INR. */
  currency?: string;
  /** When the payment happened, if the report says. */
  createdAt?: string;
  /** Line number in an uploaded report. */
  row?: number;
}

export interface PaymentGateway {
  readonly name: GatewayName;
  createOrder(req: CreateGatewayOrder, signal?: AbortSignal): Promise<GatewayOrder>;
  /** Cheap, offline check of the client-supplied callback signature (where the gateway has one). */
  verifySignature(input: VerifyPaymentInput): boolean;
  /** Authoritative server-to-server fetch of the payment (and capture it if only authorised). */
  fetchPayment(input: VerifyPaymentInput, signal?: AbortSignal): Promise<GatewayPayment>;
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ParsedWebhook | undefined;
  refund(req: { gatewayPaymentId: string; gatewayOrderId: string; amountPaise: number; refundId: string; note?: string }, signal?: AbortSignal): Promise<GatewayRefundResult>;
  fetchSettlements(day: string, signal?: AbortSignal): Promise<SettlementEntry[]>;
  /** Payment Links (Razorpay, mock). Gateways without them leave these out. */
  createPaymentLink?(req: CreatePaymentLink, signal?: AbortSignal): Promise<GatewayPaymentLink>;
  cancelPaymentLink?(linkId: string, signal?: AbortSignal): Promise<void>;
}

export const PAYMENT_GATEWAYS = Symbol('PAYMENT_GATEWAYS');

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
  }
}
