import { SiteAccessService } from '../../site-access';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser, hasAnyRole } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { paymentEnabled, type CommerceCategory } from '../../../config/commerce';
import { BookingFacade, LinkBooking } from '../../booking';
import { IdentityDirectory } from '../../identity';
import { LoyaltyService } from '../../loyalty';
import type { PaymentGateway } from '../domain/gateway';
import { GatewayRegistry } from '../infrastructure/gateway-registry';

export type LinkKind = 'ADVANCE' | 'BALANCE' | 'FULL';
const PURPOSE: Record<LinkKind, 'TOKEN' | 'BALANCE' | 'BOOKING_FULL'> = { ADVANCE: 'TOKEN', BALANCE: 'BALANCE', FULL: 'BOOKING_FULL' };
const KIND_LABEL: Record<LinkKind, string> = { ADVANCE: 'Advance', BALANCE: 'Balance', FULL: 'Full payment' };
const DAY = 86_400_000;

type LinkMeta = {
  plan?: { kind: 'FULL' | 'TOKEN'; payNowPaise: number; balancePaise: number; balanceDueAt?: string };
  totalPaise?: number;
  link?: { kind: LinkKind; shortUrl: string; expiresAt: string; sentBy: string; cancelledBy?: string };
  /** Fly Points on this link: `wallet` holds their value and the link asks for the rest. */
  wallet?: { appliedPaise: number };
  points?: { points: number };
};

/** The stage the brief speaks of, read from the booking (no second status). */
export function bookingStage(b: Pick<LinkBooking, 'status' | 'paidPaise' | 'totalPaise' | 'docsSentAt'>): string {
  if (['CANCELLED', 'REFUNDED', 'EXPIRED'].includes(b.status)) return b.status;
  if (b.status === 'COMPLETED') return 'COMPLETED';
  if (b.docsSentAt) return 'DOCS_SENT';
  if (b.paidPaise >= b.totalPaise && b.totalPaise > 0) return 'FULLY_PAID';
  if (b.paidPaise > 0) return 'ADVANCE_PAID';
  return 'QUOTED';
}

/**
 * Razorpay Payment Links for consultant bookings: the advance to confirm, the balance before travel (or the full amount
 * when the trip is close). A link is a PaymentOrder whose gatewayOrderId is the link id, so the paid webhook goes
 * through the same idempotent capture as website checkout (booking confirmation, payment schedule, invoices, refunds).
 * One open link per booking: sending a new one cancels the previous.
 */
@Injectable()
export class PaymentLinkService {
  private readonly logger = new Logger(PaymentLinkService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly bookings: BookingFacade,
    private readonly directory: IdentityDirectory,
    private readonly queues: QueueService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly loyalty: LoyaltyService,
    private readonly site: SiteAccessService,
  ) {}

  /** The consultant who booked it, or an ops manager / admin. */
  assertCanManage(actor: AuthUser, b: Pick<LinkBooking, 'createdBy'>): void {
    if (hasAnyRole(actor, ['ADMIN', 'OPS_MANAGER'])) return;
    if (hasAnyRole(actor, ['CONSULTANT']) && b.createdBy === actor.sub) return;
    throw new AppError('FORBIDDEN', 'Only the consultant who booked this trip or a manager can send its payment links');
  }

  async mustFind(ref: string): Promise<LinkBooking> {
    const b = await this.bookings.linkBooking({ ref: ref.trim().toUpperCase() });
    if (!b) throw new AppError('NOT_FOUND', 'Booking not found');
    return b;
  }

  async send(actor: AuthUser, ref: string, kind: LinkKind) {
    const b = await this.mustFind(ref);
    this.assertCanManage(actor, b);
    return this.dispatch(actor.sub, b, kind);
  }

  /**
   * A franchise / white-label user sends the link for a booking of THEIR business. Authority comes from the booking
   * belonging to the tenant (verified here), not from any platform role. Any other booking is simply "not found".
   */
  async sendForTenant(tenantId: string, actorId: string, ref: string, kind: LinkKind) {
    const b = await this.mustFind(ref);
    if (b.tenantId !== tenantId) throw new AppError('NOT_FOUND', 'Booking not found');
    return this.dispatch(actorId, b, kind);
  }

