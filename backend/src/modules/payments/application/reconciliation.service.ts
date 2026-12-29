import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { IdentityDirectory } from '../../identity';
import { LockedCharge, refundMinor } from '../../currency';
import { GatewayName, SettlementEntry } from '../domain/gateway';
import { MatchedLine, Mismatch, OurPayment, OurRefund, reconcile, ReconciliationResult } from '../domain/reconciliation';
import { ParsedReport, parseReport, ReportGateway } from '../domain/settlement-report';
import { GatewayRegistry } from '../infrastructure/gateway-registry';

const MAX_CSV_BYTES = 4 * 1024 * 1024;

export interface NotInReport {
  gatewayPaymentId: string;
  amountPaise: number;
  currency: string;
  bookingId: string;
  capturedAt: string | null;
}

/** What the admin screen shows for one reconciliation (K8). */
export interface ReconciliationOutcome extends Omit<ReconciliationResult, 'matched'> {
  id: string;
  gateway: string;
  source: 'API' | 'CSV';
  periodStart: string | null;
  periodEnd: string | null;
  /** Number of report lines that matched. */
  matched: number;
  /** Lines that did not match, each with the reason in plain words. Same list as `mismatches`. */
  unmatched: Mismatch[];
  /** Payments we captured in the report's period that the report does not mention (informational: settlement can lag). */
  notInReport: NotInReport[];
  parseErrors: Array<{ row: number; message: string }>;
  skipped: number;
  summary: {
    lines: number;
    matched: number;
    unmatched: number;
    notInReport: number;
    byCurrency: ReconciliationResult['byCurrency'];
    fxVariances: number;
    status: 'MATCHED' | 'MISMATCH';
  };
}

