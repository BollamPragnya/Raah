import { PaymentLinkService } from './payment-link.service';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { NotificationJob } from '../../../common/queue/jobs';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { BookingFacade } from '../../booking';
import { dueReminder } from '../domain/payment-plan';
import { GatewayRegistry } from '../infrastructure/gateway-registry';
import { PaymentService } from './payment.service';
import { ReconciliationService } from './reconciliation.service';
import { RefundService } from './refund.service';
import { WebhookService } from './webhook.service';

/** Scheduled money jobs: inbox/refund retries, order expiry, nightly reconciliation, balance reminders. */
@Injectable()
export class PaymentsJobsService implements OnModuleInit {
  private readonly logger = new Logger(PaymentsJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly payments: PaymentService,
    private readonly refunds: RefundService,
    private readonly webhooks: WebhookService,
    private readonly reconciliation: ReconciliationService,
    private readonly bookings: BookingFacade,
    private readonly queues: QueueService,
    private readonly scheduled: ScheduledJobs,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly links: PaymentLinkService,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('payments.process-inbox', '* * * * *', () => this.webhooks.retryFailed());
    this.scheduled.register('payments.retry-refunds', '*/5 * * * *', () => this.refunds.retryPending());
    this.scheduled.register('payments.expire-orders', '*/10 * * * *', () => this.payments.expireStaleOrders());
    this.scheduled.register('payments.reconcile', '0 4 * * *', () => this.reconcileAll());
    this.scheduled.register('payments.balance-reminders', '0 9 * * *', () => this.sendBalanceReminders());
  }

  /** Yesterday's settlement report per gateway. Mismatches are flagged to finance. */
  async reconcileAll(now = new Date()): Promise<number> {
    const day = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
    let runs = 0;
    for (const gw of this.gateways.all()) {
      if (gw.name === 'mock') continue;
      try {
        await this.reconcileDay(gw.name, day);
        runs++;
      } catch (err) {
        this.logger.error(`reconciliation of ${gw.name} for ${day} failed: ${(err as Error).message}`);
      }
    }
    return runs;
  }

  reconcileDay(gatewayName: string, day: string) {
    return this.reconciliation.reconcileDay(gatewayName, day);
  }

  /** T-14 / T-7 / T-3 days before the balance is due. Each marker is sent once. */
  async sendBalanceReminders(now = new Date()): Promise<number> {
    const schedules = await this.prisma.paymentSchedule.findMany({
      where: { status: 'ACTIVE', balanceDueAt: { gte: new Date(now.getTime() - 3 * 86_400_000) } },
      take: 1000,
    });
    let sent = 0;
    for (const s of schedules) {
      const marker = dueReminder(s.balanceDueAt, s.remindersSent, now);
      if (marker === undefined) continue;
      const contact = await this.bookings.contactFor(s.bookingId);
      if (!contact) continue;
      // Claim the marker first so a crash or a second worker can't double-send.
      const { count } = await this.prisma.paymentSchedule.updateMany({
        where: { id: s.id, NOT: { remindersSent: { has: marker } } },
        data: { remindersSent: { push: marker } },
      });
      if (count !== 1) continue;
      // Consultant bookings: make sure a balance payment link is out (its own message carries the link).
      await this.links.ensureBalanceLink(s.bookingId).catch((e: Error) => this.logger.warn(`balance link for ${contact.ref} not sent: ${e.message}`));
      const job: NotificationJob = {
        kind: 'event',
        event: 'payment.balance_due',
        userId: contact.userId,
        data: { ref: contact.ref, balanceRupees: Math.round(s.balancePaise / 100), dueDate: s.balanceDueAt.toISOString().slice(0, 10), daysLeft: marker },
      };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'payment.balance_due', job);
      sent++;
    }
    return sent;
  }
}