  private async dispatch(actorId: string, b: LinkBooking, kind: LinkKind) {
    const club = b.category === 'club' && (await this.site.isEnabled('club'));
    if (!club && (!b.category || !(b.category.startsWith('svc:') || paymentEnabled(this.cfg).has(b.category as CommerceCategory)))) throw new AppError('CONFLICT', `Online payment is not enabled for ${b.category ?? 'this booking'}`);
    if (b.priceApproval === 'PENDING') throw new AppError('CONFLICT', 'This price is waiting for a manager to approve it');

    const outstanding = b.totalPaise - b.paidPaise;
    if (kind === 'BALANCE') {
      if (!['CONFIRMED', 'FULFILLED'].includes(b.status) || b.paidPaise <= 0) throw new AppError('CONFLICT', 'The balance link is sent after the advance is paid');
      if (outstanding <= 0) throw new AppError('CONFLICT', 'Nothing is due on this booking');
    } else {
      if (b.status !== 'PAYMENT_PENDING' || b.paidPaise > 0) throw new AppError('CONFLICT', 'The advance has already been paid: send the balance link');
    }
    // An advance as large as the trip, or a trip already inside the balance window, is one full payment.
    const balanceDueAt = b.tripStartDate ? new Date(b.tripStartDate.getTime() - this.cfg.BALANCE_DUE_DAYS_BEFORE_TRIP * DAY) : undefined;
    let effective: LinkKind = kind;
    if (kind === 'ADVANCE' && (!b.advancePaise || b.advancePaise >= b.totalPaise || !balanceDueAt || balanceDueAt.getTime() <= Date.now())) effective = 'FULL';
    const amountPaise = effective === 'ADVANCE' ? b.advancePaise! : outstanding;
    const plan: LinkMeta['plan'] =
      effective === 'ADVANCE' ? { kind: 'TOKEN', payNowPaise: amountPaise, balancePaise: b.totalPaise - amountPaise, balanceDueAt: balanceDueAt!.toISOString() } : { kind: 'FULL', payNowPaise: amountPaise, balancePaise: 0 };

    const provider = this.linkGateway();
    await this.cancelOpen(b.id, actorId);

    const id = uuid7();
    const expiresAt = new Date(Date.now() + this.cfg.PAYMENT_LINK_EXPIRY_DAYS * DAY);
    const { gateway, link, customer } = await this.gatewayLink(provider, b, id, amountPaise, effective, expiresAt);
    const meta: LinkMeta = { plan, totalPaise: b.totalPaise, link: { kind: effective, shortUrl: link.shortUrl, expiresAt: expiresAt.toISOString(), sentBy: actorId } };
    await this.prisma.paymentOrder.create({
      data: { id, bookingId: b.id, userId: b.userId, gateway: gateway.name, gatewayOrderId: link.linkId, purpose: PURPOSE[effective], amountPaise, currency: 'INR', receipt: id, meta: meta as Prisma.InputJsonValue },
    });
    await this.audit.record({ actorId: actorId, action: 'payment.link.send', entityType: 'booking', entityId: b.id, after: { kind: effective, amountPaise, linkId: link.linkId } });

    // Our own message as well as the gateway's: email and WhatsApp (SMS once DLT templates are approved).
    const phone = b.contact.phone ?? customer?.phone;
    const email = b.contact.email ?? customer?.email;
    const data = { name: customer?.name ?? 'there', ref: b.ref, title: b.title, kind: KIND_LABEL[effective].toLowerCase(), amountRupees: Math.round(amountPaise / 100).toLocaleString('en-IN'), link: link.shortUrl, expires: expiresAt.toISOString() };
    const jobs: NotificationJob[] = [];
    if (email) jobs.push({ kind: 'direct', channel: 'EMAIL', to: email, templateKey: 'payment.link', data, userId: b.userId, critical: true });
    if (phone) jobs.push({ kind: 'direct', channel: 'WHATSAPP', to: phone, templateKey: 'payment.link', data, userId: b.userId, critical: true });
    for (const j of jobs) await this.queues.add(QUEUES.NOTIFICATIONS, 'payment.link', j).catch((e: Error) => this.logger.warn(`link message for ${b.ref} not queued: ${e.message}`));

    return { orderId: id, kind: effective, amountPaise, shortUrl: link.shortUrl, expiresAt };
  }

