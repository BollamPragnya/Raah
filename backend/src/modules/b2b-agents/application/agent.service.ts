import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { BookingFacade } from '../../booking';
import { IdentityDirectory, normalizePhone } from '../../identity';
import { PaymentService } from '../../payments';
import { CustomerQuote, PricingRulesService, QuoteRequest, QuoteService } from '../../pricing';
import { availablePaise, bookingReference, canSpend, creditUsedPaise, LedgerType, refundableBack, refundReference } from '../domain/wallet-rules';

export type AgentRole = 'OWNER' | 'AGENT';

export interface AgentInput {
  name: string;
  gstin?: string;
  contactEmail: string;
  contactPhone?: string;
  creditLimitPaise?: number;
  status?: 'ACTIVE' | 'SUSPENDED';
}

export interface NetRateInput {
  name: string;
  scope: 'GLOBAL' | 'PRODUCT_TYPE' | 'DESTINATION' | 'ITEM';
  productType?: string;
  destinationId?: string;
  itemId?: string;
  kind: 'PERCENT' | 'FLAT';
  valueBps?: number;
  flatPaise?: number;
}

const isUniqueViolation = (err: unknown): boolean => (err as { code?: string }).code === 'P2002';

/**
 * B2B agents: travel agents who book for their own clients. They are quoted net rates (their own markup rules replace
 * the retail ones through the same pricing engine) and pay from a wallet that may dip into a credit limit. Every wallet
 * movement is a ledger row with a unique reference, so a retried booking or refund can only post once.
 */
