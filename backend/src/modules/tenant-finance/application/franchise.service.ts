import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { activationBlockers, canMove, paymentsOutstanding, validateSchedule, type ScheduleItem, type Stage } from '../domain/franchise';

export interface FranchiseTermsInput {
  joiningFeePaise?: number;
  schedule?: ScheduleItem[];
  installmentsAllowed?: boolean;
  joiningFeeRefundable?: boolean;
  depositPaise?: number;
  depositRefundable?: boolean;
  requiredDocuments?: string[];
}

export type PayMethod = 'BANK_TRANSFER' | 'MANUAL' | 'GATEWAY';

const wholeRupees = (v: number, what: string): void => {
  if (!Number.isInteger(v) || v < 0 || v % 100 !== 0) throw new AppError('VALIDATION_FAILED', `${what} must be a whole-rupee amount`);
};

/**
 * Franchise commercial management: the one-time joining fee (optionally in instalments), the refundable security deposit
 * (a separate append-only history), the required documents and the stage the franchise is in. Fees and deposits are
 * recorded in commercial_payments, never mixed with booking money or the wallet ledger.
 */
@Injectable()
export class FranchiseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async assertFranchise(tenantId: string, tx: Tx | PrismaService = this.prisma) {
    const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { type: true, status: true, agreementAcceptedAt: true } });
    if (!t) throw new AppError('NOT_FOUND', 'Business not found');
    if (t.type !== 'FRANCHISE') throw new AppError('CONFLICT', 'This applies to franchises only');
    return t;
  }

  /** The profile, created on first use. Stage follows the business's current status so existing franchises keep working. */
  async ensure(tenantId: string, tx: Tx | PrismaService = this.prisma) {
    const t = await this.assertFranchise(tenantId, tx);
    const found = await tx.franchiseProfile.findUnique({ where: { tenantId } });
    if (found) return found;
    const stage = ({ ACTIVE: 'ACTIVE', SUSPENDED: 'SUSPENDED', TERMINATED: 'TERMINATED', PENDING: 'PENDING_APPROVAL' } as const)[t.status];
    return tx.franchiseProfile.upsert({ where: { tenantId }, create: { tenantId, stage }, update: {} });
  }

  async get(tenantId: string) {
    const profile = await this.ensure(tenantId);
    const [installments, documents, deposit, payments, territories, t] = await Promise.all([
      this.prisma.franchiseFeeInstallment.findMany({ where: { tenantId }, orderBy: { seq: 'asc' } }),
      this.prisma.franchiseDocument.findMany({ where: { tenantId }, orderBy: { name: 'asc' } }),
      this.prisma.franchiseDepositTransaction.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.commercialPayment.findMany({ where: { tenantId, type: { in: ['FRANCHISE_JOINING_FEE', 'FRANCHISE_SECURITY_DEPOSIT'] } }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.territoryAssignment.findMany({ where: { tenantId, status: 'ACTIVE' }, include: { territory: true } }),
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { agreementAcceptedAt: true } }),
    ]);
    const heldPaise = await this.depositBalance(tenantId);
    const required = (profile.requiredDocuments as string[]) ?? [];
    const state = { stage: profile.stage as Stage, agreementAccepted: !!t.agreementAcceptedAt, installments, depositRequiredPaise: profile.depositPaise, depositHeldPaise: heldPaise, requiredDocuments: required, documents, activeTerritories: territories.length };
    const paid = payments.filter((p) => p.type === 'FRANCHISE_JOINING_FEE' && p.status === 'SUCCEEDED');
    const feePaidPaise = paid.filter((p) => p.direction === 'IN').reduce((n, p) => n + p.amountPaise, 0) - paid.filter((p) => p.direction === 'OUT').reduce((n, p) => n + p.amountPaise, 0);
    return { profile, installments, documents, deposit: { requiredPaise: profile.depositPaise, heldPaise, refundable: profile.depositRefundable, history: deposit }, payments, territories, feePaidPaise, blockers: activationBlockers(state) };
  }

  async depositBalance(tenantId: string, tx: Tx | PrismaService = this.prisma): Promise<number> {
    const last = await tx.franchiseDepositTransaction.findFirst({ where: { tenantId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { balanceAfterPaise: true } });
    return last?.balanceAfterPaise ?? 0;
  }

  // -- terms ---------------------------------------------------------------------------------------------

  async setTerms(actor: AuthUser, tenantId: string, i: FranchiseTermsInput) {
    const before = await this.ensure(tenantId);
    if (before.stage === 'TERMINATED') throw new AppError('CONFLICT', 'This franchise is terminated');
    const fee = i.joiningFeePaise ?? before.joiningFeePaise;
    const deposit = i.depositPaise ?? before.depositPaise;
    wholeRupees(fee, 'The joining fee');
    wholeRupees(deposit, 'The security deposit');
    const docs = i.requiredDocuments === undefined ? undefined : [...new Set(i.requiredDocuments.map((d) => d.trim()).filter(Boolean))];
    if (docs?.some((d) => d.length > 80 || /[<>]/.test(d))) throw new AppError('VALIDATION_FAILED', 'A document name is up to 80 characters, without < or >');
    const installmentsAllowed = i.installmentsAllowed ?? before.installmentsAllowed;

    return this.prisma.inTransaction(async (tx) => {
      const existing = await tx.franchiseFeeInstallment.findMany({ where: { tenantId } });
      const settled = existing.filter((x) => x.status === 'PAID' || x.status === 'WAIVED');
      if (i.schedule !== undefined || i.joiningFeePaise !== undefined) {
        if (settled.length && (i.schedule !== undefined || fee !== before.joiningFeePaise)) throw new AppError('CONFLICT', 'A joining-fee payment has already been settled. The fee and its schedule can no longer change.');
        const schedule = i.schedule ?? (fee ? [{ amountPaise: fee, dueDate: before.feeDueDate?.toISOString().slice(0, 10) ?? new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10) }] : []);
        const problem = validateSchedule(fee, schedule, installmentsAllowed);
        if (problem) throw new AppError('VALIDATION_FAILED', problem);
        await tx.franchiseFeeInstallment.deleteMany({ where: { tenantId, status: 'PENDING' } });
        for (const [k, s] of schedule.entries()) await tx.franchiseFeeInstallment.create({ data: { id: uuid7(), tenantId, seq: k + 1, amountPaise: s.amountPaise, dueDate: new Date(`${s.dueDate}T00:00:00Z`) } });
      } else if (!installmentsAllowed && existing.filter((x) => x.status === 'PENDING').length > 1) {
        throw new AppError('VALIDATION_FAILED', 'Instalments are not allowed, but the schedule has several payments. Replace the schedule.');
      }
      const dueDate = i.schedule?.length ? new Date(`${i.schedule[i.schedule.length - 1]!.dueDate}T00:00:00Z`) : undefined;
      const after = await tx.franchiseProfile.update({
        where: { tenantId },
        data: { joiningFeePaise: fee, depositPaise: deposit, installmentsAllowed, joiningFeeRefundable: i.joiningFeeRefundable, depositRefundable: i.depositRefundable, requiredDocuments: docs as Prisma.InputJsonValue | undefined, feeDueDate: dueDate, updatedBy: actor.sub },
      });
      for (const name of docs ?? []) await tx.franchiseDocument.upsert({ where: { tenantId_name: { tenantId, name } }, create: { id: uuid7(), tenantId, name }, update: {} });
      await this.syncStage(tx, tenantId);
      await this.audit.record({ actorId: actor.sub, action: 'franchise.terms.set', entityType: 'Tenant', entityId: tenantId, before, after }, tx);
      return after;
    });
  }

  // -- stage ---------------------------------------------------------------------------------------------

  /** Between approval and activation the stage tracks whether money is still owed. */
  private async syncStage(tx: Tx, tenantId: string): Promise<void> {
    const p = await tx.franchiseProfile.findUniqueOrThrow({ where: { tenantId } });
    if (p.stage !== 'APPROVED' && p.stage !== 'PAYMENT_PENDING') return;
    const installments = await tx.franchiseFeeInstallment.findMany({ where: { tenantId }, select: { status: true } });
    const owed = paymentsOutstanding({ installments, depositRequiredPaise: p.depositPaise, depositHeldPaise: await this.depositBalance(tenantId, tx) });
    const next: Stage = owed ? 'PAYMENT_PENDING' : 'APPROVED';
    if (next !== p.stage) await tx.franchiseProfile.update({ where: { tenantId }, data: { stage: next } });
  }

  async approve(actor: AuthUser, tenantId: string) {
    const p = await this.ensure(tenantId);
    if (p.stage !== 'PENDING_APPROVAL') throw new AppError('CONFLICT', 'This franchise has already been approved');
    return this.prisma.inTransaction(async (tx) => {
      const after = await tx.franchiseProfile.update({ where: { tenantId }, data: { stage: 'APPROVED', approvedBy: actor.sub, approvedAt: new Date() } });
      await this.syncStage(tx, tenantId);
      await this.audit.record({ actorId: actor.sub, action: 'franchise.approve', entityType: 'Tenant', entityId: tenantId, before: p, after }, tx);
      return tx.franchiseProfile.findUniqueOrThrow({ where: { tenantId } });
    });
  }

  /** Why the franchise cannot be switched on yet (null = it can). Used by the business activation check. */
  async activationBlocker(tenantId: string): Promise<string | null> {
    const state = await this.get(tenantId);
    return state.blockers.length ? `Franchise not ready: ${state.blockers.join('; ')}.` : null;
  }

  /** Called by the business status change so the franchise stage never disagrees with the business. */
  async onStatus(tenantId: string, status: 'ACTIVE' | 'SUSPENDED' | 'TERMINATED', reason?: string): Promise<void> {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { type: true } });
    if (t?.type !== 'FRANCHISE') return;
    await this.ensure(tenantId);
    await this.prisma.franchiseProfile.update({ where: { tenantId }, data: { stage: status, stageReason: reason ?? null } });
  }

  async terminate(actor: AuthUser, tenantId: string, reason: string) {
    if (!reason?.trim()) throw new AppError('VALIDATION_FAILED', 'A reason is required to terminate a franchise');
    const p = await this.ensure(tenantId);
    if (!canMove(p.stage as Stage, 'TERMINATED')) throw new AppError('CONFLICT', 'This franchise is already terminated');
    return this.prisma.inTransaction(async (tx) => {
      await tx.tenant.update({ where: { id: tenantId }, data: { status: 'TERMINATED', suspendedAt: new Date(), suspendReason: reason.trim() } });
      const now = new Date();
      await tx.territoryAssignment.updateMany({ where: { tenantId, status: 'ACTIVE' }, data: { status: 'ENDED', endedAt: now, endReason: 'Franchise terminated' } });
      const after = await tx.franchiseProfile.update({ where: { tenantId }, data: { stage: 'TERMINATED', stageReason: reason.trim() } });
      await this.audit.record({ actorId: actor.sub, action: 'franchise.terminate', entityType: 'Tenant', entityId: tenantId, before: p, after }, tx);
      return after;
    });
  }

  // -- joining fee ---------------------------------------------------------------------------------------

  /** Staff record a fee instalment received outside the gateway. Retrying with the same key changes nothing. */
  async recordInstallmentPayment(actor: AuthUser, tenantId: string, installmentId: string, i: { method: Exclude<PayMethod, 'GATEWAY'>; reference: string }) {
    await this.ensure(tenantId);
    if (!i.reference?.trim()) throw new AppError('VALIDATION_FAILED', 'Enter the bank reference or receipt number');
    return this.prisma.inTransaction(async (tx) => {
      // Two people recording the same instalment at once: the second waits here, then sees it paid.
      await tx.$executeRaw`SELECT 1 FROM franchise_fee_installments WHERE id = ${installmentId}::uuid AND "tenantId" = ${tenantId}::uuid FOR UPDATE`;
      const inst = await tx.franchiseFeeInstallment.findFirst({ where: { id: installmentId, tenantId } });
      if (!inst) throw new AppError('NOT_FOUND', 'Payment not found');
      if (inst.status === 'PAID') return inst; // replay
      if (inst.status !== 'PENDING') throw new AppError('CONFLICT', `This payment is ${inst.status.toLowerCase()}`);
      const pay = await tx.commercialPayment.create({ data: { id: uuid7(), tenantId, type: 'FRANCHISE_JOINING_FEE', method: i.method, status: 'SUCCEEDED', amountPaise: inst.amountPaise, reference: i.reference.trim(), idempotencyKey: `fee-installment:${inst.id}:manual`, targetType: 'INSTALLMENT', targetId: inst.id, recordedBy: actor.sub, paidAt: new Date() } });
      await this.settleInstallment(tx, pay.id, actor.sub);
      return tx.franchiseFeeInstallment.findUniqueOrThrow({ where: { id: inst.id } });
    });
  }

  /** Marks an instalment paid from a SUCCEEDED payment. Shared by manual recording and the verified gateway path. */
  async settleInstallment(tx: Tx, paymentId: string, actorId?: string): Promise<void> {
    const pay = await tx.commercialPayment.findUniqueOrThrow({ where: { id: paymentId } });
    if (pay.status !== 'SUCCEEDED' || pay.type !== 'FRANCHISE_JOINING_FEE' || !pay.targetId) throw new AppError('CONFLICT', 'Not a settled joining-fee payment');
    const { count } = await tx.franchiseFeeInstallment.updateMany({ where: { id: pay.targetId, tenantId: pay.tenantId, status: 'PENDING', amountPaise: pay.amountPaise }, data: { status: 'PAID', paidAt: pay.paidAt ?? new Date(), paymentId } });
    if (count === 1) {
      await this.syncStage(tx, pay.tenantId);
      await this.audit.record({ actorId: actorId ?? '00000000-0000-0000-0000-000000000000', action: 'franchise.fee.paid', entityType: 'Tenant', entityId: pay.tenantId, after: { installmentId: pay.targetId, amountPaise: pay.amountPaise } }, tx);
    }
  }

  async waiveInstallment(actor: AuthUser, tenantId: string, installmentId: string, reason: string) {
    if (!reason?.trim()) throw new AppError('VALIDATION_FAILED', 'A reason is required to waive a payment');
    return this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.franchiseFeeInstallment.updateMany({ where: { id: installmentId, tenantId, status: 'PENDING' }, data: { status: 'WAIVED', waivedReason: reason.trim() } });
      if (count !== 1) throw new AppError('CONFLICT', 'Only an unpaid payment can be waived');
      await this.syncStage(tx, tenantId);
      await this.audit.record({ actorId: actor.sub, action: 'franchise.fee.waive', entityType: 'Tenant', entityId: tenantId, after: { installmentId, reason } }, tx);
    });
  }

  /** Refunds part of the joining fee, only when the franchise's terms say it is refundable and never more than was paid. */
  async refundJoiningFee(actor: AuthUser, tenantId: string, amountPaise: number, reason: string, key: string) {
    const p = await this.ensure(tenantId);
    if (!p.joiningFeeRefundable) throw new AppError('CONFLICT', 'The joining fee for this franchise is not refundable');
    wholeRupees(amountPaise, 'The refund');
    if (amountPaise <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount to refund');
    if (!reason?.trim() || !key?.trim()) throw new AppError('VALIDATION_FAILED', 'A reason and a reference are required');
    return this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM franchise_profiles WHERE "tenantId" = ${tenantId}::uuid FOR UPDATE`;
      const dup = await tx.commercialPayment.findUnique({ where: { idempotencyKey: `fee-refund:${tenantId}:${key.trim()}` } });
      if (dup) return dup;
      const rows = await tx.commercialPayment.findMany({ where: { tenantId, type: 'FRANCHISE_JOINING_FEE', status: 'SUCCEEDED' }, select: { direction: true, amountPaise: true } });
      const net = rows.reduce((n, r) => n + (r.direction === 'IN' ? r.amountPaise : -r.amountPaise), 0);
      if (amountPaise > net) throw new AppError('CONFLICT', `Only ₹${net / 100} of the joining fee is left to refund`);
      const out = await tx.commercialPayment.create({ data: { id: uuid7(), tenantId, type: 'FRANCHISE_JOINING_FEE', direction: 'OUT', method: 'MANUAL', status: 'SUCCEEDED', amountPaise, reference: key.trim(), idempotencyKey: `fee-refund:${tenantId}:${key.trim()}`, note: reason.trim(), recordedBy: actor.sub, paidAt: new Date() } });
      await this.audit.record({ actorId: actor.sub, action: 'franchise.fee.refund', entityType: 'Tenant', entityId: tenantId, after: { amountPaise, reason } }, tx);
      return out;
    });
  }

  // -- security deposit ---------------------------------------------------------------------------------

  /** Appends one deposit row under a per-franchise lock. `reference` makes every movement idempotent. */
  private async depositMove(tx: Tx, p: { tenantId: string; kind: 'COLLECTED' | 'REFUNDED' | 'ADJUSTED' | 'FORFEITED'; amountPaise: number; reference: string; note?: string; paymentId?: string; actorId?: string }) {
    await tx.$executeRaw`SELECT 1 FROM franchise_profiles WHERE "tenantId" = ${p.tenantId}::uuid FOR UPDATE`;
    const dup = await tx.franchiseDepositTransaction.findUnique({ where: { reference: p.reference } });
    if (dup) {
      if (dup.tenantId !== p.tenantId) throw new AppError('CONFLICT', 'Reference already used');
      return { applied: false, row: dup };
    }
    const balance = await this.depositBalance(p.tenantId, tx);
    const after = balance + p.amountPaise;
    if (after < 0) throw new AppError('CONFLICT', `Only ₹${balance / 100} is held as deposit`);
    const row = await tx.franchiseDepositTransaction.create({ data: { id: uuid7(), tenantId: p.tenantId, kind: p.kind, amountPaise: p.amountPaise, balanceAfterPaise: after, paymentId: p.paymentId, reference: p.reference, note: p.note, createdBy: p.actorId } });
    return { applied: true, row };
  }

  async collectDeposit(actor: AuthUser, tenantId: string, i: { amountPaise: number; method: Exclude<PayMethod, 'GATEWAY'>; reference: string }) {
    const prof = await this.ensure(tenantId);
    wholeRupees(i.amountPaise, 'The deposit');
    if (i.amountPaise <= 0) throw new AppError('VALIDATION_FAILED', 'Enter the amount received');
    if (!i.reference?.trim()) throw new AppError('VALIDATION_FAILED', 'Enter the bank reference or receipt number');
    return this.prisma.inTransaction(async (tx) => {
      const held = await this.depositBalance(tenantId, tx);
      if (held + i.amountPaise > prof.depositPaise) throw new AppError('CONFLICT', `The deposit due is ₹${prof.depositPaise / 100}; ₹${held / 100} is already held`);
      const pay = await tx.commercialPayment.upsert({
        where: { idempotencyKey: `deposit:${tenantId}:${i.reference.trim()}` },
        create: { id: uuid7(), tenantId, type: 'FRANCHISE_SECURITY_DEPOSIT', method: i.method, status: 'SUCCEEDED', amountPaise: i.amountPaise, reference: i.reference.trim(), idempotencyKey: `deposit:${tenantId}:${i.reference.trim()}`, targetType: 'DEPOSIT', recordedBy: actor.sub, paidAt: new Date() },
        update: {},
      });
      const r = await this.settleDeposit(tx, pay.id, actor.sub);
      return r;
    });
  }

  /** Credits the deposit from a SUCCEEDED payment (manual or verified gateway payment). Replays are harmless. */
  async settleDeposit(tx: Tx, paymentId: string, actorId?: string) {
    const pay = await tx.commercialPayment.findUniqueOrThrow({ where: { id: paymentId } });
    if (pay.status !== 'SUCCEEDED' || pay.type !== 'FRANCHISE_SECURITY_DEPOSIT') throw new AppError('CONFLICT', 'Not a settled deposit payment');
    const r = await this.depositMove(tx, { tenantId: pay.tenantId, kind: 'COLLECTED', amountPaise: pay.amountPaise, reference: `pay:${pay.id}`, paymentId: pay.id, note: pay.note ?? undefined, actorId });
    if (r.applied) {
      await this.syncStage(tx, pay.tenantId);
      await this.audit.record({ actorId: actorId ?? '00000000-0000-0000-0000-000000000000', action: 'franchise.deposit.collected', entityType: 'Tenant', entityId: pay.tenantId, after: { amountPaise: pay.amountPaise } }, tx);
    }
    return r.row;
  }

  /** Records the deposit leaving, from a SUCCEEDED outgoing payment (a verified gateway refund). Replays are harmless. */
  async settleDepositRefund(tx: Tx, paymentId: string) {
    const pay = await tx.commercialPayment.findUniqueOrThrow({ where: { id: paymentId } });
    if (pay.status !== 'SUCCEEDED' || pay.type !== 'FRANCHISE_SECURITY_DEPOSIT' || pay.direction !== 'OUT') throw new AppError('CONFLICT', 'Not a settled deposit refund');
    const r = await this.depositMove(tx, { tenantId: pay.tenantId, kind: 'REFUNDED', amountPaise: -pay.amountPaise, reference: `pay:${pay.id}`, paymentId: pay.id, note: pay.note ?? undefined, actorId: pay.recordedBy ?? undefined });
    return r.row;
  }

  /** A deposit is returned only once the franchise has ended, and only when its terms say it is refundable. */
  async refundDeposit(actor: AuthUser, tenantId: string, i: { amountPaise: number; reason: string; reference: string }) {
    const prof = await this.ensure(tenantId);
    if (!prof.depositRefundable) throw new AppError('CONFLICT', 'The deposit for this franchise is not refundable');
    if (prof.stage !== 'TERMINATED') throw new AppError('CONFLICT', 'The deposit can be refunded after the franchise is terminated');
    wholeRupees(i.amountPaise, 'The refund');
    if (i.amountPaise <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount to refund');
    if (!i.reason?.trim() || !i.reference?.trim()) throw new AppError('VALIDATION_FAILED', 'A reason and a reference are required');
    return this.prisma.inTransaction(async (tx) => {
      const ref = `deposit-refund:${tenantId}:${i.reference.trim()}`;
      const pay = await tx.commercialPayment.upsert({
        where: { idempotencyKey: ref },
        create: { id: uuid7(), tenantId, type: 'FRANCHISE_SECURITY_DEPOSIT', direction: 'OUT', method: 'MANUAL', status: 'SUCCEEDED', amountPaise: i.amountPaise, reference: i.reference.trim(), idempotencyKey: ref, targetType: 'DEPOSIT', note: i.reason.trim(), recordedBy: actor.sub, paidAt: new Date() },
        update: {},
      });
      const r = await this.depositMove(tx, { tenantId, kind: 'REFUNDED', amountPaise: -i.amountPaise, reference: `pay:${pay.id}`, paymentId: pay.id, note: i.reason.trim(), actorId: actor.sub });
      if (r.applied) await this.audit.record({ actorId: actor.sub, action: 'franchise.deposit.refund', entityType: 'Tenant', entityId: tenantId, after: { amountPaise: i.amountPaise, reason: i.reason } }, tx);
      return r.row;
    });
  }

  /** A correction or a deduction (for example damages). Signed; recorded as its own row with a reason. */
  async adjustDeposit(actor: AuthUser, tenantId: string, i: { amountPaise: number; kind: 'ADJUSTED' | 'FORFEITED'; reason: string; reference: string }) {
    await this.ensure(tenantId);
    if (!Number.isInteger(i.amountPaise) || i.amountPaise === 0 || i.amountPaise % 100 !== 0) throw new AppError('VALIDATION_FAILED', 'Enter a non-zero whole-rupee amount');
    if (i.kind === 'FORFEITED' && i.amountPaise > 0) throw new AppError('VALIDATION_FAILED', 'A forfeit reduces the deposit: enter a negative amount');
    if (!i.reason?.trim() || !i.reference?.trim()) throw new AppError('VALIDATION_FAILED', 'A reason and a reference are required');
    return this.prisma.inTransaction(async (tx) => {
      const r = await this.depositMove(tx, { tenantId, kind: i.kind, amountPaise: i.amountPaise, reference: `adjust:${tenantId}:${i.reference.trim()}`, note: i.reason.trim(), actorId: actor.sub });
      if (r.applied) {
        await this.syncStage(tx, tenantId);
        await this.audit.record({ actorId: actor.sub, action: 'franchise.deposit.adjust', entityType: 'Tenant', entityId: tenantId, after: { amountPaise: i.amountPaise, kind: i.kind, reason: i.reason } }, tx);
      }
      return r.row;
    });
  }

  // -- documents -----------------------------------------------------------------------------------------

  async setDocumentStatus(actor: AuthUser, tenantId: string, name: string, status: 'PENDING' | 'RECEIVED' | 'VERIFIED' | 'REJECTED', note?: string) {
    await this.ensure(tenantId);
    const doc = await this.prisma.franchiseDocument.findUnique({ where: { tenantId_name: { tenantId, name } } });
    if (!doc) throw new AppError('NOT_FOUND', 'That document is not on the required list');
    if (status === 'REJECTED' && !note?.trim()) throw new AppError('VALIDATION_FAILED', 'Say why the document was rejected');
    const after = await this.prisma.franchiseDocument.update({ where: { id: doc.id }, data: { status, note: note?.trim() || null, verifiedBy: status === 'VERIFIED' ? actor.sub : null, verifiedAt: status === 'VERIFIED' ? new Date() : null } });
    await this.audit.record({ actorId: actor.sub, action: 'franchise.document', entityType: 'Tenant', entityId: tenantId, before: doc, after });
    return after;
  }
}