  /**
   * The balance reminder job: a consultant booking with a balance due and no open link gets one (sent by the system),
   * so the reminder always carries a way to pay. Returns the link when one was created.
   */
  async ensureBalanceLink(bookingId: string) {
    const b = await this.bookings.linkBooking({ id: bookingId });
    if (!b || !b.createdBy || !['CONFIRMED', 'FULFILLED'].includes(b.status) || b.paidPaise <= 0 || b.totalPaise - b.paidPaise <= 0) return undefined;
    const open = await this.prisma.paymentOrder.findMany({ where: { bookingId, status: 'CREATED' } });
    if (open.some((o) => (o.meta as LinkMeta | null)?.link)) return undefined;
    // Sent on behalf of the consultant who owns the booking.
    const system = { sub: b.createdBy, kind: 'staff', roles: ['OPS_MANAGER'] } as unknown as AuthUser;
    return this.send(system, b.ref, 'BALANCE');
  }

  /** My Bookings: amounts, the open payment link (if any) and every payment made, for the booking's owner only. */
  async customerView(userId: string, ref: string) {
    const b = await this.mustFind(ref);
    if (b.userId !== userId) throw new AppError('NOT_FOUND', 'Booking not found');
    const orders = await this.prisma.paymentOrder.findMany({ where: { bookingId: b.id }, orderBy: { createdAt: 'asc' } });
    const open = orders.find((o) => o.gateway !== 'razorpay' && o.status === 'CREATED' && (o.meta as LinkMeta | null)?.link && new Date((o.meta as LinkMeta).link!.expiresAt) > new Date());
    const KIND_OF: Record<string, string> = { TOKEN: 'Advance', BALANCE: 'Balance', BOOKING_FULL: 'Full payment' };
    const om = open?.meta as LinkMeta | undefined;
    const due = open ? open.amountPaise - (om?.wallet?.appliedPaise ?? 0) : 0;
    const room = open && !om?.wallet ? await this.pointsRoom(b, open.amountPaise, userId) : undefined;
    return {
      ref: b.ref,
      stage: bookingStage(b),
      totalPaise: b.totalPaise,
      tcsPaise: b.tcsPaise,
      paidPaise: b.paidPaise,
      refundedPaise: b.refundedPaise,
      duePaise: Math.max(0, b.totalPaise - b.paidPaise),
      balanceDueAt: b.tripStartDate && b.paidPaise > 0 && b.paidPaise < b.totalPaise ? new Date(b.tripStartDate.getTime() - this.cfg.BALANCE_DUE_DAYS_BEFORE_TRIP * DAY) : null,
      flyPoints: { balance: room?.balance ?? 0, maxOnLink: room?.maxPoints ?? 0, maxValuePaise: room?.maxValuePaise ?? 0, minPoints: room?.minPoints ?? 0 },
      payLink: open ? { kind: (open.meta as LinkMeta).link!.kind, amountPaise: due, pointsUsed: om?.points?.points ?? 0, pointsValuePaise: om?.wallet?.appliedPaise ?? 0, url: (open.meta as LinkMeta).link!.shortUrl, expiresAt: (open.meta as LinkMeta).link!.expiresAt } : null,
      payments: orders.filter((o) => o.status === 'CAPTURED').map((o) => ({ label: KIND_OF[o.purpose] ?? 'Payment', amountPaise: o.amountPaise, pointsPaise: (o.meta as LinkMeta | null)?.points ? ((o.meta as LinkMeta).wallet?.appliedPaise ?? 0) : 0, method: o.method, paidAt: o.capturedAt })),
    };
  }

