import { Injectable } from '@nestjs/common';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { BookingFacade } from '../../booking';
import { LeadService } from './lead.service';

@Injectable()
export class CrmEventsHandler {
  constructor(
    private readonly leads: LeadService,
    private readonly bookings: BookingFacade,
  ) {}

  /** Routing runs after capture, so the customer's submission never waits for it (and a routing failure never fails it). */
  @OnDomainEvent('lead.created')
  async onLeadCreated(e: DomainEvent<'lead.created'>): Promise<void> {
    await this.leads.assign(e.payload.leadId);
  }

  /** A paid booking closes the customer's matching open requests as won. */
  @OnDomainEvent('booking.confirmed')
  async onBookingConfirmed(e: DomainEvent<'booking.confirmed'>): Promise<void> {
    await this.leads.onBookingConfirmed(e.payload);
  }

  /** Email and WhatsApp both failed for a booking message: an operations task so someone calls the customer. */
  @OnDomainEvent('notification.undeliverable')
  async onUndeliverable(e: DomainEvent<'notification.undeliverable'>): Promise<void> {
    const b = await this.bookings.linkBooking({ id: e.payload.bookingId });
    await this.leads.createTask({
      kind: 'MESSAGE_FAILED',
      title: `Could not deliver "${e.payload.event}" for booking ${b?.ref ?? e.payload.bookingId}`,
      notes: `Every channel failed (${e.payload.channels.join(', ')}). Call the customer and send the documents another way.`,
      bookingId: e.payload.bookingId,
      bookingRef: b?.ref,
      userId: b?.userId,
      phone: b?.contact.phone ?? undefined,
      dueAt: new Date(Date.now() + 4 * 3_600_000),
    });
  }
}
