import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { Inject } from '@nestjs/common';
import { Job } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { runWithContext } from '../context/request-context';
import { DomainEvent, DomainEventName } from '../events/event-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { QUEUES } from '../queue/queues';
import { EVENT_HANDLER_METADATA } from './event-handler.decorator';

interface Registered {
  key: string; // Class.method - the idempotency identity of the consumer
  call: (event: DomainEvent) => Promise<void>;
}

/**
 * Consumes the domain-events queue and fans each event out to every
 * @OnDomainEvent handler. Each (eventId, handler) pair is recorded once, so a
 * retried job skips handlers that already succeeded (idempotent consumers).
 */
@Injectable()
export class EventDispatcher implements OnApplicationBootstrap {
  private readonly logger = new Logger(EventDispatcher.name);
  private readonly handlers = new Map<string, Registered[]>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    this.collectHandlers();
    if (!this.cfg.ENABLE_WORKERS) return;
    this.queues.worker<DomainEvent>(QUEUES.DOMAIN_EVENTS, (job) => this.process(job), { concurrency: 10 });
    this.logger.log(`Consuming domain events (${[...this.handlers.keys()].length} event types with handlers)`);
  }

  private collectHandlers(): void {
    for (const wrapper of this.discovery.getProviders()) {
      const instance = wrapper.instance as Record<string, unknown> | null;
      if (!instance || !wrapper.metatype || typeof instance !== 'object') continue;
      const proto = Object.getPrototypeOf(instance);
      for (const method of this.scanner.getAllMethodNames(proto)) {
        const names = this.reflector.get<DomainEventName[] | undefined>(EVENT_HANDLER_METADATA, proto[method]);
        if (!names) continue;
        const key = `${wrapper.metatype.name}.${method}`;
        for (const name of names) {
          const list = this.handlers.get(name) ?? [];
          list.push({ key, call: (e) => (instance[method] as (e: DomainEvent) => Promise<void>).call(instance, e) });
          this.handlers.set(name, list);
        }
      }
    }
  }

  handlersFor(name: string): string[] {
    return (this.handlers.get(name) ?? []).map((h) => h.key);
  }

  async process(job: Pick<Job<DomainEvent>, 'data'>): Promise<void> {
    const event = job.data;
    const list = this.handlers.get(event.name) ?? [];
    await runWithContext({ correlationId: event.correlationId ?? event.id }, async () => {
      for (const handler of list) {
        const done = await this.prisma.processedEvent.findUnique({
          where: { eventId_handler: { eventId: event.id, handler: handler.key } },
          select: { eventId: true },
        });
        if (done) continue; // a previous attempt already completed this handler
        try {
          await handler.call(event);
        } catch (err) {
          // Throwing makes BullMQ retry the job; handlers that already
          // completed are skipped above, so only the failed one re-runs.
          this.logger.error(`handler ${handler.key} failed for ${event.name}#${event.id}: ${(err as Error).message}`);
          throw err;
        }
        await this.prisma.processedEvent
          .create({ data: { eventId: event.id, handler: handler.key } })
          .catch((err: { code?: string }) => {
            if (err.code !== 'P2002') throw err; // concurrent duplicate run: already recorded
          });
      }
    });
  }
}
