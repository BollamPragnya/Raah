import { Injectable, OnModuleInit } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { BookingFacade } from '../../booking';
import { IdentityDirectory } from '../../identity';
import { slaDueAt, slaState, SLA_HOURS, suggestPriority, TicketPriority } from '../domain/sla';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ticketNumber = (): string => `TKT-${String(new Date().getUTCFullYear()).slice(-2)}-${Array.from({ length: 6 }, () => ALPHABET[randomInt(32)]).join('')}`;

@Injectable()
export class SupportService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly directory: IdentityDirectory,
    private readonly policy: PolicyService,
    private readonly outbox: OutboxService,
    private readonly queues: QueueService,
    private readonly scheduled: ScheduledJobs,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('support.sla-breaches', '*/10 * * * *', () => this.escalateBreaches());
  }

  // -- customers ---------------------------------------------------------------------

  async open(userId: string, input: { subject: string; message: string; bookingRef?: string; priority?: TicketPriority }) {
    let bookingId: string | undefined;
    let daysToTrip: number | undefined;
    if (input.bookingRef) {
      const b = await this.bookings.findByRef(input.bookingRef);
      if (!b || b.userId !== userId) throw new AppError('BKG_NOT_FOUND');
      bookingId = b.id;
      const src = await this.bookings.invoiceSource(b.id);
      daysToTrip = src.tripStartDate ? Math.floor((src.tripStartDate.getTime() - Date.now()) / 86_400_000) : undefined;
    }
    // Customers can only ask for more urgency through the form; staff set the final priority.
    const priority = suggestPriority(input.subject, input.message, daysToTrip);
    const now = new Date();
    const ticket = await this.prisma.inTransaction(async (tx) => {
      const t = await tx.supportTicket.create({ data: { id: uuid7(), number: ticketNumber(), userId, bookingId, subject: input.subject, priority, slaDueAt: slaDueAt(now, priority) } });
      await tx.ticketMessage.create({ data: { id: uuid7(), ticketId: t.id, authorId: userId, authorType: 'CUSTOMER', body: input.message } });
      await this.outbox.publish(tx, { name: 'ticket.opened', payload: { ticketId: t.id, bookingId }, aggregateType: 'ticket', aggregateId: t.id });
      return t;
    });
    const ack: NotificationJob = { kind: 'event', event: 'ticket.opened', userId, data: { number: ticket.number, slaHours: SLA_HOURS[priority] } };
    await this.queues.add(QUEUES.NOTIFICATIONS, 'ticket.opened', ack);
    return this.view(ticket.number, { userId, staff: false });
  }

  async reply(actor: AuthUser, number: string, input: { body: string; internal?: boolean }) {
    const ticket = await this.mustTicket(number);
    this.policy.assert(actor, 'ticket:read', { ownerId: ticket.userId });
    const staff = actor.kind === 'staff';
    if (input.internal && !staff) throw new AppError('FORBIDDEN', 'Only staff can write internal notes');
    if (ticket.status === 'CLOSED') throw new AppError('CONFLICT', 'This request is closed. Please open a new one.');

    await this.prisma.inTransaction(async (tx) => {
      await tx.ticketMessage.create({ data: { id: uuid7(), ticketId: ticket.id, authorId: actor.sub, authorType: staff ? 'STAFF' : 'CUSTOMER', body: input.body, internal: !!input.internal } });
      const data: Record<string, unknown> = { status: staff ? (input.internal ? ticket.status : 'PENDING') : 'OPEN', updatedAt: new Date() };
      // The SLA clock stops at the first PUBLIC staff reply (a private note is not an answer).
      if (staff && !input.internal && !ticket.firstResponseAt) data.firstResponseAt = new Date();
      await tx.supportTicket.update({ where: { id: ticket.id }, data });
    });
    if (staff && !input.internal) {
      const job: NotificationJob = { kind: 'event', event: 'ticket.replied', userId: ticket.userId, data: { number: ticket.number } };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'ticket.replied', job);
    }
    return this.view(number, { userId: actor.sub, staff });
  }

  async mine(userId: string) {
    return this.prisma.supportTicket.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take: 50, select: { number: true, subject: true, status: true, priority: true, createdAt: true, updatedAt: true } });
  }

  async view(number: string, viewer: { userId: string; staff: boolean }) {
    const t = await this.prisma.supportTicket.findUnique({ where: { number }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
    if (!t || (!viewer.staff && t.userId !== viewer.userId)) throw new AppError('NOT_FOUND', 'Request not found');
    return {
      number: t.number,
      subject: t.subject,
      status: t.status,
      priority: t.priority,
      bookingId: t.bookingId,
      createdAt: t.createdAt,
      sla: viewer.staff ? { dueAt: t.slaDueAt, state: slaState(t, new Date()) } : undefined,
      // Customers never see internal notes.
      messages: t.messages.filter((m) => viewer.staff || !m.internal).map((m) => ({ id: m.id, from: m.authorType, body: m.body, internal: m.internal, at: m.createdAt })),
    };
  }

  // -- staff queue -----------------------------------------------------------------------

  /** The SLA queue: unanswered first, most overdue at the top. */
  async queue(q: { status?: string; assigneeId?: string; mine?: boolean; page?: number }, actor: AuthUser) {
    const where = { status: q.status ?? { in: ['OPEN', 'PENDING'] }, assigneeId: q.mine ? actor.sub : q.assigneeId };
    const rows = await this.prisma.supportTicket.findMany({ where: where as never, orderBy: [{ firstResponseAt: { sort: 'asc', nulls: 'first' } }, { slaDueAt: 'asc' }], skip: ((q.page ?? 1) - 1) * 50, take: 50 });
    const now = new Date();
    return rows.map((t) => ({ number: t.number, subject: t.subject, status: t.status, priority: t.priority, assigneeId: t.assigneeId, bookingId: t.bookingId, slaDueAt: t.slaDueAt, slaState: slaState(t, now), createdAt: t.createdAt }));
  }

  async assign(actor: AuthUser, number: string, assigneeId: string | null) {
    const t = await this.mustTicket(number);
    this.policy.assert(actor, 'ticket:read', { ownerId: t.userId });
    await this.prisma.supportTicket.update({ where: { id: t.id }, data: { assigneeId } });
  }

  async setStatus(actor: AuthUser, number: string, status: 'OPEN' | 'PENDING' | 'RESOLVED' | 'CLOSED', priority?: TicketPriority) {
    const t = await this.mustTicket(number);
    this.policy.assert(actor, 'ticket:read', { ownerId: t.userId });
    await this.prisma.supportTicket.update({ where: { id: t.id }, data: { status, ...(priority ? { priority, slaDueAt: t.firstResponseAt ? t.slaDueAt : slaDueAt(t.createdAt, priority) } : {}) } });
  }

  // -- canned replies --------------------------------------------------------------------

  cannedReplies() {
    return this.prisma.cannedReply.findMany({ orderBy: { title: 'asc' }, take: 200 });
  }

  async saveCanned(id: string | undefined, input: { title: string; body: string; shortcut?: string }) {
    return id ? this.prisma.cannedReply.update({ where: { id }, data: input }) : this.prisma.cannedReply.create({ data: { id: uuid7(), ...input } });
  }

  // -- SLA breaches -----------------------------------------------------------------------

  /** Every 10 minutes: tell support managers about tickets that blew their SLA (once per ticket). */
  async escalateBreaches(now = new Date()): Promise<number> {
    const overdue = await this.prisma.supportTicket.findMany({ where: { firstResponseAt: null, escalatedAt: null, slaDueAt: { lt: now }, status: { in: ['OPEN', 'PENDING'] } }, take: 100 });
    if (overdue.length === 0) return 0;
    const managers = await this.directory.listStaffByRole('OPS_MANAGER', 'ADMIN');
    for (const t of overdue) {
      const { count } = await this.prisma.supportTicket.updateMany({ where: { id: t.id, escalatedAt: null }, data: { escalatedAt: now } });
      if (count !== 1) continue;
      for (const m of managers) {
        const job: NotificationJob = { kind: 'event', event: 'partner.alert', userId: m.userId, data: { headline: `Support SLA breached on ${t.number}`, ref: t.number, requestId: t.id } };
        await this.queues.add(QUEUES.NOTIFICATIONS, 'support.sla', job);
      }
    }
    return overdue.length;
  }

  private async mustTicket(number: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { number } });
    if (!t) throw new AppError('NOT_FOUND', 'Request not found');
    return t;
  }
}
