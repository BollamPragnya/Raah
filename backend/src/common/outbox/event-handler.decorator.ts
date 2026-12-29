import { SetMetadata } from '@nestjs/common';
import { DomainEventName } from '../events/event-catalog';

export const EVENT_HANDLER_METADATA = 'domain-event-handler';

/**
 * Marks a provider method as a consumer of a domain event. Handlers run in the
 * worker, exactly once per (event, handler) thanks to the processed_events
 * table, so they must still be written to tolerate a retry after a crash.
 */
export const OnDomainEvent = (...names: DomainEventName[]) => SetMetadata(EVENT_HANDLER_METADATA, names);
