/* eslint-disable @typescript-eslint/no-explicit-any */
// Boots the REAL application (all modules, real PostgreSQL) with only the
// infrastructure that needs servers replaced: Redis, BullMQ and the event bus
// transport. Events are delivered in-process so whole flows can be asserted.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:54329/anytymfly?schema=public';
process.env.ENABLE_OUTBOX_RELAY = 'false';
process.env.ENABLE_WORKERS = 'false';
process.env.OTP_DEV_ECHO = 'true';
process.env.PAYMENT_PRIMARY_GATEWAY = 'mock';
process.env.LOG_LEVEL = 'silent';
// Documents and vouchers go to a throw-away folder instead of S3.
process.env.STORAGE_DRIVER ??= 'local';
process.env.LOCAL_STORAGE_DIR ??= require('node:path').join(require('node:os').tmpdir(), 'anytymfly-test-storage');
// Demo mode loads backend/.env first. Respect its supplier selection; tests
// without configured suppliers still use Duffel as their default.

import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { Test } from '@nestjs/testing';
import { CacheService } from '../common/cache/cache.service';
import { DomainEvent } from '../common/events/event-catalog';
import { EventDispatcher } from '../common/outbox/event-dispatcher';
import { EVENT_PUBLISHER } from '../common/outbox/event-publisher';
import { OutboxRelay } from '../common/outbox/outbox.relay';
import { PrismaService } from '../common/prisma/prisma.service';
import { QueueService } from '../common/queue/queue.service';
import { SlidingWindowLimiter } from '../common/rate-limit/sliding-window.limiter';
import { RedisService } from '../common/redis/redis.service';
import { OfferCounters } from '../modules/offers/infrastructure/offer-counters';
import { FakeRedis } from './integration-env';

export interface QueuedJob {
  queue: string;
  name: string;
  data: any;
}

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  jobs: QueuedJob[];
  /** Relays the outbox and runs every handler until the system is quiet. */
  drain(): Promise<number>;
  close(): Promise<void>;
}

class InMemoryCounters {
  private readonly counts = new Map<string, number>();
  async take(key: string, limit: number, seed: number) {
    const cur = this.counts.get(key) ?? seed;
    if (cur + 1 > limit) return false;
    this.counts.set(key, cur + 1);
    return true;
  }
  async giveBack(key: string) {
    this.counts.set(key, Math.max(0, (this.counts.get(key) ?? 0) - 1));
  }
  async used(key: string) {
    return this.counts.get(key);
  }
}

/** `cors`: let browsers call the API directly (the demo server; uploads go straight to storage). Must be set before init. */
export async function createTestApp(opts: { cors?: CorsOptions } = {}): Promise<TestApp> {
  const { AppModule } = await import('../app.module');
  const jobs: QueuedJob[] = [];
  let dispatcher: EventDispatcher;

  const fakeQueues = {
    add: async (queue: string, name: string, data: any) => {
      jobs.push({ queue, name, data });
      return { id: String(jobs.length) };
    },
    schedule: async () => undefined,
    worker: () => undefined,
    queue: () => ({ getJobs: async () => [], add: async () => undefined, upsertJobScheduler: async () => undefined }),
    events: () => undefined,
  };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(RedisService)
    .useValue(new FakeRedis())
    .overrideProvider(CacheService)
    .useValue({
      wrap: async (_k: string, _o: unknown, loader: () => Promise<unknown>) => loader(),
      get: async () => undefined,
      set: async () => undefined,
      invalidateTags: async () => 0,
      del: async () => undefined,
    })
    .overrideProvider(SlidingWindowLimiter)
    .useValue({ hit: async () => ({ allowed: true, remaining: 99, retryAfterSeconds: 0 }) })
    .overrideProvider(OfferCounters)
    .useValue(new InMemoryCounters())
    .overrideProvider(QueueService)
    .useValue(fakeQueues)
    .overrideProvider(EVENT_PUBLISHER)
    .useValue({
      publish: async (event: DomainEvent) => {
        // Same contract as BullMQ delivery: the job carries the event; handlers run idempotently.
        await dispatcher.process({ data: event });
      },
    })
    .compile();

  const app = moduleRef.createNestApplication({ rawBody: true, logger: process.env.TEST_LOGGER ? ['error', 'warn'] : false });
  app.setGlobalPrefix('api/v1');
  if (opts.cors) app.enableCors(opts.cors);
  await app.init();
  dispatcher = app.get(EventDispatcher);
  const relay = app.get(OutboxRelay);
  const prisma = app.get(PrismaService);

  return {
    app,
    prisma,
    jobs,
    async drain() {
      let total = 0;
      for (let i = 0; i < 20; i++) {
        const n = await relay.drain(200);
        total += n;
        if (n === 0) break;
      }
      return total;
    },
    close: () => app.close(),
  };
}

export { ValidationPipe };
