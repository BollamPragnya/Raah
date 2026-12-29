import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { DomainEvent, DomainEventName } from '../events/event-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { EVENT_PUBLISHER, EventPublisher } from './event-publisher';

interface OutboxRow {
  id: string;
  name: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: unknown;
  correlation_id: string | null;
  created_at: Date;
}

/**
 * Polls the outbox and hands events to the EventPublisher. `FOR UPDATE SKIP
 * LOCKED` lets several API/worker replicas run the relay without duplicating
 * work; publisher-side dedupe (jobId) covers crash-after-publish.
 */
@Injectable()
export class OutboxRelay implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EVENT_PUBLISHER) private readonly publisher: EventPublisher,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    if (!this.cfg.ENABLE_OUTBOX_RELAY || this.cfg.SKIP_DB_CONNECT) return;
    this.timer = setInterval(() => void this.tick(), 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }

  async tick(batchSize = 100): Promise<number> {
    if (this.running || this.stopped) return 0;
    this.running = true;
    try {
      return await this.drain(batchSize);
    } catch (err) {
      this.logger.warn(`outbox relay tick failed: ${(err as Error).message}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  /** Publishes one batch; returns how many events were relayed. */
  async drain(batchSize = 100): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<OutboxRow[]>(Prisma.sql`
        SELECT id::text AS id, name, "aggregateType" AS aggregate_type, "aggregateId" AS aggregate_id,
               payload, "correlationId" AS correlation_id, "createdAt" AS created_at
        FROM outbox_events
        WHERE "publishedAt" IS NULL
        ORDER BY id
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED`);
      if (rows.length === 0) return 0;

      const published: string[] = [];
      for (const row of rows) {
        const event: DomainEvent = {
          id: row.id,
          name: row.name as DomainEventName,
          payload: row.payload as DomainEvent['payload'],
          occurredAt: row.created_at.toISOString(),
          correlationId: row.correlation_id ?? undefined,
          aggregateType: row.aggregate_type,
          aggregateId: row.aggregate_id,
        };
        try {
          await this.publisher.publish(event);
          published.push(row.id);
        } catch (err) {
          this.logger.warn(`failed to publish ${row.name}#${row.id}: ${(err as Error).message}`);
          break; // keep ordering: stop at the first failure and retry next tick
        }
      }
      if (published.length) {
        await tx.outboxEvent.updateMany({ where: { id: { in: published } }, data: { publishedAt: new Date() } });
      }
      return published.length;
    });
  }
}
