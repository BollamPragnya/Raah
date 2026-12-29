import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationChannel, NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { IdentityDirectory } from '../../identity';
import { DEFAULT_PREFERENCES, Preferences, resolveChannels } from '../domain/channels';
import { render, templateParams } from '../domain/render';
import { DeliveryAttachment, DeliveryError, ProviderRegistry } from '../infrastructure/providers';

/** A stored document sent with a message: email attaches it, WhatsApp links it (signed, 24 hours). */
export interface MessageDocument {
  bucket: string;
  key: string;
  mime: string;
  filename: string;
}

export const DELIVERY_ATTEMPTS = 5;

interface RenderedMessage {
  subject?: string;
  text: string;
  html?: string;
  templateParams?: string[];
  providerTemplateId?: string;
  version: number;
}

/**
 * One call - `notify(event, userId, data)` - fans out to channels by user
 * preference. Each channel is delivered as its own job so a failing WhatsApp
 * send never blocks the email, and retries (exponential backoff, then DLQ)
 * apply per channel.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly directory: IdentityDirectory,
    private readonly providers: ProviderRegistry,
    private readonly outbox: OutboxService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /** Public API for other modules. Cheap: just enqueues. */
  notify(event: string, userId: string, data: Record<string, unknown>) {
    const job: NotificationJob = { kind: 'event', event, userId, data };
    return this.queues.add(QUEUES.NOTIFICATIONS, event, job, { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
  }

  // -- worker entry points --------------------------------------------------

  async handle(job: NotificationJob): Promise<void> {
    switch (job.kind) {
      case 'event':
        return this.fanOut(job.event, job.userId, job.data);
      case 'direct':
        return this.sendDirect(job);
      case 'deliver':
        return this.deliver(job.logId);
    }
  }

  /** Resolves channels from preferences and reachability, renders per channel, enqueues one delivery each. */
  async fanOut(event: string, userId: string, data: Record<string, unknown>): Promise<void> {
    const contact = await this.directory.getContact(userId);
    if (!contact) return; // deleted or suspended: nobody to tell
    const [prefsRow, devices] = await Promise.all([
      this.prisma.userPreference.findUnique({ where: { userId } }),
      this.prisma.deviceToken.findMany({ where: { userId }, select: { token: true } }),
    ]);
    const prefs: Preferences = prefsRow ?? DEFAULT_PREFERENCES;
    const channels = resolveChannels(event, prefs, { email: !!contact.email, phone: !!contact.phone, devices: devices.length > 0 });

    const context = { ...data, user: { name: contact.name ?? 'there', phone: contact.phone, email: contact.email } };
    for (const channel of channels) {
      const targets = channel === 'EMAIL' ? [contact.email!] : channel === 'PUSH' ? devices.map((d) => d.token) : [contact.phone!];
      let message: RenderedMessage | undefined;
      try {
        message = await this.renderFor(event, channel, contact.locale, context);
      } catch (err) {
        this.logger.error(`cannot render ${event}/${channel}: ${(err as Error).message}`);
        continue;
      }
      if (!message) continue; // no template for this event on this channel: a deliberate gap
      for (const to of targets) await this.enqueueDelivery({ userId, event, channel, to, message, data: context });
    }
  }

  /** OTP and other pre-account messages: addressed directly, never stored with their body. */
  async sendDirect(job: Extract<NotificationJob, { kind: 'direct' }>): Promise<void> {
    const message = await this.renderFor(job.templateKey, job.channel, job.locale ?? 'en', job.data);
    if (!message) throw new DeliveryError(`No template ${job.templateKey} for ${job.channel}`, false);
    const log = await this.prisma.notificationLog.create({
      data: {
        id: uuid7(),
        userId: job.userId,
        event: job.templateKey,
        channel: job.channel,
        templateKey: job.templateKey,
        templateVersion: message.version,
        toAddress: job.to,
        status: 'QUEUED',
        payload: { redacted: true } as Prisma.InputJsonValue, // the body may contain a one-time code
      },
    });
    const attachments = await this.attachmentsFor(job.channel, job.documents ?? []);
    const authCode = job.channel === 'WHATSAPP' && job.templateKey === 'auth.otp' ? String(job.data.code ?? '') || undefined : undefined;
    await this.send(log.id, { channel: job.channel, to: job.to, message, locale: job.locale ?? 'en', attachments, authCode });
    if (job.fallbackChannel) {
      const sent = await this.prisma.notificationLog.findUnique({ where: { id: log.id }, select: { status: true } });
      if (sent?.status === 'FAILED') {
        const next: NotificationJob = { ...job, channel: job.fallbackChannel, fallbackChannel: undefined };
        await this.queues.add(QUEUES.NOTIFICATIONS, job.templateKey, next, { attempts: 3 });
      }
    }
  }

  async deliver(logId: string): Promise<void> {
    // (payload holds the rendered message; see enqueueDelivery)
    const log = await this.prisma.notificationLog.findUniqueOrThrow({ where: { id: logId } });
    if (log.status === 'SENT' || log.status === 'DELIVERED' || log.status === 'DEAD') return; // idempotent
    const payload = log.payload as unknown as { message: RenderedMessage; locale: string; documents?: MessageDocument[] };
    const attachments = await this.attachmentsFor(log.channel as NotificationChannel, payload.documents ?? []);
    await this.send(logId, { channel: log.channel as NotificationChannel, to: log.toAddress, message: payload.message, locale: payload.locale, attachments });
  }

  /** Called by the worker when a delivery job has used all its attempts. */
  async markDead(logId: string, reason: string): Promise<void> {
    const log = await this.prisma.notificationLog.update({ where: { id: logId }, data: { status: 'DEAD', error: reason.slice(0, 500) } });
    await this.queues.add(QUEUES.NOTIFICATIONS_DLQ, 'dead-letter', { logId, event: log.event, channel: log.channel, reason }, { attempts: 1 });
    await this.alertIfUndeliverable(log);
  }

  // -- templates --------------------------------------------------------------

  /** Latest active version for (key, channel, locale), falling back to English. */
  async renderFor(key: string, channel: NotificationChannel, locale: string, data: Record<string, unknown>): Promise<RenderedMessage | undefined> {
    const tpl =
      (await this.latest(key, channel, locale)) ?? (locale !== 'en' ? await this.latest(key, channel, 'en') : undefined);
    if (!tpl) return undefined;
    const html = channel === 'EMAIL';
    const text = render(tpl.body, data);
    return {
      subject: tpl.subject ? render(tpl.subject, data) : undefined,
      text,
      html: html ? render(tpl.body, data, { html: true }).replace(/\n/g, '<br>') : undefined,
      templateParams: channel === 'WHATSAPP' ? templateParams(tpl.body, data) : undefined,
      providerTemplateId: tpl.dltTemplateId ?? (channel === 'WHATSAPP' ? tpl.key.replace(/\./g, '_') : undefined),
      version: tpl.version,
    };
  }

  private latest(key: string, channel: string, locale: string) {
    return this.prisma.notificationTemplate.findFirst({ where: { key, channel, locale, active: true }, orderBy: { version: 'desc' } });
  }

  // -- internals ----------------------------------------------------------------

  private async enqueueDelivery(args: { userId: string; event: string; channel: NotificationChannel; to: string; message: RenderedMessage; data: Record<string, unknown> }): Promise<void> {
    const log = await this.prisma.notificationLog.create({
      data: {
        id: uuid7(),
        userId: args.userId,
        event: args.event,
        channel: args.channel,
        templateKey: args.event,
        templateVersion: args.message.version,
        toAddress: args.to,
        payload: { message: args.message, locale: 'en' } as unknown as Prisma.InputJsonValue,
      },
    });
    const job: NotificationJob = { kind: 'deliver', logId: log.id };
    await this.queues.add(QUEUES.NOTIFICATIONS, 'deliver', job, {
      jobId: `deliver:${log.id}`,
      attempts: DELIVERY_ATTEMPTS,
      backoff: { type: 'exponential', delay: 5_000 },
    });
  }

  /** Email gets the file contents; WhatsApp a 24-hour signed link (Meta downloads it). */
  private async attachmentsFor(channel: NotificationChannel, docs: MessageDocument[]): Promise<DeliveryAttachment[] | undefined> {
    if (!docs.length || (channel !== 'EMAIL' && channel !== 'WHATSAPP')) return undefined;
    const out: DeliveryAttachment[] = [];
    for (const d of docs) {
      const bucket = d.bucket as 'public' | 'private';
      if (channel === 'EMAIL') out.push({ filename: d.filename, mime: d.mime, content: await this.storage.get({ bucket, key: d.key }) });
      else out.push({ filename: d.filename, mime: d.mime, url: await this.storage.presignGet({ bucket, key: d.key, expiresSeconds: 24 * 3600, downloadName: d.filename }) });
    }
    return out;
  }

  /** Every channel of a booking message ended in failure: staff must reach the customer another way. */
  private async alertIfUndeliverable(log: { bookingId: string | null; dedupeKey: string | null; event: string }): Promise<void> {
    if (!log.bookingId || !log.dedupeKey) return;
    const prefix = log.dedupeKey.slice(0, log.dedupeKey.lastIndexOf(':') + 1);
    const siblings = await this.prisma.notificationLog.findMany({ where: { dedupeKey: { startsWith: prefix } }, select: { status: true, channel: true } });
    if (siblings.some((x) => ['QUEUED', 'SENT', 'DELIVERED'].includes(x.status))) return;
    if (!siblings.some((x) => x.status === 'FAILED' || x.status === 'DEAD')) return;
    await this.prisma.inTransaction((tx) =>
      this.outbox.publish(tx, { name: 'notification.undeliverable', payload: { bookingId: log.bookingId!, event: log.event, channels: siblings.map((x) => x.channel) }, aggregateType: 'booking', aggregateId: log.bookingId! }),
    );
  }

  private async send(logId: string, args: { channel: NotificationChannel; to: string; message: RenderedMessage; locale: string; attachments?: DeliveryAttachment[]; authCode?: string }): Promise<void> {
    const provider = this.providers.for(args.channel);
    await this.prisma.notificationLog.update({ where: { id: logId }, data: { attempts: { increment: 1 } } });
    try {
      const res = await provider.send({
        channel: args.channel,
        to: args.to,
        subject: args.message.subject,
        text: args.message.text,
        html: args.message.html,
        providerTemplateId: args.message.providerTemplateId,
        templateParams: args.message.templateParams,
        locale: args.locale,
        logId,
        attachments: args.attachments,
        authCode: args.authCode,
      });
      await this.prisma.notificationLog.update({
        where: { id: logId },
        data: { status: 'SENT', providerMessageId: res.providerMessageId, receipt: (res.receipt ?? undefined) as Prisma.InputJsonValue | undefined, error: null },
      });
    } catch (err) {
      const retryable = !(err instanceof DeliveryError) || err.retryable;
      const failed = await this.prisma.notificationLog.update({ where: { id: logId }, data: { status: retryable ? 'QUEUED' : 'FAILED', error: (err as Error).message.slice(0, 500) } });
      if (!retryable) {
        await this.alertIfUndeliverable(failed);
        if (args.channel === 'PUSH' && err instanceof DeliveryError && err.deadRecipient) await this.prisma.deviceToken.deleteMany({ where: { token: args.to } }); // FCM says the token is gone
        return; // permanent: retrying cannot help
      }
      throw err;
    }
  }

  // -- preferences & devices ------------------------------------------------------

  async getPreferences(userId: string): Promise<Preferences> {
    const p = await this.prisma.userPreference.findUnique({ where: { userId } });
    return p ? { email: p.email, sms: p.sms, push: p.push, whatsapp: p.whatsapp, marketing: p.marketing } : DEFAULT_PREFERENCES;
  }

  async setPreferences(userId: string, patch: Partial<Preferences>): Promise<Preferences> {
    const row = await this.prisma.userPreference.upsert({ where: { userId }, create: { userId, ...patch }, update: patch });
    return { email: row.email, sms: row.sms, push: row.push, whatsapp: row.whatsapp, marketing: row.marketing };
  }

  async registerDevice(userId: string, token: string, platform: string): Promise<void> {
    await this.prisma.deviceToken.upsert({ where: { token }, create: { id: uuid7(), userId, token, platform }, update: { userId, platform } });
  }

  async removeDevice(userId: string, token: string): Promise<void> {
    await this.prisma.deviceToken.deleteMany({ where: { userId, token } });
  }

  // -- support view -----------------------------------------------------------------

  async logsForUser(userId: string, limit = 50) {
    return this.prisma.notificationLog.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, event: true, channel: true, status: true, toAddress: true, providerMessageId: true, attempts: true, error: true, receipt: true, createdAt: true },
    });
  }

  /** Delivery receipts (SES via SNS) update the log by provider message id. */
  async applyReceipt(providerMessageId: string, status: 'DELIVERED' | 'FAILED', receipt: Record<string, unknown>): Promise<boolean> {
    const { count } = await this.prisma.notificationLog.updateMany({
      where: { providerMessageId, status: { not: 'DEAD' } },
      data: { status, receipt: receipt as Prisma.InputJsonValue, ...(status === 'FAILED' ? { error: String(receipt.reason ?? 'bounced') } : {}) },
    });
    return count > 0;
  }

  async requireTemplateVariables(body: string, sample: Record<string, unknown>): Promise<void> {
    try {
      render(body, sample);
    } catch (err) {
      throw new AppError('VALIDATION_FAILED', (err as Error).message);
    }
  }
}
