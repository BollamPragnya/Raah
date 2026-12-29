import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DomainEvent } from '../../../common/events/event-catalog';
import { uuid7 } from '../../../common/ids/uuid7';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { BookingFacade } from '../../booking';
import { DEFAULT_TEMPLATES } from '../domain/default-templates';
import { NotificationsService } from './notifications.service';

/** Translates domain events into customer notifications (the only place that knows which event says what). */
@Injectable()
export class NotificationsEventsHandler implements OnApplicationBootstrap {
  private readonly logger = new Logger(NotificationsEventsHandler.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly bookings: BookingFacade,
    private readonly prisma: PrismaService,
  ) {}

  /** Installs version 1 of every default template that does not exist yet. Never overwrites edits. */
  async onApplicationBootstrap(): Promise<void> {
    try {
      for (const t of DEFAULT_TEMPLATES) {
        const exists = await this.prisma.notificationTemplate.findFirst({ where: { key: t.key, channel: t.channel, locale: 'en' }, select: { id: true } });
        if (!exists) await this.prisma.notificationTemplate.create({ data: { id: uuid7(), key: t.key, channel: t.channel, locale: 'en', version: 1, subject: t.subject, body: t.body, dltTemplateId: t.dltTemplateId } });
      }
      // The owner's invitation now names the attached agreement. Only an untouched v1 is upgraded; edited templates stay as they are.
      const OLD = 'Hello {{name}},\n\nYour business account for {{businessName}} is ready. Set your password and accept the agreement here (valid for {{days}} days):\n\n{{link}}';
      const cur = await this.prisma.notificationTemplate.findFirst({ where: { key: 'tenant.invite', channel: 'EMAIL', locale: 'en', active: true }, orderBy: { version: 'desc' } });
      const next = DEFAULT_TEMPLATES.find((t) => t.key === 'tenant.invite' && t.channel === 'EMAIL');
      if (cur && next && cur.body === OLD && next.body !== OLD) {
        await this.prisma.notificationTemplate.create({ data: { id: uuid7(), key: cur.key, channel: cur.channel, locale: 'en', version: cur.version + 1, subject: next.subject, body: next.body } });
      }
    } catch (err) {
      this.logger.warn(`could not install default templates: ${(err as Error).message}`);
    }
  }

  @OnDomainEvent('user.registered')
  onRegistered(e: DomainEvent<'user.registered'>) {
    return this.notifications.notify('user.registered', e.payload.userId, {});
  }

  @OnDomainEvent('booking.confirmed')
  onConfirmed(e: DomainEvent<'booking.confirmed'>) {
    return this.notifications.notify('booking.confirmed', e.payload.userId, { ref: e.payload.ref, totalPaise: e.payload.totalPaise });
  }

  @OnDomainEvent('booking.fulfilled')
  onFulfilled(e: DomainEvent<'booking.fulfilled'>) {
    return this.notifications.notify('booking.fulfilled', e.payload.userId, { ref: e.payload.ref });
  }

  // A whole-booking cancellation is told by the cancellation note (invoicing delivery: PDF, refund timeline).
  @OnDomainEvent('booking.cancelled')
  onCancelled(e: DomainEvent<'booking.cancelled'>) {
    if (e.payload.scope === 'whole') return;
    return this.notifications.notify('booking.cancelled', e.payload.userId, { ref: e.payload.ref, refundPaise: e.payload.refundPaise, scope: e.payload.scope });
  }

  @OnDomainEvent('booking.expired')
  async onExpired(e: DomainEvent<'booking.expired'>) {
    const c = await this.bookings.contactFor(e.payload.bookingId);
    if (c) await this.notifications.notify('booking.expired', c.userId, { ref: c.ref });
  }

  @OnDomainEvent('booking.modified')
  async onModified(e: DomainEvent<'booking.modified'>) {
    const c = await this.bookings.contactFor(e.payload.bookingId);
    if (c) await this.notifications.notify('booking.modified', c.userId, { ref: c.ref, deltaPaise: e.payload.deltaPaise });
  }

  @OnDomainEvent('refund.processed')
  async onRefunded(e: DomainEvent<'refund.processed'>) {
    const c = await this.bookings.contactFor(e.payload.bookingId);
    if (c) await this.notifications.notify('refund.processed', c.userId, { ref: c.ref, amountPaise: e.payload.amountPaise });
  }

  @OnDomainEvent('wallet.credited')
  onWalletCredited(e: DomainEvent<'wallet.credited'>) {
    return this.notifications.notify('wallet.credited', e.payload.userId, { amountPaise: e.payload.amountPaise, reason: e.payload.reason.replace('_', ' ') });
  }

  @OnDomainEvent('cart.abandoned')
  onAbandoned(e: DomainEvent<'cart.abandoned'>) {
    return this.notifications.notify('cart.abandoned', e.payload.userId, {});
  }

  @OnDomainEvent('flight.status_changed')
  onFlight(e: DomainEvent<'flight.status_changed'>) {
    return this.notifications.notify('flight.status_changed', e.payload.userId, { flightKey: e.payload.flightKey, status: e.payload.status, detail: e.payload.detail ?? '' });
  }
}
