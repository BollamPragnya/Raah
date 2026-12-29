import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Job, JobsOptions, Queue, QueueEvents, Worker, WorkerOptions, Processor } from 'bullmq';
import type Redis from 'ioredis';
import { RedisService } from '../redis/redis.service';
import { LocalQueues } from './local-queue';
import { QueueName } from './queues';

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 2_000 },
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

/**
 * Thin owner of BullMQ queues/workers so modules never construct their own
 * Redis connections. Producers (API) and consumers (worker process) share it.
 *
 * Without Redis (REDIS_URL unset, local development) the same calls run on an in-process LocalQueues instead.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly queues = new Map<string, Queue>();
  private readonly workers: Worker[] = [];
  private connection?: Redis;
  /** Set instead of BullMQ when there is no Redis. */
  private readonly local?: LocalQueues;

  constructor(private readonly redis: RedisService) {
    if (redis.inMemory) this.local = new LocalQueues();
  }

  private getConnection(): Redis {
    // BullMQ requires maxRetriesPerRequest: null on its connections.
    this.connection ??= this.redis.duplicateForBlocking();
    return this.connection;
  }

  queue(name: QueueName): Queue {
    if (this.local) return this.localQueue(this.local, name);
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, { connection: this.getConnection(), defaultJobOptions: DEFAULT_JOB_OPTIONS });
      q.on('error', (err) => this.logger.warn(`queue ${name}: ${err.message}`));
      this.queues.set(name, q);
    }
    return q;
  }

  add<T extends object>(name: QueueName, jobName: string, data: T, opts: JobsOptions = {}): Promise<Job> {
    // BullMQ rejects custom job ids containing ":" (unless they have exactly three parts), which would 500 every caller.
    if (opts.jobId?.includes(':')) opts = { ...opts, jobId: opts.jobId.replaceAll(':', '-') };
    if (this.local) return Promise.resolve(this.local.add(name, jobName, data, opts) as unknown as Job);
    return this.queue(name).add(jobName, data, opts);
  }

  /** Cron-style repeatable job (idempotent: same jobId replaces the schedule). */
  async schedule(name: QueueName, jobName: string, cron: string, data: object = {}) {
    if (this.local) return this.local.schedule(name, jobName, cron, data);
    await this.queue(name).upsertJobScheduler(jobName, { pattern: cron, tz: 'Asia/Kolkata' }, { name: jobName, data });
  }

  worker<T = unknown>(name: QueueName, processor: Processor<T>, opts: Partial<WorkerOptions> = {}): Worker<T> {
    if (this.local) {
      return this.local.worker(name, (job) => processor(job as unknown as Job<T>), opts.concurrency ?? 5) as unknown as Worker<T>;
    }
    const w = new Worker<T>(name, processor, { connection: this.getConnection(), concurrency: 5, ...opts });
    w.on('failed', (job, err) =>
      this.logger.error(`job ${name}/${job?.name}#${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`),
    );
    w.on('error', (err) => this.logger.warn(`worker ${name}: ${err.message}`));
    this.workers.push(w);
    return w;
  }

  events(name: QueueName): QueueEvents {
    if (this.local) throw new Error('Queue events need a Redis server: set REDIS_URL');
    return new QueueEvents(name, { connection: this.getConnection() });
  }

  /** The slice of BullMQ's Queue that callers use (adding jobs and listing them), backed by LocalQueues. */
  private localQueue(local: LocalQueues, name: QueueName): Queue {
    return {
      add: (jobName: string, data: unknown, opts?: JobsOptions) => Promise.resolve(local.add(name, jobName, data, opts)),
      getJobs: (states: string[], start?: number, end?: number) => Promise.resolve(local.getJobs(name, states, start, end)),
    } as unknown as Queue;
  }

  async onModuleDestroy(): Promise<void> {
    await this.local?.close();
    await Promise.allSettled(this.workers.map((w) => w.close()));
    await Promise.allSettled([...this.queues.values()].map((q) => q.close()));
    await this.connection?.quit().catch(() => undefined);
  }
}
