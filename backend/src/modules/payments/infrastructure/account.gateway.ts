import { GatewayOrder, GatewayPayment, GatewayRefundResult, ParsedWebhook, PaymentGateway, SettlementEntry, VerifyPaymentInput } from '../domain/gateway';

/**
 * "Pay on account": a booking settled against a company's credit line instead of a card. There is no external
 * party, so orders are created and captured by us, and a refund is simply the credit being given back. It is never
 * offered at checkout (it is not in the create-order failover list); only the corporate module uses it.
 */
export class AccountGateway implements PaymentGateway {
  readonly name = 'account' as const;

  async createOrder(req: { receipt: string }): Promise<GatewayOrder> {
    return { gatewayOrderId: `acct_order_${req.receipt}`, checkout: {} };
  }

  verifySignature(): boolean {
    return false; // there is no client callback to verify: capture is internal
  }

  async fetchPayment(input: VerifyPaymentInput): Promise<GatewayPayment> {
    throw new Error(`on-account payments are captured internally (${input.gatewayOrderId})`);
  }

  parseWebhook(): ParsedWebhook | undefined {
    return undefined;
  }

  async refund(req: { refundId: string }): Promise<GatewayRefundResult> {
    return { gatewayRefundId: `acct_refund_${req.refundId}`, status: 'PROCESSED' };
  }

  async fetchSettlements(): Promise<SettlementEntry[]> {
    return [];
  }
}