  /** Closes a link the customer should no longer pay (a new one was sent, or staff cancelled it). */
  async cancel(actor: AuthUser, ref: string, orderId: string): Promise<void> {
    const b = await this.mustFind(ref);
    this.assertCanManage(actor, b);
    const order = await this.prisma.paymentOrder.findFirst({ where: { id: orderId, bookingId: b.id } });
    if (!order || !(order.meta as LinkMeta | null)?.link) throw new AppError('NOT_FOUND', 'Payment link not found');
    if (order.status !== 'CREATED') throw new AppError('CONFLICT', 'This link is no longer open');
    await this.closeLink(order, actor.sub);
  }

  private linkGateway(): PaymentGateway {
    const gateway = this.gateways.customerGateways().find((g) => typeof g.createPaymentLink === 'function');
    if (!gateway) throw new AppError('SERVICE_UNAVAILABLE', 'No payment gateway with payment links is configured');
    return gateway;
  }

  /** Creates the hosted link at the gateway. Once, never retried: a retry could leave two payable links. */
  private async gatewayLink(gateway: PaymentGateway, b: LinkBooking, id: string, amountPaise: number, kind: LinkKind, expiresAt: Date, pointsNote = '') {
    const customer = await this.directory.getContact(b.userId);
    const rupees = (p: number) => `INR ${Math.round(p / 100).toLocaleString('en-IN')}`;
    const link = await ((g: PaymentGateway, signal: AbortSignal) =>
      g.createPaymentLink!(
        {
          amountPaise,
          currency: 'INR',
          referenceId: id,
          description: `${KIND_LABEL[kind]} for ${b.title} (booking ${b.ref})${b.tcsPaise ? `, incl. TCS ${rupees(b.tcsPaise)}` : ''}${pointsNote}`,
          customer: { name: customer?.name, phone: b.contact.phone ?? customer?.phone, email: b.contact.email ?? customer?.email },
          notify: { sms: true, email: true },
          expireBy: expiresAt,
          notes: { bookingRef: b.ref, purpose: PURPOSE[kind], orderId: id },
        },
        signal,
      ))(gateway, AbortSignal.timeout(20_000)).catch((e: Error) => {
      this.logger.error(`payment link for ${b.ref} failed on ${gateway.name}: ${e.message}`);
      throw new AppError('PAY_ORDER_FAILED', 'Could not create the payment link. Please try again.');
    });
    return { gateway, link, customer };
  }

  /** How many Fly Points the customer can put on this booking's open link right now, and what they are worth. */
  private async pointsRoom(b: LinkBooking, dueNowPaise: number, userId: string, points?: number) {
    const room = await this.loyalty.spendRoom({ userId, bookingId: b.id, bookingTotalPaise: b.totalPaise, dueNowPaise, points });
    return b.category === 'club' ? { ...room, maxPoints: 0, maxValuePaise: 0, halfPoints: 0, halfValuePaise: 0 } : room;
  }

