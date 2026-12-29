import { Injectable } from '@nestjs/common';
import { PartnerStatementReview } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { PartnerDirectory } from '../../partner';
import { MONTH, monthLabel, monthOf, monthRange, StatementRow, statementPdf, StatementTotals, totalsOf } from '../domain/statement';

export type ReviewStatus = 'NOT_REVIEWED' | 'APPROVED' | 'QUERIED' | 'CHANGED';

export interface StatementSummary extends StatementTotals {
  /** The month, YYYY-MM. */
  id: string;
  month: string;
  label: string;
  reviewStatus: ReviewStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
}

/**
 * A partner's monthly statement: every payable accrued in the month with the commission taken, summed. It is computed
 * from the same payables the earnings page reads, so the two always agree. Finance can review a month (approve it or
 * query it); if a payable changes after that, the statement shows as changed.
 */
@Injectable()
export class StatementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly partners: PartnerDirectory,
    private readonly audit: AuditService,
  ) {}

  /** All of a partner's months, newest first. */
  async listForPartner(partnerId: string): Promise<{ statements: StatementSummary[] }> {
    const payables = await this.prisma.payable.findMany({ where: { partnerId }, select: { accruedAt: true, grossPaise: true, commissionPaise: true, netPaise: true, status: true }, take: 50_000 });
    const byMonth = new Map<string, StatementRow[]>();
    for (const p of payables) {
      const m = monthOf(p.accruedAt);
      byMonth.set(m, [...(byMonth.get(m) ?? []), { bookingRef: '', item: '', accruedAt: p.accruedAt, grossPaise: p.grossPaise, commissionPaise: p.commissionPaise, netPaise: p.netPaise, status: p.status }]);
    }
    const reviews = new Map((await this.prisma.partnerStatementReview.findMany({ where: { partnerId } })).map((r) => [r.month, r]));
    const statements = [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, rows]) => this.summary(month, totalsOf(rows), reviews.get(month)));
    return { statements };
  }

  async detail(partnerId: string, month: string): Promise<{ statement: StatementSummary; rows: StatementRow[] }> {
    this.assertMonth(month);
    const rows = await this.rows(partnerId, month);
    if (rows.length === 0) throw new AppError('NOT_FOUND', 'There is no statement for that month');
    const review = await this.prisma.partnerStatementReview.findUnique({ where: { partnerId_month: { partnerId, month } } });
    return { statement: this.summary(month, totalsOf(rows), review ?? undefined), rows };
  }

  async pdf(partnerId: string, month: string): Promise<{ filename: string; body: Buffer }> {
    const { statement, rows } = await this.detail(partnerId, month);
    const partner = await this.partners.details(partnerId);
    const body = statementPdf({
      partner: { name: partner?.displayName ?? '', legalName: partner?.legalName ?? '', gstin: partner?.gstin },
      month,
      rows,
      totals: statement,
      generatedOn: new Date().toISOString().slice(0, 10),
    });
    return { filename: `statement-${month}.pdf`, body };
  }

  // -- finance review -------------------------------------------------------------------------------

  /** Every partner's statement for a month, with totals. */
  async adminOverview(month: string) {
    this.assertMonth(month);
    const { start, end } = monthRange(month);
    const payables = await this.prisma.payable.findMany({ where: { accruedAt: { gte: start, lt: end } }, take: 50_000 });
    const byPartner = new Map<string, StatementRow[]>();
    for (const p of payables) byPartner.set(p.partnerId, [...(byPartner.get(p.partnerId) ?? []), { bookingRef: p.bookingRef, item: p.itemTitle, accruedAt: p.accruedAt, grossPaise: p.grossPaise, commissionPaise: p.commissionPaise, netPaise: p.netPaise, status: p.status }]);
    const reviews = new Map((await this.prisma.partnerStatementReview.findMany({ where: { month } })).map((r) => [r.partnerId, r]));
    const names = await this.partners.names([...byPartner.keys()]);
    const partners = [...byPartner.entries()]
      .map(([partnerId, rows]) => ({ partnerId, partnerName: names.get(partnerId) ?? partnerId, ...this.summary(month, totalsOf(rows), reviews.get(partnerId)) }))
      .sort((a, b) => a.partnerName.localeCompare(b.partnerName));
    return { month, label: monthLabel(month), partners, totals: totalsOf(payables) };
  }

  async review(actor: AuthUser, partnerId: string, month: string, input: { decision: 'APPROVED' | 'QUERIED'; note?: string }): Promise<StatementSummary> {
    const { statement } = await this.detail(partnerId, month);
    if (input.decision === 'QUERIED' && !input.note?.trim()) throw new AppError('VALIDATION_FAILED', 'Say what looks wrong');
    const data = { decision: input.decision, note: input.note?.trim() || null, reviewedBy: actor.sub, reviewedAt: new Date(), reviewedNetPaise: statement.netPaise, reviewedItems: statement.items };
    const row = await this.prisma.partnerStatementReview.upsert({
      where: { partnerId_month: { partnerId, month } },
      create: { id: uuid7(), partnerId, month, ...data },
      update: data,
    });
    await this.audit.record({ actorId: actor.sub, action: 'payouts.statement.review', entityType: 'partner_statement', entityId: `${partnerId}:${month}`, after: { decision: input.decision, note: data.note, netPaise: statement.netPaise, items: statement.items } });
    return this.summary(month, statement, row);
  }

  // -- internals -------------------------------------------------------------------------------------

  private async rows(partnerId: string, month: string): Promise<StatementRow[]> {
    const { start, end } = monthRange(month);
    const payables = await this.prisma.payable.findMany({ where: { partnerId, accruedAt: { gte: start, lt: end } }, orderBy: [{ bookingRef: 'asc' }, { id: 'asc' }], take: 20_000 });
    return payables.map((p) => ({ bookingRef: p.bookingRef, item: p.itemTitle, accruedAt: p.accruedAt, grossPaise: p.grossPaise, commissionPaise: p.commissionPaise, netPaise: p.netPaise, status: p.status }));
  }

  private summary(month: string, t: StatementTotals, review?: PartnerStatementReview): StatementSummary {
    let reviewStatus: ReviewStatus = 'NOT_REVIEWED';
    if (review) reviewStatus = review.reviewedNetPaise !== t.netPaise || review.reviewedItems !== t.items ? 'CHANGED' : (review.decision as ReviewStatus);
    return { id: month, month, label: monthLabel(month), ...t, reviewStatus, reviewNote: review?.note ?? null, reviewedAt: review?.reviewedAt.toISOString() ?? null };
  }

  private assertMonth(month: string): void {
    if (!MONTH.test(month)) throw new AppError('VALIDATION_FAILED', 'month must look like 2026-10');
  }
}
