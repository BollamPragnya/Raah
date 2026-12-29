import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { uuid7 } from '../ids/uuid7';
import { currentCorrelationId } from '../context/request-context';
import { DomainEventCatalog, DomainEventName } from '../events/event-catalog';
import { Tx } from '../prisma/prisma.service';

export interface PublishArgs<N extends DomainEventName> {
  name: N;
  payload: DomainEventCatalog[N];
  aggregateType: string;
  aggregateId: string;
}

/**
 * Transactional outbox: events are inserted in the SAME transaction as the
 * state change, so a rollback also drops the event and a commit can never
 * lose one. The relay (OutboxRelay) publishes them afterwards.
 */
@Injectable()
export class OutboxService {
  async publish<N extends DomainEventName>(tx: Tx, args: PublishArgs<N>): Promise<string> {
    const id = uuid7();
    await tx.outboxEvent.create({
      data: {
        id,
        name: args.name,
        aggregateType: args.aggregateType,
        aggregateId: args.aggregateId,
        payload: args.payload as unknown as Prisma.InputJsonValue,
        correlationId: currentCorrelationId(),
      },
    });
    return id;
  }

  async publishMany(tx: Tx, events: Array<PublishArgs<DomainEventName>>): Promise<void> {
    for (const e of events) await this.publish(tx, e);
  }
}
