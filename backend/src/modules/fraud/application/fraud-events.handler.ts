import { Injectable } from '@nestjs/common';
import { DomainEvent } from '../../../common/events/event-catalog';
import { uuid7 } from '../../../common/ids/uuid7';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { PrismaService } from '../../../common/prisma/prisma.service';

@Injectable()
export class FraudEventsHandler {
  constructor(private readonly prisma: PrismaService) {}

  /** Repeated failures in a day look like card testing: feeds the PAYMENT_FAILURES rule. */
  @OnDomainEvent('payment.failed')
  async onPaymentFailed(event: DomainEvent<'payment.failed'>): Promise<void> {
    await this.prisma.fraudSignal.create({ data: { id: uuid7(), userId: event.payload.userId, kind: 'PAYMENT_FAILED' } });
  }
}
