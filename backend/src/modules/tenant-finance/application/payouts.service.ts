import { Injectable } from '@nestjs/common';
import { Prisma, TenantPayout } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { FieldCipher } from '../../../common/crypto/field-cipher';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { ACCOUNT_NUMBER, canMovePayout, checkRequest, DEFAULT_POLICY, IFSC, maskAccount, OPEN_STATUSES, type PayoutPolicy, type PayoutStatus } from '../domain/payouts';
import { LedgerService, num } from './ledger.service';

export interface BankInput {
  holderName: string;
  bankName: string;
  ifsc: string;
  accountNumber: string;
}

interface BankSnapshot {
  accountId: string;
  holderName: string;
  bankName: string;
  ifsc: string;
  last4: string;
  verified: boolean;
}

const text = (v: string | undefined, max: number, what: string): string => {
  const t = v?.trim();
  if (!t || t.length > max || /[<>]/.test(t)) throw new AppError('VALIDATION_FAILED', `${what} is required (up to ${max} characters, without < or >)`);
  return t;
};

/**
 * Paying earned money out to a business. Requesting locks the money in the ledger at once (a debit entry), staff approve,
 * process and complete it, and a rejection or failure returns the money with a reversal entry: no ledger row is ever
 * edited. The bank account is snapshotted onto the request, so changing it later never redirects an open payout.
 */