  /**
   * The customer puts Fly Points on the link waiting for them: the old link is cancelled at the gateway first (so it
   * can never also be paid), a new one asks for the rest, and the points are spent in the same transaction that records
   * it. Only the booking's owner can do this; a consultant cannot spend a customer's points. If anything fails after the
   * old link is gone, a plain link for the full amount is sent again, so the customer is never left without one.
   */
  async applyPoints(userId: string, ref: string, points: number) {
    const b = await this.mustFind(ref);
    if (b.userId !== userId) throw new AppError('NOT_FOUND', 'Booking not found');
    if (b.category === 'club') throw new AppError('VALIDATION_FAILED', 'Fly Points cannot pay for a club membership');
    const orders = await this.prisma.paymentOrder.findMany({ where: { bookingId: b.id, status: 'CREATED' } });
    const open = orders.find((o) => o.gateway !== 'razorpay' && (o.meta as LinkMeta | null)?.link && new Date((o.meta as LinkMeta).link!.expiresAt) > new Date());
    if (!open) throw new AppError('CONFLICT', 'There is no payment waiting on this booking. You can use Fly Points when your consultant sends the payment link.');
    const om = open.meta as LinkMeta;
    if (om.wallet) throw new AppError('CONFLICT', 'Fly Points are already on this payment');
    const room = await this.pointsRoom(b, open.amountPaise, userId, points);
    if (!Number.isInteger(points) || points < room.minPoints) throw new AppError('VALIDATION_FAILED', `Use at least ${room.minPoints} Fly Points`);
    if (points > room.balance) throw new AppError('VALIDATION_FAILED', 'You do not have that many Fly Points');
    if (points > room.maxPoints) throw new AppError('VALIDATION_FAILED', room.maxPoints ? `You can use up to ${room.maxPoints} Fly Points on this payment` : 'Fly Points cannot be used on this payment');
    const valuePaise = room.valuePaise ?? 0;

    const provider = this.linkGateway();
    await this.closeLink(open, userId);
    const id = uuid7();
    const expiresAt = new Date(Date.now() + this.cfg.PAYMENT_LINK_EXPIRY_DAYS * DAY);
    const kind = om.link!.kind;
    try {
      const { gateway, link } = await this.gatewayLink(provider, b, id, open.amountPaise - valuePaise, kind, expiresAt, `, after ${points} Fly Points`);
      const meta: LinkMeta = { plan: om.plan, totalPaise: b.totalPaise, link: { kind, shortUrl: link.shortUrl, expiresAt: expiresAt.toISOString(), sentBy: om.link!.sentBy }, wallet: { appliedPaise: valuePaise }, points: { points } };
      try {
        await this.prisma.inTransaction(async (tx) => {
          await tx.paymentOrder.create({ data: { id, bookingId: b.id, userId: b.userId, gateway: gateway.name, gatewayOrderId: link.linkId, purpose: open.purpose, amountPaise: open.amountPaise, currency: 'INR', receipt: id, meta: meta as Prisma.InputJsonValue } });
          await this.loyalty.spend(tx, { userId, points, bookingId: b.id, orderId: id, ref: b.ref, bookingTotalPaise: b.totalPaise, dueNowPaise: open.amountPaise, expectValuePaise: valuePaise });
        });
      } catch (err) {
        // The new link must not stay payable without its points behind it.
        await this.gateways.call(gateway.name as never, (g, signal) => g.cancelPaymentLink!(link.linkId, signal)).catch((e: Error) => this.logger.error(`could not cancel link ${link.linkId}: ${e.message}`));
        throw err;
      }
      await this.audit.record({ actorId: userId, action: 'payment.link.points', entityType: 'booking', entityId: b.id, after: { points, valuePaise, replaced: open.id, orderId: id } });
      return { orderId: id, kind, amountPaise: open.amountPaise - valuePaise, points, valuePaise, shortUrl: link.shortUrl, expiresAt };
    } catch (err) {
      const system = { sub: om.link!.sentBy, kind: 'staff', roles: ['OPS_MANAGER'] } as unknown as AuthUser;
      await this.send(system, b.ref, kind).catch((e: Error) => this.logger.error(`could not restore the link for ${b.ref}: ${e.message}`));
      throw err;
    }
  }

  private async cancelOpen(bookingId: string, actorId: string): Promise<void> {
    const open = await this.prisma.paymentOrder.findMany({ where: { bookingId, status: 'CREATED' } });
    for (const o of open) if ((o.meta as LinkMeta | null)?.link) await this.closeLink(o, actorId);
  }

