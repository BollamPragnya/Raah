import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { BookingFacade } from '../../booking';
import { PartnerDirectory, splitPayable } from '../../partner';
import { LedgerService } from '../../wallet';
import { accrueLines, batchNumber, groupForSettlement, partnerAccount, payoutLines, previousWeek, statementHtml } from '../domain/rules';

/**
 * What we owe partners. A payable accrues per booking item when the trip completes; a weekly batch groups them
 * into one settlement per partner; finance approves (someone other than whoever built the batch) and marks it paid.
 * Every movement is a balanced ledger transaction keyed by a business reference, so a replay never double-counts.
 */
@Injectable()
export class PayoutService implements OnModuleInit {
  private readonly logger = new Logger(PayoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly partners: PartnerDirectory,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly queues: QueueService,
    private readonly scheduled: ScheduledJobs,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  onModuleInit(): void {
    // Mondays 02:00: batch last week's payables for finance to review.
    this.scheduled.register('payouts.weekly-batch', '0 2 * * 1', async () => {
      const r = await this.createBatch(undefined, undefined);
      if (r) this.logger.log(`weekly settlement batch ${r.number} created`);
    });
  }

  // -- accrual ------------------------------------------------------------------

  /** One payable per partner-backed item of a completed booking. Safe to call twice. */
  async accrueForBooking(bookingId: string): Promise<number> {
    const source = await this.bookings.invoiceSource(bookingId);
    let n = 0;
    for (const item of source.items.filter((i) => i.status !== 'CANCELLED' && i.totalPaise > 0)) {
      const partner = await this.partners.partnerFor(item.productType, item.productId, (item.meta as { propertyId?: string }).propertyId);
      if (!partner) continue;
      const { commissionPaise, netPaise } = splitPayable(item.totalPaise, partner.commissionBps);
      const existing = await this.prisma.payable.findUnique({ where: { bookingItemId_partnerId: { bookingItemId: item.id, partnerId: partner.partnerId } } });
      if (existing) continue;
      await this.prisma.inTransaction(async (tx) => {
        await tx.payable.create({ data: { id: uuid7(), partnerId: partner.partnerId, bookingId, bookingItemId: item.id, bookingRef: source.ref, itemTitle: item.title, grossPaise: item.totalPaise, commissionPaise, netPaise } });
        if (netPaise > 0) await this.ledger.post({ type: 'PARTNER_PAYABLE', reference: `payable:${item.id}:${partner.partnerId}`, description: `${source.ref} ${item.title}`, lines: accrueLines(partner.partnerId, netPaise) }, tx);
      });
      n++;
    }
    return n;
  }

  // -- batches ---------------------------------------------------------------

  /** Builds a DRAFT batch from everything accrued so far. Returns undefined when there is nothing payable. */
  async createBatch(actor: AuthUser | undefined, periodEnd?: string) {
    // The Monday job settles last week; a person who asks for a batch gets everything accrued so far unless they name an end date.
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const scheduled = !actor && !periodEnd;
    const week = previousWeek(now);
    const end = periodEnd ? new Date(`${periodEnd}T00:00:00Z`) : scheduled ? week.end : today;
    const cutoff = new Date(end.getTime() + 86_400_000);
    const payables = await this.prisma.payable.findMany({ where: { status: 'ACCRUED', accruedAt: { lt: cutoff } }, take: 5000 });
    if (payables.length === 0) return undefined;
    const earliest = payables.reduce((a, p) => (p.accruedAt < a ? p.accruedAt : a), payables[0]!.accruedAt);
    const start = scheduled ? week.start : new Date(Date.UTC(earliest.getUTCFullYear(), earliest.getUTCMonth(), earliest.getUTCDate()));
    const partnerIds = [...new Set(payables.map((p) => p.partnerId))];
    const state = new Map<string, { active: boolean; hasBank: boolean }>();
    for (const id of partnerIds) {
      const d = await this.partners.details(id);
      state.set(id, { active: d?.status === 'ACTIVE', hasBank: !!d?.bankAccountLast4 });
    }
    const { groups, held } = groupForSettlement(payables, state);
    if (groups.length === 0) return undefined;

    const sameDay = await this.prisma.settlementBatch.count({ where: { periodEnd: end } });
    const batchId = uuid7();
    const number = batchNumber(end, sameDay + 1);
    await this.prisma.inTransaction(async (tx) => {
      await tx.settlementBatch.create({ data: { id: batchId, number, periodStart: start, periodEnd: end, createdBy: actor?.sub, totalPaise: groups.reduce((a, g) => a + g.totalPaise, 0) } });
      for (const g of groups) {
        // Claim the payables: a concurrent batch cannot take the same ones.
        const { count } = await tx.payable.updateMany({ where: { id: { in: g.payableIds }, status: 'ACCRUED' }, data: { status: 'BATCHED', batchId } });
        if (count !== g.payableIds.length) throw new AppError('CONFLICT', 'Payables changed while building the batch; try again');
        await tx.partnerSettlement.create({ data: { id: uuid7(), batchId, partnerId: g.partnerId, totalPaise: g.totalPaise, payableCount: g.payableIds.length } });
      }
    });
    if (actor) await this.audit.record({ actorId: actor.sub, action: 'payouts.batch.create', entityType: 'settlement_batch', entityId: batchId, after: { number, settlements: groups.length, held: held.length } });
    return { id: batchId, number, settlements: groups.length, totalPaise: groups.reduce((a, g) => a + g.totalPaise, 0), held };
  }

  listBatches() {
    return this.prisma.settlementBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { _count: { select: { settlements: true } } } });
  }

  async batchDetail(id: string) {
    const b = await this.prisma.settlementBatch.findUnique({ where: { id }, include: { settlements: true } });
    if (!b) throw new AppError('NOT_FOUND', 'Batch not found');
    const names = await this.partners.names(b.settlements.map((s) => s.partnerId));
    return { ...b, settlements: b.settlements.map((s) => ({ ...s, partnerName: names.get(s.partnerId) ?? s.partnerId })) };
  }

  /** Releases a draft: its payables go back to the pool and the batch disappears. */
  async discardBatch(actor: AuthUser, id: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      const b = await tx.settlementBatch.findUnique({ where: { id } });
      if (!b) throw new AppError('NOT_FOUND', 'Batch not found');
      if (b.status !== 'DRAFT') throw new AppError('CONFLICT', 'Only a draft batch can be discarded');
      await tx.payable.updateMany({ where: { batchId: id, status: 'BATCHED' }, data: { status: 'ACCRUED', batchId: null } });
      await tx.settlementBatch.delete({ where: { id } });
    });
    await this.audit.record({ actorId: actor.sub, action: 'payouts.batch.discard', entityType: 'settlement_batch', entityId: id });
  }

  /** Maker-checker: whoever built the batch cannot approve it. Approval also freezes each partner's statement. */
  async approveBatch(actor: AuthUser, id: string) {
    const b = await this.prisma.settlementBatch.findUnique({ where: { id }, include: { settlements: true } });
    if (!b) throw new AppError('NOT_FOUND', 'Batch not found');
    if (b.status !== 'DRAFT') throw new AppError('CONFLICT', 'This batch was already approved');
    if (b.createdBy && b.createdBy === actor.sub) throw new AppError('FORBIDDEN', 'A different person must approve a batch you created');
    const { count } = await this.prisma.settlementBatch.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'APPROVED', approvedBy: actor.sub, approvedAt: new Date() } });
    if (count !== 1) throw new AppError('CONFLICT', 'This batch was already approved');
    for (const s of b.settlements) await this.writeStatement(b, s);
    await this.audit.record({ actorId: actor.sub, action: 'payouts.batch.approve', entityType: 'settlement_batch', entityId: id, after: { totalPaise: b.totalPaise } });
    return this.batchDetail(id);
  }

  private async writeStatement(b: { id: string; number: string; periodStart: Date; periodEnd: Date }, s: { id: string; partnerId: string }) {
    const [rows, partner] = await Promise.all([this.prisma.payable.findMany({ where: { batchId: b.id, partnerId: s.partnerId }, orderBy: { bookingRef: 'asc' } }), this.partners.details(s.partnerId)]);
    const html = statementHtml({
      number: b.number,
      partner: { name: partner?.displayName ?? '', legalName: partner?.legalName ?? '', gstin: partner?.gstin },
      periodStart: b.periodStart.toISOString().slice(0, 10),
      periodEnd: b.periodEnd.toISOString().slice(0, 10),
      rows: rows.map((r) => ({ bookingRef: r.bookingRef, item: r.itemTitle, grossPaise: r.grossPaise, commissionPaise: r.commissionPaise, netPaise: r.netPaise })),
    });
    const key = `statements/${s.partnerId}/${b.number}.html`;
    await this.storage.put({ bucket: 'private', key, body: Buffer.from(html, 'utf8'), contentType: 'text/html; charset=utf-8' });
    await this.prisma.partnerSettlement.update({ where: { id: s.id }, data: { statementKey: key } });
  }

  /** Records that the bank transfers were made. Each settlement posts once (keyed by its id). */
  async markPaid(actor: AuthUser, id: string, utrs: Record<string, string> = {}) {
    const b = await this.prisma.settlementBatch.findUnique({ where: { id }, include: { settlements: true } });
    if (!b) throw new AppError('NOT_FOUND', 'Batch not found');
    if (b.status === 'PAID') return this.batchDetail(id);
    if (b.status !== 'APPROVED') throw new AppError('CONFLICT', 'Approve the batch before marking it paid');
    for (const s of b.settlements.filter((x) => x.status !== 'PAID')) {
      await this.prisma.inTransaction(async (tx) => {
        await this.ledger.post({ type: 'PARTNER_PAYOUT', reference: `settlement:${s.id}`, description: `Settlement ${b.number}`, lines: payoutLines(s.partnerId, s.totalPaise) }, tx);
        await tx.partnerSettlement.update({ where: { id: s.id }, data: { status: 'PAID', paidAt: new Date(), utr: utrs[s.id] ?? utrs[s.partnerId] ?? null } });
        await tx.payable.updateMany({ where: { batchId: id, partnerId: s.partnerId, status: 'BATCHED' }, data: { status: 'PAID' } });
      });
      const p = await this.partners.details(s.partnerId);
      if (p) await this.mail(p.contactEmail, 'partner.settlement_paid', { name: p.displayName, number: b.number, totalPaise: s.totalPaise });
    }
    await this.prisma.settlementBatch.update({ where: { id }, data: { status: 'PAID', paidAt: new Date() } });
    await this.audit.record({ actorId: actor.sub, action: 'payouts.batch.paid', entityType: 'settlement_batch', entityId: id, after: { settlements: b.settlements.length } });
    return this.batchDetail(id);
  }

  async statementUrl(settlementId: string, scope: { partnerId?: string }) {
    const s = await this.prisma.partnerSettlement.findFirst({ where: { id: settlementId, ...(scope.partnerId ? { partnerId: scope.partnerId } : {}) } });
    if (!s?.statementKey) throw new AppError('NOT_FOUND', 'Statement is not ready yet');
    return { url: await this.storage.presignGet({ bucket: 'private', key: s.statementKey, expiresSeconds: 300, downloadName: s.statementKey.split('/').pop() }), expiresInSeconds: 300 };
  }

  // -- partner views ---------------------------------------------------------------

  async earnings(partnerId: string) {
    const [rows, byStatus, balance] = await Promise.all([
      this.prisma.payable.findMany({ where: { partnerId }, orderBy: { accruedAt: 'desc' }, take: 200 }),
      this.prisma.payable.groupBy({ by: ['status'], where: { partnerId }, _sum: { netPaise: true, grossPaise: true, commissionPaise: true }, _count: true }),
      this.prisma.walletAccount.findUnique({ where: { code: partnerAccount(partnerId) } }),
    ]);
    const sum = (s: string, k: 'netPaise' | 'grossPaise' | 'commissionPaise') => byStatus.find((x) => x.status === s)?._sum[k] ?? 0;
    const all = (k: 'netPaise' | 'grossPaise' | 'commissionPaise') => byStatus.reduce((a, x) => a + (x._sum[k] ?? 0), 0);
    return {
      owedPaise: balance?.balancePaise ?? 0,
      accruedPaise: sum('ACCRUED', 'netPaise'),
      inBatchPaise: sum('BATCHED', 'netPaise'),
      paidPaise: sum('PAID', 'netPaise'),
      lifetime: { salesPaise: all('grossPaise'), commissionPaise: all('commissionPaise'), netPaise: all('netPaise'), items: byStatus.reduce((a, x) => a + x._count, 0) },
      payables: rows,
    };
  }

  settlementsFor(partnerId: string) {
    return this.prisma.partnerSettlement.findMany({ where: { partnerId }, orderBy: { createdAt: 'desc' }, take: 100, include: { batch: { select: { number: true, periodStart: true, periodEnd: true, status: true } } } });
  }

  /** Finance dashboard: what we owe in total and who is being held back. */
  async liabilities() {
    const [owed, groups] = await Promise.all([
      this.prisma.payable.groupBy({ by: ['partnerId'], where: { status: { in: ['ACCRUED', 'BATCHED'] } }, _sum: { netPaise: true }, _count: true }),
      this.prisma.payable.count({ where: { status: 'ACCRUED' } }),
    ]);
    const names = await this.partners.names(owed.map((o) => o.partnerId));
    return { accruedItems: groups, totalOwedPaise: owed.reduce((a, o) => a + (o._sum.netPaise ?? 0), 0), partners: owed.map((o) => ({ partnerId: o.partnerId, name: names.get(o.partnerId) ?? o.partnerId, owedPaise: o._sum.netPaise ?? 0, items: o._count })) };
  }

  private async mail(to: string, templateKey: string, data: Record<string, unknown>): Promise<void> {
    const job: NotificationJob = { kind: 'direct', channel: 'EMAIL', to, templateKey, data, critical: true };
    await this.queues.add(QUEUES.NOTIFICATIONS, templateKey, job);
  }
}
