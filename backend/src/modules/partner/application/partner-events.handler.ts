import { Injectable } from '@nestjs/common';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { PartnerNotificationsService } from './partner-notifications.service';

/** Turns domain events about a partner into bell notifications. */
@Injectable()
export class PartnerEventsHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bell: PartnerNotificationsService,
  ) {}

  @OnDomainEvent('partner.confirmation_requested')
  async onRequested(e: DomainEvent<'partner.confirmation_requested'>) {
    const req = await this.prisma.confirmationRequest.findUnique({ where: { id: e.payload.requestId }, select: { partnerId: true } });
    if (req) await this.bell.notify(req.partnerId, { kind: 'confirmation.requested', title: 'New booking to confirm', body: 'A customer booking needs your confirmation.', link: '/requests' });
  }

  @OnDomainEvent('partner.confirmation_escalated')
  async onEscalated(e: DomainEvent<'partner.confirmation_escalated'>) {
    const req = await this.prisma.confirmationRequest.findUnique({ where: { id: e.payload.requestId }, select: { partnerId: true } });
    if (req) await this.bell.notify(req.partnerId, { kind: 'confirmation.escalated', title: 'A booking is still waiting for you', body: 'Please confirm or decline it now.', link: '/requests' });
  }
}
