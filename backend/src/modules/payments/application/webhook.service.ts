import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { ParsedWebhook } from '../domain/gateway';
import { GatewayRegistry } from '../infrastructure/gateway-registry';
import { PaymentService } from './payment.service';
import { RefundService } from './refund.service';

/** Another module that owns payments of its own (for example commercial fees). Returns true when it recognised the event. */
export interface WebhookSink {
  handle(gateway: string, event: ParsedWebhook): Promise<boolean>;
}

/**
 * Webhook intake: verify the signature over the RAW body, park the event in
 * the inbox (unique per gateway+eventId => exactly-once), process it, and
 * always answer 2xx for authentic deliveries so the gateway stops retrying.
 * Anything that failed to process is retried from the inbox by a sweeper.
 */
@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly payments: PaymentService,
    private readonly refunds: RefundService,
  ) {}

  private readonly sinks: WebhookSink[] = [];

  /** Other modules register here so their gateway payments settle through the same signed, de-duplicated inbox. */
  registerSink(sink: WebhookSink): void {
    if (!this.sinks.includes(sink)) this.sinks.push(sink);
  }

  private async sunk(gateway: string, e: ParsedWebhook): Promise<boolean> {
    for (const s of this.sinks) if (await s.handle(gateway, e)) return true;
    return false;
  }

  async receive(gatewayName: string, rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<{ received: true; duplicate?: boolean }> {
    const gateway = this.gateways.get(gatewayName);
    const parsed = gateway.parseWebhook(rawBody, headers);
    if (!parsed) {
      // Logged, never stored or acted on: anyone can post to this URL.
      this.logger.warn(`${gatewayName} webhook rejected: invalid signature (${rawBody.length} bytes)`);
      throw new AppError('PAY_SIGNATURE_INVALID', 'Webhook signature could not be verified');
    }

    let inboxId: string;
    try {
      const row = await this.prisma.webhookInbox.create({
        data: { id: uuid7(), gateway: gatewayName, eventId: parsed.eventId, eventType: parsed.eventType, signatureValid: true, payload: parsed as unknown as Prisma.InputJsonValue },
      });
      inboxId = row.id;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') return { received: true, duplicate: true };
      throw err;
    }

    await this.process(inboxId).catch((e) => this.logger.warn(`inbox ${inboxId} will be retried: ${e.message}`));
    return { received: true };
  }

  /** Runs one inbox row. Idempotent: processed rows are skipped, downstream handlers are idempotent too. */
  async process(inboxId: string): Promise<void> {
    const row = await this.prisma.webhookInbox.findUniqueOrThrow({ where: { id: inboxId } });
    if (row.processedAt) return;
    const parsed = row.payload as unknown as ParsedWebhook;
    try {
      await this.dispatch(row.gateway, parsed);
      await this.prisma.webhookInbox.update({ where: { id: inboxId }, data: { processedAt: new Date(), error: null } });
    } catch (err) {
      await this.prisma.webhookInbox.update({ where: { id: inboxId }, data: { error: (err as Error).message.slice(0, 500) } });
      throw err;
    }
  }

  /** Sweeper: authentic events that failed on first delivery. */
  async retryFailed(now = new Date(), limit = 50): Promise<number> {
    const rows = await this.prisma.webhookInbox.findMany({
      where: { processedAt: null, receivedAt: { lt: new Date(now.getTime() - 30_000), gt: new Date(now.getTime() - 3 * 24 * 3600_000) } },
      orderBy: { receivedAt: 'asc' },
      take: limit,
    });
    let done = 0;
    for (const r of rows) {
      try {
        await this.process(r.id);
        done++;
      } catch {
        /* stays in the inbox with its error for the next sweep */
      }
    }
    return done;
  }

  private async dispatch(gateway: string, e: ParsedWebhook): Promise<void> {
    switch (e.kind) {
      case 'PAYMENT_CAPTURED':
      case 'PAYMENT_FAILED': {
        const p = e.payment;
        if (!p) return;
        const order = await this.prisma.paymentOrder.findUnique({ where: { gateway_gatewayOrderId: { gateway, gatewayOrderId: p.gatewayOrderId } } });
        if (!order) {
          if (await this.sunk(gateway, e)) return;
          // Not ours (another environment sharing the gateway account) - do not retry forever.
          this.logger.warn(`webhook for unknown ${gateway} order ${p.gatewayOrderId}`);
          return;
        }
        if (e.kind === 'PAYMENT_CAPTURED') await this.payments.capture(order.id, p);
        else await this.payments.recordFailure(order.id, p);
        return;
      }
      case 'REFUND_PROCESSED':
      case 'REFUND_FAILED':
        if (e.refund && (await this.sunk(gateway, e))) return;
        if (e.refund) await this.refunds.onGatewayRefund(e.refund.gatewayRefundId, e.refund.status, e.kind === 'REFUND_FAILED' ? 'gateway reported failure' : undefined);
        return;
      case 'IGNORED':
        return;
    }
  }
}