/**
 * Checks a gateway's settlement report (fetched from its API for one day, or uploaded as the CSV finance downloads)
 * against what we captured and refunded. Every line either matches or comes back with a reason; each run is stored
 * so finance can come back to it and export the lines that need attention.
 */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly directory: IdentityDirectory,
    private readonly queues: QueueService,
    private readonly audit: AuditService,
  ) {}

  /** The gateway's own report for one day. */
  async reconcileDay(gateway: string, day: string, actor?: AuthUser): Promise<ReconciliationOutcome> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new AppError('VALIDATION_FAILED', 'day must be YYYY-MM-DD');
    const entries = await this.gateways.call(gateway as GatewayName, (g, signal) => g.fetchSettlements(day, signal));
    const ref = `${day}:${entries[0]?.settlementRef ?? 'none'}`;
    return this.finish({ gateway, entries, parseErrors: [], skipped: 0, source: 'API', ref, period: { start: new Date(`${day}T00:00:00Z`), end: new Date(`${day}T23:59:59Z`) }, actor });
  }

  /** A CSV downloaded from the gateway dashboard. Uploading the same file again updates the same run. */
  async reconcileCsv(gateway: string, csv: string, actor: AuthUser): Promise<ReconciliationOutcome> {
    if (gateway !== 'razorpay' && gateway !== 'cashfree') throw new AppError('VALIDATION_FAILED', 'Upload a Razorpay or Cashfree report');
    if (Buffer.byteLength(csv, 'utf8') > MAX_CSV_BYTES) throw new AppError('VALIDATION_FAILED', 'The report is larger than 4 MB; split it by day');
    const parsed: ParsedReport = parseReport(gateway as ReportGateway, csv);
    if (parsed.entries.length === 0 && parsed.errors.length > 0 && parsed.errors.every((e) => e.row === 1)) {
      throw new AppError('VALIDATION_FAILED', parsed.errors.map((e) => e.message).join('; '));
    }
    const stamps = parsed.entries.map((e) => e.createdAt ?? e.settledAt).filter((x): x is string => !!x).map((x) => Date.parse(x));
    const period = stamps.length ? { start: new Date(Math.min(...stamps)), end: new Date(Math.max(...stamps)) } : undefined;
    return this.finish({ gateway, entries: parsed.entries, parseErrors: parsed.errors, skipped: parsed.skipped, source: 'CSV', ref: `csv:${sha256(csv).slice(0, 16)}`, period, actor });
  }

  // -- stored runs ------------------------------------------------------------------

  list(gateway?: string) {
    return this.prisma.settlement
      .findMany({ where: gateway ? { gateway } : undefined, orderBy: { createdAt: 'desc' }, take: 60 })
      .then((rows) => rows.map((r) => ({ id: r.id, gateway: r.gateway, settlementRef: r.settlementRef, periodStart: r.periodStart, periodEnd: r.periodEnd, grossPaise: r.grossPaise, feesPaise: r.feesPaise, netPaise: r.netPaise, status: r.status, createdAt: r.createdAt, summary: (r.details as { summary?: unknown } | null)?.summary ?? null })));
  }

  async detail(id: string): Promise<ReconciliationOutcome> {
    const row = await this.prisma.settlement.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND', 'Reconciliation not found');
    return { ...(row.details as unknown as ReconciliationOutcome), id: row.id, gateway: row.gateway };
  }

  /** The lines that need attention as CSV for spreadsheets. Cells that could be read as formulas are neutralised. */
  async exportCsv(id: string): Promise<{ filename: string; body: string }> {
    const o = await this.detail(id);
    const cell = (v: unknown): string => {
      let t = v === undefined || v === null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
      return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const major = (minor: number | undefined, currency: string | undefined): string => {
      if (minor === undefined) return '';
      const digits = currency && ['JPY', 'KRW', 'VND'].includes(currency) ? 0 : 2;
      return (minor / 10 ** digits).toFixed(digits);
    };
    const lines = [['section', 'reason', 'explanation', 'gateway_payment_id', 'gateway_order_id', 'currency', 'expected_amount', 'reported_amount', 'file_line', 'settlement_ref']];
    for (const m of o.unmatched) lines.push(['UNMATCHED', m.kind, m.note, m.gatewayPaymentId ?? '', m.gatewayOrderId ?? '', m.currency ?? 'INR', major(m.expectedPaise, m.currency), major(m.reportedPaise, m.currency), m.row !== undefined ? String(m.row) : '', m.settlementRef ?? '']);
    for (const n of o.notInReport) lines.push(['NOT_IN_REPORT', 'NOT_IN_REPORT', 'We captured this payment in the report period but the report does not list it (it may not have settled yet)', n.gatewayPaymentId, '', n.currency, major(n.amountPaise, n.currency), '', '', '']);
    for (const e of o.parseErrors) lines.push(['UNREADABLE_ROW', 'UNREADABLE_ROW', e.message, '', '', '', '', '', String(e.row), '']);
    return { filename: `reconciliation-${o.gateway}-${id.slice(0, 8)}.csv`, body: `${lines.map((l) => l.map(cell).join(',')).join('\r\n')}\r\n` };
  }

  // -- core -----------------------------------------------------------------------------

  private async finish(args: { gateway: string; entries: SettlementEntry[]; parseErrors: Array<{ row: number; message: string }>; skipped: number; source: 'API' | 'CSV'; ref: string; period?: { start: Date; end: Date }; actor?: AuthUser }): Promise<ReconciliationOutcome> {
    const entries = await this.withPaymentIds(args.gateway, args.entries);
    const paymentIds = entries.map((e) => e.gatewayPaymentId).filter((x): x is string => !!x);

    const attempts = await this.prisma.paymentAttempt.findMany({ where: { gatewayPaymentId: { in: paymentIds }, status: 'CAPTURED', order: { gateway: args.gateway } }, include: { order: true } });
    const ours: OurPayment[] = attempts.map((a) => {
      const charge = ((a.order.meta ?? {}) as { charge?: LockedCharge }).charge;
      return { gatewayPaymentId: a.gatewayPaymentId!, amountPaise: a.amountPaise, orderId: a.orderId, currency: charge?.currency ?? a.order.currency, basePaise: charge?.basePaise };
    });
    const refundRows = await this.prisma.refund.findMany({ where: { status: 'PROCESSED', order: { attempts: { some: { gatewayPaymentId: { in: paymentIds } } } } }, include: { order: { include: { attempts: true } } } });
    const refunds: OurRefund[] = refundRows.flatMap((r) => {
      const gatewayPart = r.amountPaise - r.walletPaise; // the wallet part never reached the gateway
      const attempt = r.order?.attempts.find((a) => a.status === 'CAPTURED' && a.gatewayPaymentId && !a.gatewayPaymentId.startsWith('wallet_'));
      if (gatewayPart <= 0 || !attempt) return [];
      const charge = ((r.order?.meta ?? {}) as { charge?: LockedCharge }).charge;
      return [{ refundId: r.id, gatewayRefundId: r.gatewayRefundId, gatewayPaymentId: attempt.gatewayPaymentId, amountPaise: charge ? refundMinor(charge, gatewayPart) : gatewayPart, currency: charge?.currency ?? r.order?.currency }];
    });

    const result = reconcile(entries, ours, refunds);
    const unreadable: Mismatch[] = args.parseErrors.map((e) => ({ kind: 'UNREADABLE_ROW', reportedPaise: 0, row: e.row, note: e.message }));
    const unmatched = [...result.mismatches, ...unreadable];
    const notInReport = await this.notInReport(args.gateway, new Set(paymentIds), args.period);
    const status = unmatched.length ? 'MISMATCH' : 'MATCHED';
    const summary = { lines: entries.length + args.parseErrors.length, matched: result.matched, unmatched: unmatched.length, notInReport: notInReport.length, byCurrency: result.byCurrency, fxVariances: result.fxVariances, status } as const;
    const details = { source: args.source, matched: result.matched, matchedLines: result.matchedLines.slice(0, 2000) as MatchedLine[], mismatches: unmatched, unmatched, notInReport, parseErrors: args.parseErrors, skipped: args.skipped, byCurrency: result.byCurrency, fxVariances: result.fxVariances, summary, grossPaise: result.grossPaise, feesPaise: result.feesPaise, netPaise: result.netPaise };

    const data = {
      periodStart: args.period?.start ?? new Date(),
      periodEnd: args.period?.end ?? new Date(),
      grossPaise: result.grossPaise,
      feesPaise: result.feesPaise,
      netPaise: result.netPaise,
      status,
      details: details as unknown as Prisma.InputJsonValue,
    };
    const row = await this.prisma.settlement.upsert({
      where: { gateway_settlementRef: { gateway: args.gateway, settlementRef: args.ref } },
      create: { id: uuid7(), gateway: args.gateway, settlementRef: args.ref, ...data },
      update: data,
    });
    if (args.actor) await this.audit.record({ actorId: args.actor.sub, action: 'payments.reconcile', entityType: 'settlement', entityId: row.id, after: { gateway: args.gateway, source: args.source, lines: summary.lines, unmatched: summary.unmatched } });
    if (unmatched.length && args.source === 'API') await this.alertFinance(args.gateway, args.period?.start.toISOString().slice(0, 10) ?? '', unmatched.length);

    return { id: row.id, gateway: args.gateway, source: args.source, periodStart: args.period?.start.toISOString() ?? null, periodEnd: args.period?.end.toISOString() ?? null, ...result, matched: result.matched, mismatches: unmatched, unmatched, notInReport, parseErrors: args.parseErrors, skipped: args.skipped, summary };
  }

  /** Cashfree refund lines carry the order id and not always the payment id: find the payment through the order. */
  private async withPaymentIds(gateway: string, entries: SettlementEntry[]): Promise<SettlementEntry[]> {
    const need = [...new Set(entries.filter((e) => !e.gatewayPaymentId && e.gatewayOrderId).map((e) => e.gatewayOrderId!))];
    if (need.length === 0) return entries;
    const orders = await this.prisma.paymentOrder.findMany({ where: { gateway, gatewayOrderId: { in: need } }, include: { attempts: { where: { status: 'CAPTURED' } } } });
    const byOrder = new Map(orders.map((o) => [o.gatewayOrderId, o.attempts.find((a) => a.gatewayPaymentId && !a.gatewayPaymentId.startsWith('wallet_'))?.gatewayPaymentId]));
    return entries.map((e) => (!e.gatewayPaymentId && e.gatewayOrderId && byOrder.get(e.gatewayOrderId) ? { ...e, gatewayPaymentId: byOrder.get(e.gatewayOrderId) ?? undefined } : e));
  }

  private async notInReport(gateway: string, listed: Set<string>, period?: { start: Date; end: Date }): Promise<NotInReport[]> {
    if (!period) return [];
    // Reports list payments by the day they were made; allow a day either side for time zones and settlement lag.
    const from = new Date(period.start.getTime() - 86_400_000);
    const to = new Date(period.end.getTime() + 86_400_000);
    const rows = await this.prisma.paymentAttempt.findMany({
      where: { status: 'CAPTURED', gatewayPaymentId: { not: null }, createdAt: { gte: from, lte: to }, order: { gateway, status: 'CAPTURED' } },
      include: { order: true },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    return rows
      .filter((a) => !listed.has(a.gatewayPaymentId!) && !a.gatewayPaymentId!.startsWith('wallet_'))
      .map((a) => {
        const charge = ((a.order.meta ?? {}) as { charge?: LockedCharge }).charge;
        return { gatewayPaymentId: a.gatewayPaymentId!, amountPaise: a.amountPaise, currency: charge?.currency ?? a.order.currency, bookingId: a.order.bookingId, capturedAt: a.order.capturedAt?.toISOString() ?? null };
      });
  }

  private async alertFinance(gateway: string, day: string, count: number): Promise<void> {
    const finance = await this.directory.listStaffByRole('FINANCE', 'ADMIN');
    for (const f of finance.filter((x) => x.email)) {
      const job: NotificationJob = { kind: 'direct', channel: 'EMAIL', to: f.email!, templateKey: 'finance.reconciliation_mismatch', data: { gateway, day, count }, userId: f.userId, critical: true };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'finance.reconciliation_mismatch', job);
    }
    this.logger.error(`RECONCILIATION MISMATCH ${gateway} ${day}: ${count} line(s)`);
  }
}
