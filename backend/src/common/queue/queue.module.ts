import { Global, Module } from '@nestjs/common';
import { QueueService } from './queue.service';
import { ScheduledJobs } from './scheduled-jobs';

@Global()
@Module({ providers: [QueueService, ScheduledJobs], exports: [QueueService, ScheduledJobs] })
export class QueueModule {}
