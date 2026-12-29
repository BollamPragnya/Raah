import { Logger } from '@nestjs/common';
import type { JobsOptions } from 'bullmq';
import { parseExpression } from 'cron-parser';

/** The part of a BullMQ job that processors read. */
export interface LocalJob {
  id: string;
  name: string;
  data: unknown;
  opts: JobsOptions;
  /** Failed attempts so far (BullMQ's meaning: 0 while the first attempt runs). */
  attemptsMade: number;
  timestamp: number;
}

export type LocalProcessor = (job: LocalJob) => Promise<unknown>;

interface LocalWorker {
  processor: LocalProcessor;
  concurrency: number;
  active: number;
}

interface LocalQueue {
  waiting: LocalJob[];
  delayed: LocalJob[];
  completed: LocalJob[];
  failed: LocalJob[];
  /** jobId -> job, so adding the same jobId twice is a no-op like in BullMQ. */
  byId: Map<string, LocalJob>;
  workers: LocalWorker[];
}

/** Finished jobs kept per queue (the ops fallback list reads them). */
const KEEP_FINISHED = 200;
const CRON_TIMEZONE = 'Asia/Kolkata';

/**
 * A single-process stand-in for BullMQ, used when there is no Redis (local development). Same behaviour
 * the app relies on: jobs wait until a worker is registered, retry with backoff, dedupe by jobId, and cron
 * schedules fire in IST. Nothing survives a restart; events still in the Postgres outbox are re-sent.
 */
export class LocalQueues {
  private readonly logger = new Logger('LocalQueue');
  private readonly queues = new Map<string, LocalQueue>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly cron = new Map<string, NodeJS.Timeout>();
  private readonly running = new Set<Promise<void>>();
  private seq = 0;
  private closed = false;

  add(queue: string, name: string, data: unknown, opts: JobsOptions = {}): LocalJob {
    const q = this.get(queue);
    const existing = opts.jobId === undefined ? undefined : q.byId.get(String(opts.jobId));
    if (existing) return existing;

    const job: LocalJob = {
      id: opts.jobId === undefined ? String(++this.seq) : String(opts.jobId),
      name,
      data,
      opts: { attempts: 5, backoff: { type: 'exponential', delay: 2_000 }, ...opts },
      attemptsMade: 0,
      timestamp: Date.now(),
    };
    q.byId.set(job.id, job);
    if (opts.delay && opts.delay > 0) this.defer(q, job, opts.delay);
    else this.enqueue(q, job);
    return job;
  }

  /** Repeats `name` on a cron pattern; calling again for the same queue and name replaces the schedule. */
  schedule(queue: string, name: string, pattern: string, data: unknown = {}): void {
    const key = `${queue}:${name}`;
    clearTimeout(this.cron.get(key));
    const arm = (from: number): void => {
      if (this.closed) return;
      const next = parseExpression(pattern, { tz: CRON_TIMEZONE, currentDate: new Date(from) }).next().toDate().getTime();
      const timer = setTimeout(() => {
        this.add(queue, name, data);
        // From the later of "the tick just fired" and "now": a laptop that slept must not replay every missed tick.
        arm(Math.max(next, Date.now()));
      }, Math.max(0, next - Date.now()));
      timer.unref();
      this.cron.set(key, timer);
    };
    arm(Date.now());
  }

  worker(queue: string, processor: LocalProcessor, concurrency = 1): { close(): Promise<void> } {
    const q = this.get(queue);
    const w: LocalWorker = { processor, concurrency, active: 0 };
    q.workers.push(w);
    this.pump(q);
    return { close: async () => void q.workers.splice(q.workers.indexOf(w), 1) };
  }

  getJobs(queue: string, states: string[], start = 0, end = -1): LocalJob[] {
    const q = this.get(queue);
    const all = states.flatMap((s) => (s === 'waiting' ? q.waiting : s === 'delayed' ? q.delayed : s === 'completed' ? q.completed : s === 'failed' ? q.failed : []));
    return all.slice(start, end < 0 ? undefined : end + 1);
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const t of [...this.timers, ...this.cron.values()]) clearTimeout(t);
    this.timers.clear();
    this.cron.clear();
    await Promise.allSettled([...this.running]);
  }

  private get(name: string): LocalQueue {
    let q = this.queues.get(name);
    if (!q) {
      q = { waiting: [], delayed: [], completed: [], failed: [], byId: new Map(), workers: [] };
      this.queues.set(name, q);
    }
    return q;
  }

  private enqueue(q: LocalQueue, job: LocalJob): void {
    q.waiting.push(job);
    // Let the caller's await finish before the job starts, as with a real queue.
    setImmediate(() => this.pump(q));
  }

  private defer(q: LocalQueue, job: LocalJob, ms: number): void {
    q.delayed.push(job);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      q.delayed.splice(q.delayed.indexOf(job), 1);
      this.enqueue(q, job);
    }, ms);
    timer.unref();
    this.timers.add(timer);
  }

  private pump(q: LocalQueue): void {
    if (this.closed) return;
    for (const w of q.workers) {
      while (w.active < w.concurrency && q.waiting.length > 0) {
        const job = q.waiting.shift()!;
        w.active++;
        const done = this.run(q, w, job).finally(() => {
          w.active--;
          this.running.delete(done);
          this.pump(q);
        });
        this.running.add(done);
      }
    }
  }

  private async run(q: LocalQueue, w: LocalWorker, job: LocalJob): Promise<void> {
    try {
      await w.processor(job);
      this.finish(q, q.completed, job);
    } catch (err) {
      job.attemptsMade++;
      const attempts = job.opts.attempts ?? 1;
      const message = (err as Error).message;
      if (job.attemptsMade < attempts) {
        this.logger.warn(`job ${job.name}#${job.id} failed (attempt ${job.attemptsMade}/${attempts}), retrying: ${message}`);
        this.defer(q, job, backoffMs(job));
      } else {
        this.logger.error(`job ${job.name}#${job.id} failed for good after ${job.attemptsMade} attempt(s): ${message}`);
        this.finish(q, q.failed, job);
      }
    }
  }

  private finish(q: LocalQueue, list: LocalJob[], job: LocalJob): void {
    list.push(job);
    if (list.length > KEEP_FINISHED) q.byId.delete(list.shift()!.id);
  }
}

function backoffMs(job: LocalJob): number {
  const b = job.opts.backoff;
  if (!b) return 0;
  if (typeof b === 'number') return b;
  const delay = b.delay ?? 0;
  return b.type === 'exponential' ? delay * 2 ** (job.attemptsMade - 1) : delay;
}