@Injectable()
export class PayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly cipher: FieldCipher,
  ) {}

  // -- what is available ----------------------------------------------------------------------------------

  /** Balance minus earnings still inside the settlement delay. Credit the platform extended is never payable. */
  async payable(tenantId: string, tx: Tx | PrismaService = this.prisma): Promise<number> {
    const w = await tx.tenantWallet.findUnique({ where: { tenantId }, select: { balancePaise: true } });
    return Math.max(0, num(w?.balancePaise ?? 0n) - (await this.heldPaise(tenantId, new Date(), tx)));
  }

  /** Earned money still inside its settlement delay: in the wallet, but not yet payable. */
  async heldPaise(tenantId: string, now = new Date(), tx: Tx | PrismaService = this.prisma): Promise<number> {
    const rows = await tx.bookingCommission.findMany({ where: { tenantId, status: 'EARNED', availableAt: { gt: now } }, select: { earningPaise: true, adjustmentPaise: true } });
    return rows.reduce((n, r) => n + Math.max(r.earningPaise + r.adjustmentPaise, 0), 0);
  }

  /** Every figure the wallet screen needs, each defined once. Nothing here mixes pending trips with money in the wallet. */
  async summary(tenantId: string) {
    const [wallet, pending, held, open, paid, payable] = await Promise.all([
      this.ledger.wallet(tenantId),
      this.prisma.bookingCommission.findMany({ where: { tenantId, status: 'PENDING' }, select: { earningPaise: true, adjustmentPaise: true } }),
      this.heldPaise(tenantId),
      this.prisma.tenantPayout.aggregate({ where: { tenantId, status: { in: [...OPEN_STATUSES] } }, _sum: { amountPaise: true }, _count: true }),
      this.prisma.tenantPayout.aggregate({ where: { tenantId, status: 'PAID' }, _sum: { amountPaise: true } }),
      this.payable(tenantId),
    ]);
    return {
      /** What the wallet holds right now (earned money, after payouts and clawbacks). */
      balancePaise: wallet.balancePaise,
      creditLimitPaise: wallet.creditLimitPaise,
      /** Commission on bookings whose trip has not happened yet. Not in the wallet. */
      pendingEarningsPaise: pending.reduce((n, r) => n + Math.max(r.earningPaise + r.adjustmentPaise, 0), 0),
      /** In the wallet, but inside the settlement delay. */
      heldPaise: held,
      /** What can be requested as a payout now. */
      withdrawablePaise: payable,
      /** Requested, approved or processing: already taken out of the wallet, not yet at the bank. */
      inFlightPaise: num(open._sum.amountPaise ?? 0n),
      openPayouts: open._count,
      paidOutPaise: num(paid._sum.amountPaise ?? 0n),
    };
  }

  // -- bank account ----------------------------------------------------------------------------------------

  async bankAccount(tenantId: string) {
    const a = await this.prisma.tenantBankAccount.findFirst({ where: { tenantId, status: 'ACTIVE' } });
    return a ? this.bankView(a) : null;
  }

  async bankHistory(tenantId: string) {
    return (await this.prisma.tenantBankAccount.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 20 })).map((a) => this.bankView(a));
  }

  /** A change replaces the account: the old row is retired (kept), the new one starts unverified and staff verify it. */
  async setBankAccount(t: TenantContext, i: BankInput) {
    const holderName = text(i.holderName, 100, 'Account holder name');
    const bankName = text(i.bankName, 100, 'Bank name');
    const ifsc = i.ifsc?.trim().toUpperCase();
    const number = i.accountNumber?.replace(/\s+/g, '');
    if (!ifsc || !IFSC.test(ifsc)) throw new AppError('VALIDATION_FAILED', 'The IFSC code is not valid (for example HDFC0001234)');
    if (!number || !ACCOUNT_NUMBER.test(number)) throw new AppError('VALIDATION_FAILED', 'The account number must be 9 to 18 digits');
    const enc = await this.cipher.encrypt(number);
    return this.prisma.inTransaction(async (tx) => {
      const old = await tx.tenantBankAccount.findFirst({ where: { tenantId: t.tenantId, status: 'ACTIVE' } });
      if (old) await tx.tenantBankAccount.update({ where: { id: old.id }, data: { status: 'RETIRED', retiredAt: new Date() } });
      const a = await tx.tenantBankAccount.create({ data: { id: uuid7(), tenantId: t.tenantId, holderName, bankName, ifsc, accountNumberEnc: enc, last4: number.slice(-4), createdBy: t.userId } });
      await this.audit.record({ actorId: t.userId, action: 'tenant.bank.set', entityType: 'Tenant', entityId: t.tenantId, before: old ? { last4: old.last4, ifsc: old.ifsc } : null, after: { last4: a.last4, ifsc: a.ifsc, holderName } }, tx);
      return this.bankView(a);
    });
  }

  /** Finance confirm the account really belongs to the business (for example a small test transfer). */
  async verifyBankAccount(actorId: string, tenantId: string) {
    const { count } = await this.prisma.tenantBankAccount.updateMany({ where: { tenantId, status: 'ACTIVE', verifiedAt: null }, data: { verifiedAt: new Date(), verifiedBy: actorId } });
    if (count !== 1) throw new AppError('CONFLICT', 'There is no unverified bank account to verify');
    await this.audit.record({ actorId, action: 'tenant.bank.verify', entityType: 'Tenant', entityId: tenantId });
    return this.bankAccount(tenantId);
  }

  private bankView(a: { id: string; holderName: string; bankName: string; ifsc: string; last4: string; status: string; verifiedAt: Date | null; createdAt: Date }) {
    return { id: a.id, holderName: a.holderName, bankName: a.bankName, ifsc: a.ifsc, accountNumber: maskAccount(a.last4), status: a.status, verified: !!a.verifiedAt, verifiedAt: a.verifiedAt, createdAt: a.createdAt };
  }

  // -- policy -----------------------------------------------------------------------------------------------

  async policyFor(tenantId: string): Promise<PayoutPolicy> {
    const rows = await this.prisma.payoutPolicy.findMany({ where: { OR: [{ tenantId }, { tenantId: null }] } });
    const p = rows.find((r) => r.tenantId === tenantId) ?? rows.find((r) => r.tenantId === null);
    return p ? { minPaise: p.minPaise, maxPaise: p.maxPaise, maxOpenRequests: p.maxOpenRequests, requireVerifiedBank: p.requireVerifiedBank, dualControl: p.dualControl } : DEFAULT_POLICY;
  }

  async policies() {
    const rows = await this.prisma.payoutPolicy.findMany({ orderBy: { updatedAt: 'desc' }, take: 300 });
    return { default: rows.find((r) => r.tenantId === null) ?? null, overrides: rows.filter((r) => r.tenantId !== null), builtIn: DEFAULT_POLICY };
  }

  /** tenantId null = the platform default; otherwise an override for one business. */
  async setPolicy(actorId: string, tenantId: string | null, i: Partial<PayoutPolicy>) {
    const base = tenantId ? await this.policyFor(tenantId) : (await this.policyFor('00000000-0000-0000-0000-000000000000'));
    const next = { ...base, ...i };
    const whole = (v: number | null, what: string) => { if (v !== null && (!Number.isInteger(v) || v < 0 || v % 100 !== 0)) throw new AppError('VALIDATION_FAILED', `${what} must be a whole-rupee amount`); };
    whole(next.minPaise, 'The minimum payout');
    whole(next.maxPaise, 'The maximum payout');
    if (next.maxPaise !== null && next.maxPaise < next.minPaise) throw new AppError('VALIDATION_FAILED', 'The maximum cannot be below the minimum');
    if (!Number.isInteger(next.maxOpenRequests) || next.maxOpenRequests < 1 || next.maxOpenRequests > 20) throw new AppError('VALIDATION_FAILED', 'Open requests: 1 to 20');
    if (tenantId && !(await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Business not found');
    const existing = await this.prisma.payoutPolicy.findFirst({ where: { tenantId } });
    const row = existing
      ? await this.prisma.payoutPolicy.update({ where: { id: existing.id }, data: { ...next, updatedBy: actorId } })
      : await this.prisma.payoutPolicy.create({ data: { id: uuid7(), tenantId, ...next, updatedBy: actorId } });
    await this.audit.record({ actorId, action: 'tenant.payout.policy', entityType: tenantId ? 'Tenant' : 'PayoutPolicy', entityId: tenantId ?? row.id, before: existing, after: row });
    return row;
  }

  // -- the payout itself ------------------------------------------------------------------------------------

  async request(t: TenantContext, amountPaise: number) {
    const id = uuid7();
    return this.prisma.inTransaction(async (tx) => {
      // Everything below runs under the wallet lock, so two requests at once cannot both spend the same money.
      await tx.$executeRaw`INSERT INTO tenant_wallets ("tenantId", "balancePaise", "creditLimitPaise", "updatedAt") VALUES (${t.tenantId}::uuid, 0, 0, now()) ON CONFLICT ("tenantId") DO NOTHING`;
      await tx.$executeRaw`SELECT 1 FROM tenant_wallets WHERE "tenantId" = ${t.tenantId}::uuid FOR UPDATE`;
      const policy = await this.policyFor(t.tenantId);
      const bank = await tx.tenantBankAccount.findFirst({ where: { tenantId: t.tenantId, status: 'ACTIVE' } });
      if (!bank) throw new AppError('CONFLICT', 'Add your bank account details before requesting a payout');
      if (policy.requireVerifiedBank && !bank.verifiedAt) throw new AppError('CONFLICT', 'Your bank account is waiting for verification by AnytymFly. You can request a payout once it is verified.');
      const open = await tx.tenantPayout.count({ where: { tenantId: t.tenantId, status: { in: [...OPEN_STATUSES] } } });
      const problem = checkRequest({ amountPaise, payablePaise: await this.payable(t.tenantId, tx), openRequests: open, policy });
      if (problem) throw new AppError(problem.startsWith('That is more') || problem.startsWith('You already') ? 'CONFLICT' : 'VALIDATION_FAILED', problem);

      const snapshot: BankSnapshot = { accountId: bank.id, holderName: bank.holderName, bankName: bank.bankName, ifsc: bank.ifsc, last4: bank.last4, verified: !!bank.verifiedAt };
      await this.ledger.post({ tenantId: t.tenantId, type: 'PAYOUT', amountPaise: -amountPaise, reference: `payout:${id}`, note: 'Payout requested', createdBy: t.userId }, tx);
      const p = await tx.tenantPayout.create({ data: { id, tenantId: t.tenantId, amountPaise: BigInt(amountPaise), requestedBy: t.userId, bankSnapshot: snapshot as unknown as Prisma.InputJsonValue } });
      await this.allocate(tx, p, amountPaise);
      await this.audit.record({ actorId: t.userId, action: 'tenant.payout.request', entityType: 'TenantPayout', entityId: id, after: { tenantId: t.tenantId, amountPaise, bank: `${bank.bankName} ${maskAccount(bank.last4)}` } }, tx);
      return this.view(p);
    });
  }

  /** The business takes back a request that staff have not touched yet. */
  async cancel(t: TenantContext, id: string) {
    const p = await this.prisma.tenantPayout.findFirst({ where: { id, tenantId: t.tenantId } });
    if (!p) throw new AppError('NOT_FOUND', 'Payout not found');
    return this.release(t.userId, id, 'REJECTED', 'Cancelled by the business', ['REQUESTED']);
  }

  async list(filter: { tenantId?: string; status?: string }) {
    const rows = await this.prisma.tenantPayout.findMany({ where: { tenantId: filter.tenantId, status: filter.status }, orderBy: { createdAt: 'desc' }, take: 200 });
    const names = new Map((await this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return rows.map((r) => ({ ...this.view(r), tenantName: names.get(r.tenantId) ?? null }));
  }

  /** Finance approve a request. The bank account it names must be verified when the policy says so. */
  async approve(actorId: string, id: string) {
    return this.prisma.inTransaction(async (tx) => {
      const p = await this.lock(tx, id);
      if (!canMovePayout(p.status as PayoutStatus, 'APPROVED') || p.status !== 'REQUESTED') throw new AppError('CONFLICT', 'This payout is not waiting for approval');
      const policy = await this.policyFor(p.tenantId);
      const snap = p.bankSnapshot as unknown as BankSnapshot | null;
      const acct = snap ? await tx.tenantBankAccount.findUnique({ where: { id: snap.accountId } }) : null;
      if (policy.requireVerifiedBank && !acct?.verifiedAt) throw new AppError('CONFLICT', 'The business\'s bank account has not been verified. Verify it first.');
      const after = await tx.tenantPayout.update({ where: { id }, data: { status: 'APPROVED', approvedBy: actorId, approvedAt: new Date() } });
      await this.audit.record({ actorId, action: 'tenant.payout.approve', entityType: 'TenantPayout', entityId: id }, tx);
      return this.view(after);
    });
  }

  /** The bank transfer has been started. */
  async startProcessing(actorId: string, id: string) {
    return this.move(actorId, id, 'APPROVED', { status: 'PROCESSING', processingBy: actorId, processingAt: new Date() }, 'tenant.payout.process', 'This payout is not approved yet');
  }

  /** Finance confirm the money reached the bank. With dual control, someone other than the approver must do this. */
  async complete(actorId: string, id: string, bankRef: string) {
    if (!bankRef?.trim()) throw new AppError('VALIDATION_FAILED', 'Enter the bank reference');
    return this.prisma.inTransaction(async (tx) => {
      const p = await this.lock(tx, id);
      if (p.status !== 'APPROVED' && p.status !== 'PROCESSING') throw new AppError('CONFLICT', p.status === 'REQUESTED' ? 'Approve this payout first' : 'This payout is not waiting for payment');
      if ((await this.policyFor(p.tenantId)).dualControl && p.approvedBy === actorId) throw new AppError('FORBIDDEN', 'A payout must be completed by someone other than the person who approved it');
      const after = await tx.tenantPayout.update({ where: { id }, data: { status: 'PAID', bankRef: bankRef.trim(), decidedBy: actorId, decidedAt: new Date() } });
      await this.settleAllocations(tx, id);
      await this.audit.record({ actorId, action: 'tenant.payout.paid', entityType: 'TenantPayout', entityId: id, after: { bankRef: bankRef.trim() } }, tx);
      return this.view(after);
    });
  }

  /** The bank rejected or lost the transfer: the money goes back to the wallet. */
  async fail(actorId: string, id: string, reason: string) {
    if (reason.trim().length < 3) throw new AppError('VALIDATION_FAILED', 'Say why the transfer failed');
    return this.release(actorId, id, 'FAILED', reason.trim(), ['APPROVED', 'PROCESSING']);
  }

  async reject(actorId: string, id: string, note: string) {
    if (note.trim().length < 3) throw new AppError('VALIDATION_FAILED', 'Say why the payout was rejected');
    return this.release(actorId, id, 'REJECTED', note.trim(), ['REQUESTED', 'APPROVED']);
  }

  // -- internals --------------------------------------------------------------------------------------------

  private async lock(tx: Tx, id: string): Promise<TenantPayout> {
    await tx.$executeRaw`SELECT 1 FROM tenant_payouts WHERE id = ${id}::uuid FOR UPDATE`;
    const p = await tx.tenantPayout.findUnique({ where: { id } });
    if (!p) throw new AppError('NOT_FOUND', 'Payout not found');
    return p;
  }

  private async move(actorId: string, id: string, from: PayoutStatus, data: Prisma.TenantPayoutUpdateInput, action: string, conflict: string) {
    return this.prisma.inTransaction(async (tx) => {
      const p = await this.lock(tx, id);
      if (p.status !== from) throw new AppError('CONFLICT', conflict);
      const after = await tx.tenantPayout.update({ where: { id }, data });
      await this.audit.record({ actorId, action, entityType: 'TenantPayout', entityId: id }, tx);
      return this.view(after);
    });
  }

  /** Rejected, cancelled or failed: a reversal entry returns the money, and the earnings it covered are free again. */
  private async release(actorId: string, id: string, to: 'REJECTED' | 'FAILED', note: string, from: PayoutStatus[]) {
    return this.prisma.inTransaction(async (tx) => {
      const p = await this.lock(tx, id);
      if (!from.includes(p.status as PayoutStatus)) throw new AppError('CONFLICT', 'This payout can no longer be changed');
      const after = await tx.tenantPayout.update({ where: { id }, data: { status: to, note: to === 'REJECTED' ? note : p.note, failureReason: to === 'FAILED' ? note : null, decidedBy: actorId, decidedAt: new Date() } });
      await this.ledger.post({ tenantId: p.tenantId, type: 'PAYOUT_REVERSAL', amountPaise: num(p.amountPaise), reference: `payout-rev:${id}`, note: `Payout ${to === 'FAILED' ? 'failed' : 'rejected'}: ${note}`, createdBy: actorId, allowOverdraw: true }, tx);
      await this.releaseAllocations(tx, id, note);
      await this.audit.record({ actorId, action: to === 'FAILED' ? 'tenant.payout.fail' : 'tenant.payout.reject', entityType: 'TenantPayout', entityId: id, after: { note } }, tx);
      return this.view(after);
    });
  }

  /** Earmarks the oldest available earnings for this payout, so each commission can show where its money went. */
  private async allocate(tx: Tx, p: TenantPayout, amountPaise: number): Promise<void> {
    const rows = await tx.bookingCommission.findMany({ where: { tenantId: p.tenantId, status: 'EARNED', lifecycle: 'COMMISSION_AVAILABLE', availableAt: { lte: new Date() } }, orderBy: [{ availableAt: 'asc' }, { id: 'asc' }], take: 500 });
    let left = amountPaise;
    for (const c of rows) {
      if (left <= 0) break;
      const net = Math.max(c.earningPaise + c.adjustmentPaise, 0);
      const used = await tx.commissionPayoutAllocation.aggregate({ where: { commissionId: c.id, status: { in: ['HELD', 'PAID'] } }, _sum: { amountPaise: true } });
      const free = net - (used._sum.amountPaise ?? 0);
      if (free <= 0) continue;
      const take = Math.min(free, left);
      await tx.commissionPayoutAllocation.create({ data: { id: uuid7(), payoutId: p.id, commissionId: c.id, tenantId: p.tenantId, amountPaise: take } });
      left -= take;
      if (take === free) await this.lifecycle(tx, c, 'PAYOUT_REQUESTED', `Payout ${p.id.slice(-6)} requested`);
    }
  }

  private async settleAllocations(tx: Tx, payoutId: string): Promise<void> {
    const rows = await tx.commissionPayoutAllocation.findMany({ where: { payoutId, status: 'HELD' } });
    await tx.commissionPayoutAllocation.updateMany({ where: { payoutId, status: 'HELD' }, data: { status: 'PAID', settledAt: new Date() } });
    for (const a of rows) {
      const c = await tx.bookingCommission.findUnique({ where: { id: a.commissionId } });
      if (!c) continue;
      const paid = await tx.commissionPayoutAllocation.aggregate({ where: { commissionId: c.id, status: 'PAID' }, _sum: { amountPaise: true } });
      if ((paid._sum.amountPaise ?? 0) >= Math.max(c.earningPaise + c.adjustmentPaise, 0)) await this.lifecycle(tx, c, 'PAYOUT_COMPLETED', 'Paid out');
    }
  }

  private async releaseAllocations(tx: Tx, payoutId: string, note: string): Promise<void> {
    const rows = await tx.commissionPayoutAllocation.findMany({ where: { payoutId, status: 'HELD' } });
    await tx.commissionPayoutAllocation.updateMany({ where: { payoutId, status: 'HELD' }, data: { status: 'RELEASED', settledAt: new Date() } });
    for (const a of rows) {
      const c = await tx.bookingCommission.findUnique({ where: { id: a.commissionId } });
      if (c?.lifecycle === 'PAYOUT_REQUESTED') await this.lifecycle(tx, c, 'COMMISSION_AVAILABLE', `Payout released: ${note}`);
    }
  }

  /** The two payout steps are the only ones allowed to move a commission sideways (back to AVAILABLE when a payout is released). */
  private async lifecycle(tx: Tx, c: { id: string; bookingId: string; tenantId: string; lifecycle: string }, to: string, note: string): Promise<void> {
    const { count } = await tx.bookingCommission.updateMany({ where: { id: c.id, lifecycle: c.lifecycle }, data: { lifecycle: to } });
    if (count === 1) await tx.commissionEvent.create({ data: { id: uuid7(), commissionId: c.id, bookingId: c.bookingId, tenantId: c.tenantId, lifecycle: to, note } });
  }

  private view(p: TenantPayout) {
    return {
      id: p.id, tenantId: p.tenantId, amountPaise: num(p.amountPaise), status: p.status, bankRef: p.bankRef, note: p.note, failureReason: p.failureReason, requestedBy: p.requestedBy,
      bank: p.bankSnapshot ? { bankName: (p.bankSnapshot as unknown as BankSnapshot).bankName, holderName: (p.bankSnapshot as unknown as BankSnapshot).holderName, ifsc: (p.bankSnapshot as unknown as BankSnapshot).ifsc, accountNumber: maskAccount((p.bankSnapshot as unknown as BankSnapshot).last4) } : null,
      approvedAt: p.approvedAt, processingAt: p.processingAt, createdAt: p.createdAt, decidedAt: p.decidedAt,
    };
  }
}
