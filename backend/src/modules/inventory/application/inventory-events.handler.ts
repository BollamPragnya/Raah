import { Injectable, OnModuleInit } from '@nestjs/common';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { InventoryService } from './inventory.service';

@Injectable()
export class InventoryEventsHandler implements OnModuleInit {
  constructor(
    private readonly inventory: InventoryService,
    private readonly scheduled: ScheduledJobs,
  ) {}

  onModuleInit(): void {
    // Safety net behind the Redis TTL key: DB truth decides when a hold lapses.
    this.scheduled.register('inventory.expire-holds', '* * * * *', () => this.inventory.expireDueHolds());
    this.scheduled.register('inventory.consistency', '30 2 * * *', () => this.inventory.checkConsistency());
  }
}
