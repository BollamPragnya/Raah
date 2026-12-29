import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationChannel, NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { ProviderRegistry } from '../infrastructure/providers';
import { DELIVERY_ATTEMPTS, MessageDocument, NotificationsService } from './notifications.service';

export interface BookingMessage {
  bookingId: string;
  userId?: string;
  /** Template key, e.g. booking.advance_paid. */
  event: string;
  /** Tells apart repeats of the same event that are new messages (another payment, another reminder day). */
  occurrence?: string;
  to: { email?: string | null; phone?: string | null };
  data: Record<string, unknown>;
  documents?: MessageDocument[];
}

export interface BookingMessageResult {
  channel: NotificationChannel;
  status: 'QUEUED' | 'SKIPPED' | 'ALREADY_SENT' | 'NO_TEMPLATE';
}

/**
 * The one way a booking message goes out: notify(booking, event). Email (with the documents attached) and WhatsApp (the
 * first document by link), each logged as its own row, keyed (booking, event, channel), so a redelivered event or a
 * second click never sends twice. A channel with no provider configured yet is recorded as SKIPPED, not dropped
 * silently. Deliveries retry with backoff; if every channel fails, staff get an operations task. The log (status,
 * provider message id, delivery receipt) is the proof of what was sent and when.
 */
@Injectable()
export class BookingNotifier {
  private readonly logger = new Logger(BookingNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly providers: ProviderRegistry,
    private readonly notifications: NotificationsService,
  ) {}

  async notify(m: BookingMessage): Promise<BookingMessageResult[]> {
    const results: BookingMessageResult[] = [];
    const channels: Array<[NotificationChannel, string | null | undefined]> = [
      ['EMAIL', m.to.email],
      ['WHATSAPP', m.to.phone],
    ];
    for (const [channel, to] of channels) {
      if (!to) continue;
      const message = await this.notifications.renderFor(m.event, channel, 'en', m.data);
      if (!message) {
        results.push({ channel, status: 'NO_TEMPLATE' });
        continue;
      }
      const configured = this.providers.isConfigured(channel);
      const dedupeKey = `${m.bookingId}:${m.event}${m.occurrence ? `:${m.occurrence}` : ''}:${channel}`;
      let logId: string;
      try {
        const row = await this.prisma.notificationLog.create({
          data: {
            id: uuid7(),
            userId: m.userId,
            bookingId: m.bookingId,
            dedupeKey,
            event: m.event,
            channel,
            templateKey: m.event,
            templateVersion: message.version,
            toAddress: to,
            status: configured ? 'QUEUED' : 'SKIPPED',
            error: configured ? null : `${channel} provider not configured`,
            payload: { message, locale: 'en', documents: m.documents ?? [] } as unknown as Prisma.InputJsonValue,
          },
        });
        logId = row.id;
      } catch (err) {
        if ((err as { code?: string }).code === 'P2002') {
          results.push({ channel, status: 'ALREADY_SENT' });
          continue;
        }
        throw err;
      }
      if (!configured) {
        this.logger.log(`${m.event} for booking ${m.bookingId}: ${channel} skipped (provider not configured), logged as ${logId}`);
        results.push({ channel, status: 'SKIPPED' });
        continue;
      }
      await this.queues.add(QUEUES.NOTIFICATIONS, 'deliver', { kind: 'deliver', logId } satisfies NotificationJob, { jobId: `deliver:${logId}`, attempts: DELIVERY_ATTEMPTS, backoff: { type: 'exponential', delay: 5_000 } });
      results.push({ channel, status: 'QUEUED' });
    }
    return results;
  }

  /** Every message about a booking, newest first: the delivery evidence for disputes. */
  log(bookingId: string) {
    return this.prisma.notificationLog.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, event: true, channel: true, toAddress: true, status: true, providerMessageId: true, attempts: true, error: true, createdAt: true, updatedAt: true, receipt: true, payload: true },
    });
  }
}