@Injectable()
export class AgentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly payments: PaymentService,
    private readonly directory: IdentityDirectory,
    private readonly quotes: QuoteService,
    private readonly pricingRules: PricingRulesService,
    private readonly audit: AuditService,
  ) {}

  // -- agents (ops) -------------------------------------------------------------------------------

  async createAgent(actor: AuthUser, input: AgentInput) {
    const row = await this.prisma.agent.create({
      data: { id: uuid7(), name: input.name.trim(), gstin: input.gstin, contactEmail: input.contactEmail, contactPhone: input.contactPhone, creditLimitPaise: input.creditLimitPaise ?? 0 },
    });
    await this.audit.record({ actorId: actor.sub, action: 'agent.create', entityType: 'agent', entityId: row.id, after: row });
    return row;
  }

  async updateAgent(actor: AuthUser, id: string, patch: Partial<AgentInput>) {
    const before = await this.prisma.agent.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Agent not found');
    if (patch.creditLimitPaise !== undefined && patch.creditLimitPaise < 0) throw new AppError('VALIDATION_FAILED', 'Credit limit cannot be negative');
    const row = await this.prisma.agent.update({ where: { id }, data: { ...patch, name: patch.name?.trim() } });
    await this.audit.record({ actorId: actor.sub, action: 'agent.update', entityType: 'agent', entityId: id, before, after: row });
    return row;
  }

  async listAgents() {
    const rows = await this.prisma.agent.findMany({ orderBy: { createdAt: 'desc' }, take: 300, include: { _count: { select: { members: true } } } });
    return rows.map((a) => ({ ...a, availablePaise: availablePaise(a), creditUsedPaise: creditUsedPaise(a) }));
  }

  async agentDetail(id: string) {
    const a = await this.prisma.agent.findUnique({ where: { id }, include: { members: true } });
    if (!a) throw new AppError('NOT_FOUND', 'Agent not found');
    const contacts = await this.directory.getContacts(a.members.map((m) => m.userId));
    return {
      ...a,
      availablePaise: availablePaise(a),
      creditUsedPaise: creditUsedPaise(a),
      members: a.members.map((m) => ({ ...m, name: contacts.get(m.userId)?.name ?? null, phone: contacts.get(m.userId)?.phone ?? null })),
      rates: await this.pricingRules.listForAgent(id),
    };
  }

  // -- members ----------------------------------------------------------------------------------------

  /** The person must already have a customer account (they sign in once with their phone). */
  async addMember(actorId: string, agentId: string, phone: string, role: AgentRole) {
    const normalized = normalizePhone(phone);
    if (!normalized) throw new AppError('VALIDATION_FAILED', 'That phone number is not valid');
    if (!(await this.prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Agent not found');
    const user = await this.directory.findByPhone(normalized);
    if (!user) throw new AppError('NOT_FOUND', 'No customer account uses that number yet. Ask them to sign in to AnytymFly once, then add them.');
    const existing = await this.prisma.agentMember.findUnique({ where: { userId: user.userId } });
    if (existing && existing.agentId !== agentId) throw new AppError('CONFLICT', 'That person already belongs to another agent');
    const row = existing
      ? await this.prisma.agentMember.update({ where: { id: existing.id }, data: { role } })
      : await this.prisma.agentMember.create({ data: { id: uuid7(), agentId, userId: user.userId, role } });
    await this.audit.record({ actorId, action: 'agent.member.set', entityType: 'agent', entityId: agentId, after: { userId: user.userId, role } });
    return row;
  }

  async removeMember(actorId: string, agentId: string, userId: string) {
    const m = await this.prisma.agentMember.findUnique({ where: { userId } });
    if (!m || m.agentId !== agentId) throw new AppError('NOT_FOUND', 'Member not found');
    if (m.role === 'OWNER' && (await this.prisma.agentMember.count({ where: { agentId, role: 'OWNER' } })) <= 1) throw new AppError('CONFLICT', 'An agent needs at least one owner');
    await this.prisma.agentMember.delete({ where: { id: m.id } });
    await this.audit.record({ actorId, action: 'agent.member.remove', entityType: 'agent', entityId: agentId, before: { userId } });
  }

  /** The caller's membership; throws if they are not part of an active agent. */
  async membership(userId: string, opts: { roles?: AgentRole[] } = {}) {
    const m = await this.prisma.agentMember.findUnique({ where: { userId }, include: { agent: true } });
    if (!m) throw new AppError('FORBIDDEN', 'You are not part of a travel-agent account');
    if (m.agent.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'Your agent account is suspended');
    if (opts.roles && !opts.roles.includes(m.role as AgentRole)) throw new AppError('FORBIDDEN', 'Only the agent owner can do that');
    return m;
  }

  async me(userId: string) {
    const m = await this.prisma.agentMember.findUnique({ where: { userId }, include: { agent: true } });
    if (!m) return null;
    const a = m.agent;
    return { role: m.role, agent: { id: a.id, name: a.name, status: a.status, balancePaise: a.balancePaise, creditLimitPaise: a.creditLimitPaise, creditUsedPaise: creditUsedPaise(a), availablePaise: availablePaise(a) } };
  }

  async members(agentId: string) {
    const rows = await this.prisma.agentMember.findMany({ where: { agentId }, orderBy: { createdAt: 'asc' } });
    const contacts = await this.directory.getContacts(rows.map((r) => r.userId));
    return rows.map((r) => ({ ...r, name: contacts.get(r.userId)?.name ?? null, phone: contacts.get(r.userId)?.phone ?? null }));
  }

  // -- net-rate pricing -----------------------------------------------------------------------------------

  /** Ops sets an agent's markup for a scope. It replaces the retail service charge for that agent only. */
  async setNetRate(actor: AuthUser, agentId: string, input: NetRateInput) {
    if (!(await this.prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Agent not found');
    return this.pricingRules.createMarkupRule(actor, { ...input, agentId, priority: 0 });
  }

  removeNetRate(actor: AuthUser, agentId: string, ruleId: string) {
    return this.pricingRules.deactivateAgentRule(actor, agentId, ruleId);
  }

  /** A signed quote priced at the caller's agent's net rates. Booking and payment then work as for any quote. */
  async quote(userId: string, req: QuoteRequest): Promise<CustomerQuote> {
    const m = await this.membership(userId);
    return this.quotes.create(req, userId, { agentId: m.agentId });
  }

  // -- the wallet ------------------------------------------------------------------------------------------

  /**
   * Moves the wallet by `amountPaise` (signed) and writes the ledger row, in one transaction. A spend fails (and
   * changes nothing) if it would take the balance past the credit limit. Returns undefined if `reference` already posted.
   */
  private async post(tx: Tx, args: { agentId: string; type: LedgerType; amountPaise: number; reference: string; bookingId?: string; bookingRef?: string; note?: string; createdBy?: string }): Promise<{ balanceAfter: number } | undefined> {
    if (await tx.agentLedgerEntry.findUnique({ where: { reference: args.reference }, select: { id: true } })) return undefined;
    const rows =
      args.amountPaise < 0
        ? await tx.$queryRaw<Array<{ balancePaise: number }>>(Prisma.sql`UPDATE agents SET "balancePaise" = "balancePaise" + ${args.amountPaise}, "updatedAt" = now() WHERE id = ${args.agentId}::uuid AND status = 'ACTIVE' AND "balancePaise" + ${args.amountPaise} >= -"creditLimitPaise" RETURNING "balancePaise"`)
        : await tx.$queryRaw<Array<{ balancePaise: number }>>(Prisma.sql`UPDATE agents SET "balancePaise" = "balancePaise" + ${args.amountPaise}, "updatedAt" = now() WHERE id = ${args.agentId}::uuid RETURNING "balancePaise"`);
    if (rows.length !== 1) throw new AppError('VALIDATION_FAILED', 'Your agent wallet does not have enough balance or credit left for this booking');
    const balanceAfter = rows[0]!.balancePaise;
    await tx.agentLedgerEntry.create({
      data: { id: uuid7(), agentId: args.agentId, type: args.type, amountPaise: args.amountPaise, balanceAfter, reference: args.reference, bookingId: args.bookingId, bookingRef: args.bookingRef, note: args.note, createdBy: args.createdBy },
    });
    return { balanceAfter };
  }

  /** Finance adds money to an agent's wallet. `key` makes a retried request post once. */
  async topUp(actor: AuthUser, agentId: string, amountPaise: number, note: string | undefined, key: string) {
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 100_000_000_00) throw new AppError('VALIDATION_FAILED', 'Top-up must be INR 1 to INR 10 crore');
    if (!(await this.prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Agent not found');
    const posted = await this.prisma.inTransaction((tx) => this.post(tx, { agentId, type: 'TOPUP', amountPaise, reference: `topup:${agentId}:${key}`, note, createdBy: actor.sub }));
    if (posted) await this.audit.record({ actorId: actor.sub, action: 'agent.wallet.topup', entityType: 'agent', entityId: agentId, after: { amountPaise, note } });
    return this.me2(agentId);
  }

  /** A signed correction (e.g. a chargeback or a mistaken top-up). Needs a reason. */
  async adjust(actor: AuthUser, agentId: string, amountPaise: number, note: string, key: string) {
    if (!Number.isSafeInteger(amountPaise) || amountPaise === 0) throw new AppError('VALIDATION_FAILED', 'Adjustment cannot be zero');
    if (!note.trim()) throw new AppError('VALIDATION_FAILED', 'Say why the wallet is being adjusted');
    if (!(await this.prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Agent not found');
    const posted = await this.prisma.inTransaction((tx) => this.post(tx, { agentId, type: 'ADJUSTMENT', amountPaise, reference: `adjust:${agentId}:${key}`, note, createdBy: actor.sub }));
    if (posted) await this.audit.record({ actorId: actor.sub, action: 'agent.wallet.adjust', entityType: 'agent', entityId: agentId, after: { amountPaise, note } });
    return this.me2(agentId);
  }

  private async me2(agentId: string) {
    const a = await this.prisma.agent.findUniqueOrThrow({ where: { id: agentId } });
    return { id: a.id, balancePaise: a.balancePaise, creditLimitPaise: a.creditLimitPaise, availablePaise: availablePaise(a), creditUsedPaise: creditUsedPaise(a) };
  }

  ledger(agentId: string, take = 100) {
    return this.prisma.agentLedgerEntry.findMany({ where: { agentId }, orderBy: { createdAt: 'desc' }, take: Math.min(take, 300) });
  }

  // -- paying for a booking from the wallet ---------------------------------------------------------------------

  /** The agent puts their held booking on the wallet. Safe to retry: it debits once and finishes the payment. */
  async chargeBooking(userId: string, bookingRef: string) {
    const m = await this.membership(userId);
    const found = await this.bookings.findByRef(bookingRef);
    if (!found || found.userId !== userId) throw new AppError('NOT_FOUND', 'Booking not found');
    const reference = bookingReference(found.id);

    if (await this.prisma.agentLedgerEntry.findUnique({ where: { reference }, select: { id: true } })) {
      await this.payments.chargeOnAccount(userId, found.id); // a retry: finish what a crash may have left half-done
      return { outcome: 'CHARGED' as const, bookingRef };
    }

    const booking = await this.bookings.payable(found.id);
    if (!['HELD', 'PAYMENT_PENDING'].includes(booking.status)) throw new AppError('CONFLICT', 'Only a booking that is waiting for payment can be paid from the agent wallet');
    if (booking.holdExpiresAt && booking.holdExpiresAt.getTime() <= Date.now()) throw new AppError('INV_HOLD_EXPIRED', 'Your booking window has expired. Please start again.');
    if (!canSpend(m.agent, booking.totalPaise)) throw new AppError('VALIDATION_FAILED', 'Your agent wallet does not have enough balance or credit left for this booking');

    try {
      await this.prisma.inTransaction((tx) => this.post(tx, { agentId: m.agentId, type: 'BOOKING', amountPaise: -booking.totalPaise, reference, bookingId: booking.id, bookingRef, createdBy: userId }));
    } catch (err) {
      if (isUniqueViolation(err)) return { outcome: 'CHARGED' as const, bookingRef }; // a parallel request debited first
      throw err;
    }
    try {
      await this.payments.chargeOnAccount(userId, booking.id);
    } catch (err) {
      // The booking could not be settled: the debit never really happened, so take it back.
      await this.prisma.inTransaction(async (tx) => {
        const entry = await tx.agentLedgerEntry.findUnique({ where: { reference } });
        if (!entry) return;
        await tx.agentLedgerEntry.delete({ where: { id: entry.id } });
        await tx.$executeRaw(Prisma.sql`UPDATE agents SET "balancePaise" = "balancePaise" - ${entry.amountPaise}, "updatedAt" = now() WHERE id = ${entry.agentId}::uuid`);
      }).catch(() => undefined);
      throw err;
    }
    return { outcome: 'CHARGED' as const, bookingRef };
  }

  /** A refund on a wallet-paid booking goes back to the wallet (once per refund, never more than the booking took). */
  async onRefundProcessed(bookingId: string, refundId: string, amountPaise: number): Promise<void> {
    const debit = await this.prisma.agentLedgerEntry.findUnique({ where: { reference: bookingReference(bookingId) } });
    if (!debit) return;
    try {
      await this.prisma.inTransaction(async (tx) => {
        const returned = await tx.agentLedgerEntry.aggregate({ where: { bookingId, type: 'REFUND' }, _sum: { amountPaise: true } });
        const back = refundableBack(-debit.amountPaise, returned._sum.amountPaise ?? 0, amountPaise);
        if (back <= 0) return;
        await this.post(tx, { agentId: debit.agentId, type: 'REFUND', amountPaise: back, reference: refundReference(refundId), bookingId, bookingRef: debit.bookingRef ?? undefined });
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err; // a concurrent delivery of the same event already posted it
    }
  }
}
