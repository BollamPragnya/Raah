import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { randomToken, sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { BookingFacade } from '../../booking';
import { IdentityDirectory, normalizePhone } from '../../identity';
import { GatewayRegistry, MockGateway, PaymentService } from '../../payments';
import { canPay, clampWindowHours, progress, ShareInput, shareIssue, splitEvenly } from '../domain/rules';

export interface CreateGroupInput {
  /** Either explicit shares, or an even split between this many people. */
  members?: ShareInput[];
  splitBetween?: number;
  names?: string[];
  windowHours?: number;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Split-pay: the organiser holds a booking and each member pays their own share from a personal link. The booking
 * confirms the moment the shares add up to the total; if time runs out, whatever was paid is refunded.
 */
@Injectable()
export class GroupBookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly payments: PaymentService,
    private readonly gateways: GatewayRegistry,
    private readonly directory: IdentityDirectory,
    private readonly audit: AuditService,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // Group links require anonymous checkout. Cashfree sessions require a signed-in customer.
  private supportsGroupCheckout(): boolean {
    return this.gateways.customerGateways()[0]?.name === 'mock';
  }

  // -- organiser ----------------------------------------------------------------------

  async create(userId: string, bookingRef: string, input: CreateGroupInput) {
    const found = await this.bookings.findByRef(bookingRef);
    if (!found || found.userId !== userId) throw new AppError('NOT_FOUND', 'Booking not found');
    // A consultant booking is paid through its own Razorpay link: shares on top of it could pay it twice.
    if (found.createdBy || found.category === 'club') throw new AppError('CONFLICT', 'This booking is paid through the link your consultant sent, so it cannot be split');
    const booking = await this.bookings.payable(found.id);
    if (!['HELD', 'PAYMENT_PENDING'].includes(booking.status)) throw new AppError('CONFLICT', 'Only a booking that is waiting for payment can be split');
    if (booking.paidPaise > 0) throw new AppError('CONFLICT', 'This booking already has a payment on it');
    if (await this.prisma.groupBooking.findUnique({ where: { bookingId: booking.id } })) throw new AppError('CONFLICT', 'This booking is already being split');

    if (!this.supportsGroupCheckout()) throw new AppError('SERVICE_UNAVAILABLE', 'Group payments are unavailable');
    const shares = this.resolveShares(booking.totalPaise, input);
    const issue = shareIssue(booking.totalPaise, shares);
    if (issue) throw new AppError('VALIDATION_FAILED', issue);

    const hours = clampWindowHours(input.windowHours);
    const expiresAt = new Date(Date.now() + hours * 3_600_000);
    await this.bookings.extendHolds(booking.id, userId, expiresAt);

    const groupId = uuid7();
    const created = shares.map((s) => ({ ...s, id: uuid7(), token: randomToken(32) }));
    await this.prisma.groupBooking.create({
      data: { id: groupId, bookingId: booking.id, organiserId: userId, totalPaise: booking.totalPaise, expiresAt, shares: { create: created.map((s) => ({ id: s.id, memberName: s.name.trim(), memberContact: s.contact?.trim() || null, amountPaise: s.amountPaise, tokenHash: sha256(s.token) })) } },
    });
    const organiser = await this.directory.getContact(userId);
    for (const s of created) await this.sendLink(s.token, { name: s.name, contact: s.contact }, { organiser: organiser?.name?.split(' ')[0] ?? 'Your friend', ref: bookingRef, amountPaise: s.amountPaise, expiresAt });
    await this.audit.record({ actorId: userId, action: 'group.create', entityType: 'booking', entityId: booking.id, after: { members: created.length, expiresAt } });
    // Links are only ever shown here (and on resend): the database keeps just their hashes.
    return { ...(await this.view(userId, bookingRef)), links: created.map((s) => ({ shareId: s.id, name: s.name, url: this.linkFor(s.token) })) };
  }

  private resolveShares(total: number, input: CreateGroupInput): ShareInput[] {
    if (input.members?.length) return input.members;
    if (input.splitBetween) {
      let amounts: number[];
      try {
        amounts = splitEvenly(total, input.splitBetween);
      } catch (e) {
        throw new AppError('VALIDATION_FAILED', (e as Error).message);
      }
      return amounts.map((amountPaise, i) => ({ name: input.names?.[i]?.trim() || `Traveller ${i + 1}`, amountPaise }));
    }
    throw new AppError('VALIDATION_FAILED', 'Say who pays what, or how many people to split between');
  }

  async view(userId: string, bookingRef: string) {
    const found = await this.bookings.findByRef(bookingRef);
    if (!found || found.userId !== userId) throw new AppError('NOT_FOUND', 'Booking not found');
    const g = await this.prisma.groupBooking.findUnique({ where: { bookingId: found.id }, include: { shares: { orderBy: { createdAt: 'asc' } } } });
    if (!g) throw new AppError('NOT_FOUND', 'This booking is not being split');
    return { id: g.id, status: g.status, expiresAt: g.expiresAt, totalPaise: g.totalPaise, progress: progress(g.shares), shares: g.shares.map((s) => ({ id: s.id, name: s.memberName, contact: s.memberContact, amountPaise: s.amountPaise, status: s.status, paidAt: s.paidAt })) };
  }

  /** A new link replaces the old one (which stops working), for a member who lost or never got it. */
  async resend(userId: string, bookingRef: string, shareId: string) {
    const found = await this.bookings.findByRef(bookingRef);
    if (!found || found.userId !== userId) throw new AppError('NOT_FOUND', 'Booking not found');
    const share = await this.prisma.groupShare.findFirst({ where: { id: shareId, group: { bookingId: found.id } }, include: { group: true } });
    if (!share) throw new AppError('NOT_FOUND', 'Share not found');
    const why = canPay(share.group, share);
    if (why) throw new AppError('CONFLICT', why);
    const token = randomToken(32);
    await this.prisma.groupShare.update({ where: { id: shareId }, data: { tokenHash: sha256(token) } });
    const organiser = await this.directory.getContact(userId);
    await this.sendLink(token, { name: share.memberName, contact: share.memberContact ?? undefined }, { organiser: organiser?.name?.split(' ')[0] ?? 'Your friend', ref: bookingRef, amountPaise: share.amountPaise, expiresAt: share.group.expiresAt });
    return { shareId, url: this.linkFor(token) };
  }

  /** Cancels the split: seats are released and any share already paid is refunded (the booking expiry does both). */
  async cancel(userId: string, bookingRef: string) {
    const found = await this.bookings.findByRef(bookingRef);
    if (!found || found.userId !== userId) throw new AppError('NOT_FOUND', 'Booking not found');
    const g = await this.prisma.groupBooking.findUnique({ where: { bookingId: found.id } });
    if (!g) throw new AppError('NOT_FOUND', 'This booking is not being split');
    if (g.status === 'COMPLETE') throw new AppError('CONFLICT', 'This trip is fully paid; cancel it from the booking page');
    await this.bookings.abandon(found.id);
    await this.closeGroup(found.id, 'EXPIRED');
    return this.view(userId, bookingRef);
  }

  // -- member (public, the link is the credential) -------------------------------------------

  private async resolve(token: string) {
    if (!/^[\w-]{20,80}$/.test(token)) throw new AppError('LINK_INVALID');
    const share = await this.prisma.groupShare.findUnique({ where: { tokenHash: sha256(token) }, include: { group: { include: { shares: true } } } });
    if (!share) throw new AppError('LINK_INVALID');
    return share;
  }

  async memberView(token: string) {
    const share = await this.resolve(token);
    const g = share.group;
    const booking = await this.bookings.payable(g.bookingId);
    const organiser = await this.directory.getContact(g.organiserId);
    return {
      memberName: share.memberName,
      amountPaise: share.amountPaise,
      status: share.status,
      groupStatus: g.status,
      expiresAt: g.expiresAt,
      canPay: !canPay(g, share) && this.supportsGroupCheckout(),
      reason: canPay(g, share) ?? (this.supportsGroupCheckout() ? null : 'Group payments are unavailable'),
      organiser: organiser?.name?.split(' ')[0] ?? 'Your friend',
      trip: { ref: booking.ref, items: booking.items.map((i) => ({ title: i.title, productType: i.productType })), startDate: booking.tripStartDate },
      progress: progress(g.shares),
    };
  }

  async memberOrder(token: string) {
    const share = await this.resolve(token);
    const why = canPay(share.group, share);
    if (why) throw new AppError('CONFLICT', why);
    if (!this.supportsGroupCheckout()) throw new AppError('SERVICE_UNAVAILABLE', 'Group payments are unavailable');
    const order = await this.payments.createShareOrder({ organiserId: share.group.organiserId, bookingId: share.group.bookingId, shareId: share.id, amountPaise: share.amountPaise });
    await this.prisma.groupShare.update({ where: { id: share.id }, data: { paymentOrderId: order.orderId } });
    return order;
  }

  async memberVerify(token: string, input: { orderId: string; gatewayPaymentId: string; signature?: string }) {
    const share = await this.resolve(token);
    if (share.paymentOrderId !== input.orderId) throw new AppError('PAY_NOT_FOUND');
    return this.payments.verify(share.group.organiserId, input);
  }

  /** Development only: plays the member paying at the mock gateway (the real gateways have their own checkout window). */
  async memberSimulate(token: string, orderId: string) {
    const share = await this.resolve(token);
    if (share.paymentOrderId !== orderId || !this.gateways.has('mock')) throw new AppError('NOT_FOUND', 'Not available');
    const order = await this.prisma.paymentOrder.findFirst({ where: { id: orderId, gateway: 'mock' } });
    if (!order) throw new AppError('NOT_FOUND', 'Not available');
    const { payment, signature } = (this.gateways.get('mock') as MockGateway).simulatePayment(order.gatewayOrderId);
    return { gatewayPaymentId: payment.gatewayPaymentId, signature };
  }

  // -- events ---------------------------------------------------------------------------

  /** A share's payment was captured: mark it, and close the group when everyone has paid. */
  async onShareCaptured(paymentOrderId: string): Promise<void> {
    const share = await this.prisma.groupShare.findFirst({ where: { paymentOrderId } });
    if (!share) return;
    await this.prisma.groupShare.updateMany({ where: { id: share.id, status: 'PENDING' }, data: { status: 'PAID', paidAt: new Date() } });
    const open = await this.prisma.groupShare.count({ where: { groupId: share.groupId, status: { not: 'PAID' } } });
    if (open === 0) await this.prisma.groupBooking.updateMany({ where: { id: share.groupId, status: 'OPEN' }, data: { status: 'COMPLETE' } });
  }

  /** The booking lapsed or was abandoned: nobody can pay into it any more. */
  async closeGroup(bookingId: string, status: 'EXPIRED' | 'COMPLETE'): Promise<void> {
    const g = await this.prisma.groupBooking.findUnique({ where: { bookingId } });
    if (!g) return;
    await this.prisma.groupBooking.updateMany({ where: { id: g.id, status: 'OPEN' }, data: { status } });
    if (status === 'EXPIRED') await this.prisma.groupShare.updateMany({ where: { groupId: g.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
  }

  // -- transfer -----------------------------------------------------------------------------

  /** Hands a confirmed, upcoming trip to another customer (who must already have an account). */
  async transfer(actor: AuthUser, bookingRef: string, input: { toPhone: string; note?: string }, asStaff = false) {
    const found = await this.bookings.findByRef(bookingRef);
    if (!found) throw new AppError('NOT_FOUND', 'Booking not found');
    if (!asStaff && found.userId !== actor.sub) throw new AppError('NOT_FOUND', 'Booking not found');
    if (found.category === 'club') throw new AppError('CONFLICT', 'A membership belongs to the member named on it and cannot be passed on');
    const phone = normalizePhone(input.toPhone);
    if (!phone) throw new AppError('VALIDATION_FAILED', 'That phone number is not valid');
    const to = await this.directory.findByPhone(phone);
    if (!to) throw new AppError('NOT_FOUND', 'No customer account uses that number yet. Ask them to sign in to AnytymFly once, then try again.');
    if (to.userId === found.userId) throw new AppError('VALIDATION_FAILED', 'The trip already belongs to that account');
    await this.bookings.transferOwner(found.id, found.userId, { userId: to.userId, phone: to.phone, email: to.email }, actor.sub, input.note);
    await this.prisma.bookingTransfer.create({ data: { id: uuid7(), bookingId: found.id, fromUserId: found.userId, toUserId: to.userId, note: input.note, createdBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: asStaff ? 'booking.transfer.staff' : 'booking.transfer', entityType: 'booking', entityId: found.id, before: { owner: found.userId }, after: { owner: to.userId, note: input.note } });
    for (const [userId, event] of [[to.userId, 'booking.transferred_in'], [found.userId, 'booking.transferred_out']] as const) {
      const job: NotificationJob = { kind: 'event', event, userId, data: { ref: bookingRef } };
      await this.queues.add(QUEUES.NOTIFICATIONS, event, job);
    }
    return { ref: bookingRef, transferredTo: to.name ?? 'the new owner' };
  }

  async transfersOf(bookingRef: string, userId: string, staff: boolean) {
    const found = await this.bookings.findByRef(bookingRef);
    if (!found || (!staff && found.userId !== userId)) throw new AppError('NOT_FOUND', 'Booking not found');
    return this.prisma.bookingTransfer.findMany({ where: { bookingId: found.id }, orderBy: { createdAt: 'desc' }, take: 20 });
  }

  // -- helpers ---------------------------------------------------------------------------------

  linkFor(token: string): string {
    return `${this.cfg.PUBLIC_WEB_URL.replace(/\/$/, '')}/group/pay/${token}`;
  }

  private async sendLink(token: string, member: { name: string; contact?: string }, data: { organiser: string; ref: string; amountPaise: number; expiresAt: Date }): Promise<void> {
    const c = member.contact?.trim();
    if (!c) return; // the organiser shares the link themselves
    const payload = { memberName: member.name, link: this.linkFor(token), organiser: data.organiser, ref: data.ref, amountPaise: data.amountPaise, expiresAt: data.expiresAt.toISOString() };
    if (EMAIL.test(c)) {
      const job: NotificationJob = { kind: 'direct', channel: 'EMAIL', to: c, templateKey: 'group.pay_link', data: payload, critical: true };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'group.pay_link', job);
      return;
    }
    const phone = normalizePhone(c);
    if (phone) {
      const job: NotificationJob = { kind: 'direct', channel: 'WHATSAPP', to: phone, templateKey: 'group.pay_link', data: payload, critical: true };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'group.pay_link', job);
    }
  }
}
