import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { runWithContext } from '../context/request-context';
import { QueueService } from './queue.service';
import { QUEUES } from './queues';

type Handler = () => Promise<unknown>;

/**
 * Cron-style jobs (hold expiry, SLA timers, reconciliation, cleanup ...).
 * Modules register a named handler; ONE worker per process dispatches by job
 * name, so no module can accidentally swallow another module's job.
 * Schedules are Redis-backed and idempotent: N replicas -> one run per tick.
 */
@Injectable()
export class ScheduledJobs implements OnApplicationBootstrap {
  private readonly logger = new Logger(ScheduledJobs.name);
  private readonly jobs = new Map<string, { cron: string; handler: Handler }>();

  constructor(
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  register(name: string, cron: string, handler: Handler): void {
    if (this.jobs.has(name)) throw new Error(`Scheduled job "${name}" registered twice`);
    this.jobs.set(name, { cron, handler });
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.cfg.ENABLE_WORKERS || this.jobs.size === 0) return;
    for (const [name, { cron }] of this.jobs) await this.queues.schedule(QUEUES.SCHEDULED, name, cron);
    this.queues.worker(
      QUEUES.SCHEDULED,
      async (job) => {
        const entry = this.jobs.get(job.name);
        if (!entry) {
          this.logger.warn(`no handler for scheduled job ${job.name}`);
          return;
        }
        await runWithContext({ correlationId: `cron-${job.name}-${job.id}` }, () => entry.handler());
      },
      { concurrency: 2 },
    );
    this.logger.log(`Scheduled jobs: ${[...this.jobs.keys()].join(', ')}`);
  }
}
