import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { BullMqEventPublisher, EVENT_PUBLISHER } from './event-publisher';
import { EventDispatcher } from './event-dispatcher';
import { OutboxRelay } from './outbox.relay';
import { OutboxService } from './outbox.service';

@Global()
@Module({
  imports: [DiscoveryModule],
  providers: [
    OutboxService,
    OutboxRelay,
    EventDispatcher,
    BullMqEventPublisher,
    { provide: EVENT_PUBLISHER, useExisting: BullMqEventPublisher },
  ],
  exports: [OutboxService, OutboxRelay, EventDispatcher],
})
export class OutboxModule {}
