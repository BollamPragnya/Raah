import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { Job } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { DELIVERY_ATTEMPTS, NotificationsService } from './notifications.service';

@Injectable()
export class NotificationsProcessor implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.cfg.ENABLE_WORKERS) return;
    this.queues.worker<NotificationJob>(QUEUES.NOTIFICATIONS, (job) => this.process(job), { concurrency: 20 });
  }

  async process(job: Pick<Job<NotificationJob>, 'data' | 'attemptsMade' | 'opts'>): Promise<void> {
    try {
      await this.notifications.handle(job.data);
    } catch (err) {
      // Retries are done by BullMQ with exponential backoff; when they run out the message goes to the DLQ.
      if (job.data.kind === 'deliver' && job.attemptsMade + 1 >= (job.opts.attempts ?? DELIVERY_ATTEMPTS)) {
        await this.notifications.markDead(job.data.logId, (err as Error).message);
      }
      throw err;
    }
  }
}