  private async closeLink(order: { id: string; gateway: string; gatewayOrderId: string; meta: Prisma.JsonValue }, actorId: string): Promise<void> {
    const gw = this.gateways.get(order.gateway as never);
    // Cancel at the gateway first: if that fails the link may still be paid, so we keep it open on our side too.
    if (gw.cancelPaymentLink) await this.gateways.call(order.gateway as never, (g, signal) => g.cancelPaymentLink!(order.gatewayOrderId, signal));
    const meta = { ...(order.meta as LinkMeta), link: { ...(order.meta as LinkMeta).link!, cancelledBy: actorId } };
    await this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.paymentOrder.updateMany({ where: { id: order.id, status: 'CREATED' }, data: { status: 'EXPIRED', failureReason: 'LINK_CANCELLED', meta: meta as Prisma.InputJsonValue } });
      // Fly Points on a link that will never be paid come back as points.
      if (count === 1 && meta.points) await this.loyalty.giveBack(tx, { orderId: order.id, reference: `loyalty:release:${order.id}:link` });
    });
  }

  /** The booking's money at a glance for the staff portal: stage, amounts, every link and payment. */
  async overview(actor: AuthUser, ref: string) {
    const b = await this.mustFind(ref);
    if (hasAnyRole(actor, ['CONSULTANT']) && !hasAnyRole(actor, ['ADMIN', 'OPS_MANAGER', 'FINANCE', 'SUPPORT_AGENT']) && b.createdBy !== actor.sub) throw new AppError('NOT_FOUND', 'Booking not found');
    const orders = await this.prisma.paymentOrder.findMany({ where: { bookingId: b.id }, orderBy: { createdAt: 'desc' }, include: { attempts: { orderBy: { createdAt: 'asc' } }, refunds: true } });
    const refunds = await this.prisma.refund.findMany({ where: { bookingId: b.id }, orderBy: { createdAt: 'desc' } });
    const schedule = await this.prisma.paymentSchedule.findUnique({ where: { bookingId: b.id } });
    return {
      ref: b.ref,
      status: b.status,
      stage: bookingStage(b),
      category: b.category,
      totalPaise: b.totalPaise,
      tcsPaise: b.tcsPaise,
      paidPaise: b.paidPaise,
      refundedPaise: b.refundedPaise,
      outstandingPaise: Math.max(0, b.totalPaise - b.paidPaise),
      advancePaise: b.advancePaise,
      listPricePaise: b.listPricePaise,
      priceApproval: b.priceApproval,
      createdBy: b.createdBy,
      leadId: b.leadId,
      tripStartDate: b.tripStartDate,
      // Paid in one go (a membership, or a trip already inside the balance window): there is no balance date.
      balanceDueAt: b.category === 'club' || (b.advancePaise ?? 0) >= b.totalPaise ? null : (schedule?.balanceDueAt ?? (b.tripStartDate ? new Date(b.tripStartDate.getTime() - this.cfg.BALANCE_DUE_DAYS_BEFORE_TRIP * DAY) : null)),
      canManage: hasAnyRole(actor, ['ADMIN', 'OPS_MANAGER']) || b.createdBy === actor.sub,
      links: orders.map((o) => {
        const m = (o.meta ?? {}) as LinkMeta;
        return {
          orderId: o.id,
          purpose: o.purpose,
          kind: m.link?.kind ?? null,
          gateway: o.gateway,
          amountPaise: o.amountPaise,
          status: o.status,
          shortUrl: m.link?.shortUrl ?? null,
          expiresAt: m.link?.expiresAt ?? null,
          cancelled: o.failureReason === 'LINK_CANCELLED',
          createdAt: o.createdAt,
          capturedAt: o.capturedAt,
          // The part of this payment covered by Fly Points or the wallet; the card or bank paid the rest.
          points: m.points && m.wallet ? { points: m.points.points, valuePaise: m.wallet.appliedPaise } : null,
          walletPaise: !m.points && m.wallet ? m.wallet.appliedPaise : 0,
          payments: o.attempts.map((a) => ({ id: a.gatewayPaymentId, status: a.status, amountPaise: a.amountPaise, method: a.method, at: a.createdAt })),
        };
      }),
      refunds: refunds.map((r) => ({ id: r.id, amountPaise: r.amountPaise, status: r.status, reason: r.reason, requestedBy: r.requestedBy, approvedBy: r.approvedBy, createdAt: r.createdAt, processedAt: r.processedAt })),
    };
  }
}
