import { Injectable } from '@nestjs/common';
import { DomainEvent } from '../events/event-catalog';
import { QueueService } from '../queue/queue.service';
import { QUEUES } from '../queue/queues';

/**
 * Where the outbox relay sends events. Phase 1 = BullMQ; Phase 2 swaps in an
 * EventBridge implementation behind the same interface (versioned schemas in
 * libs/contracts, idempotent consumers).
 */
export interface EventPublisher {
  publish(event: DomainEvent): Promise<void>;
}

export const EVENT_PUBLISHER = Symbol('EVENT_PUBLISHER');

@Injectable()
export class BullMqEventPublisher implements EventPublisher {
  constructor(private readonly queues: QueueService) {}

  async publish(event: DomainEvent): Promise<void> {
    // jobId = event id: re-publishing after a relay crash is a no-op.
    await this.queues.add(QUEUES.DOMAIN_EVENTS, event.name, event, { jobId: event.id });
  }
}
