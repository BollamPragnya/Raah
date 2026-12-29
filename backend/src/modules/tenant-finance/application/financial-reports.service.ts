import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { splitInclusive } from '../domain/finance';
import { num } from './ledger.service';

export interface ReportFilter {
  from?: string;
  to?: string;
  tenantId?: string;
  model?: string;
  bookingStatus?: string;
  paymentStatus?: string;
}

const MODELS = ['FRANCHISE', 'WHITE_LABEL', 'LEAD_BASED'];
const BOOKING_STATUSES = ['DRAFT', 'HELD', 'PAYMENT_PENDING', 'CONFIRMED', 'FULFILLED', 'COMPLETED', 'EXPIRED', 'CANCELLED', 'REFUNDED'];

interface Row {
  tenantId: string;
  name: string;
  model: string;
  bookings: number;
  bookingValuePaise: bigint;
  supplierCostPaise: bigint;
  anytymflyMarginPaise: bigint;
  partnerMarginPaise: bigint;
  earnedPaise: bigint;
  pendingPaise: bigint;
  refundsPaise: bigint;
  cancellations: number;
}

/**
 * Platform-wide money, by partner and by model. Booking value, supplier cost, each side's gross margin and what is
 * earned or owed are separate columns on purpose. Supplier cost and the two margins are known exactly only for
 * lead-based bookings (they carry a pricing snapshot); for franchise and white-label sales they read as zero.
 */
@Injectable()
export class FinancialReportsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async summary(f: ReportFilter) {
    const conds: Prisma.Sql[] = [Prisma.sql`1 = 1`];
    const from = f.from ? new Date(f.from) : undefined;
    const to = f.to ? new Date(f.to) : undefined;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) throw new AppError('VALIDATION_FAILED', 'Invalid date');
    if (f.model && !MODELS.includes(f.model)) throw new AppError('VALIDATION_FAILED', `model must be one of ${MODELS.join(', ')}`);
    if (f.bookingStatus && !BOOKING_STATUSES.includes(f.bookingStatus)) throw new AppError('VALIDATION_FAILED', 'Unknown booking status');
    if (f.paymentStatus && !['PAID', 'PARTIAL', 'UNPAID'].includes(f.paymentStatus)) throw new AppError('VALIDATION_FAILED', 'paymentStatus must be PAID, PARTIAL or UNPAID');
    if (from) conds.push(Prisma.sql`b."createdAt" >= ${from}`);
    if (to) conds.push(Prisma.sql`b."createdAt" < ${new Date(to.getTime() + 86_400_000)}`); // the end date is included
    if (f.tenantId) conds.push(Prisma.sql`c."tenantId" = ${f.tenantId}::uuid`);
    if (f.model) conds.push(Prisma.sql`t.type = ${f.model}::"TenantType"`);
    if (f.bookingStatus) conds.push(Prisma.sql`b.status = ${f.bookingStatus}::"BookingStatus"`);
    if (f.paymentStatus === 'PAID') conds.push(Prisma.sql`b."paidPaise" >= b."totalPaise" AND b."totalPaise" > 0`);
    if (f.paymentStatus === 'PARTIAL') conds.push(Prisma.sql`b."paidPaise" > 0 AND b."paidPaise" < b."totalPaise"`);
    if (f.paymentStatus === 'UNPAID') conds.push(Prisma.sql`b."paidPaise" = 0`);

    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT t.id AS "tenantId", t.name, t.type::text AS model, count(*)::int AS bookings,
             COALESCE(sum(c."sellingPaise"), 0)::bigint AS "bookingValuePaise",
             COALESCE(sum(bd."supplierBasePaise"), 0)::bigint AS "supplierCostPaise",
             COALESCE(sum(bd."anytymflyMarkupPaise"), 0)::bigint AS "anytymflyMarginPaise",
             COALESCE(sum(bd."partnerMarkupPaise" - bd."discountPaise"), 0)::bigint AS "partnerMarginPaise",
             COALESCE(sum(c."earningPaise" + c."adjustmentPaise") FILTER (WHERE c.status = 'EARNED'), 0)::bigint AS "earnedPaise",
             COALESCE(sum(c."earningPaise") FILTER (WHERE c.status = 'PENDING'), 0)::bigint AS "pendingPaise",
             COALESCE(sum(b."refundedPaise"), 0)::bigint AS "refundsPaise",
             (count(*) FILTER (WHERE b.status IN ('CANCELLED', 'REFUNDED')))::int AS cancellations
      FROM booking_commissions c
      JOIN bookings b ON b.id = c."bookingId"
      JOIN tenants t ON t.id = c."tenantId"
      LEFT JOIN booking_pricing_breakdowns bd ON bd."bookingId" = c."bookingId"
      WHERE ${Prisma.join(conds, ' AND ')}
      GROUP BY t.id, t.name, t.type
      ORDER BY 5 DESC`);

    const shape = (r: Row) => ({ tenantId: r.tenantId, name: r.name, model: r.model, bookings: r.bookings, bookingValuePaise: num(r.bookingValuePaise), supplierCostPaise: num(r.supplierCostPaise), anytymflyGrossMarginPaise: num(r.anytymflyMarginPaise), partnerGrossMarginPaise: num(r.partnerMarginPaise), earnedPaise: num(r.earnedPaise), pendingPaise: num(r.pendingPaise), refundsPaise: num(r.refundsPaise), cancellations: r.cancellations });
    const byPartner = rows.map(shape);
    const sum = (list: ReturnType<typeof shape>[]) => list.reduce((a, r) => ({ bookings: a.bookings + r.bookings, bookingValuePaise: a.bookingValuePaise + r.bookingValuePaise, supplierCostPaise: a.supplierCostPaise + r.supplierCostPaise, anytymflyGrossMarginPaise: a.anytymflyGrossMarginPaise + r.anytymflyGrossMarginPaise, partnerGrossMarginPaise: a.partnerGrossMarginPaise + r.partnerGrossMarginPaise, earnedPaise: a.earnedPaise + r.earnedPaise, pendingPaise: a.pendingPaise + r.pendingPaise, refundsPaise: a.refundsPaise + r.refundsPaise, cancellations: a.cancellations + r.cancellations }), { bookings: 0, bookingValuePaise: 0, supplierCostPaise: 0, anytymflyGrossMarginPaise: 0, partnerGrossMarginPaise: 0, earnedPaise: 0, pendingPaise: 0, refundsPaise: 0, cancellations: 0 });
    const byModel = MODELS.map((m) => ({ model: m, ...sum(byPartner.filter((r) => r.model === m)) })).filter((m) => m.bookings > 0);

    const [commercial, payouts, wallets] = await Promise.all([
      this.commercial(f, from, to),
      this.prisma.tenantPayout.aggregate({ where: { status: 'PAID', ...(f.tenantId ? { tenantId: f.tenantId } : {}) }, _sum: { amountPaise: true } }),
      this.prisma.tenantWallet.findMany({ where: { balancePaise: { gt: 0 }, ...(f.tenantId || f.model ? { tenant: { ...(f.tenantId ? { id: f.tenantId } : {}), ...(f.model ? { type: f.model as never } : {}) } } : {}) }, select: { balancePaise: true } }),
    ]);
    const totals = sum(byPartner);
    // AnytymFly's own recorded position. Booking value and security deposits are NOT in it: one is customers' money passing
    // through, the other is a liability to the franchise. Supplier cost of franchise and white-label sales is not recorded.
    const franchiseWlEarnings = byModel.filter((m) => m.model !== 'LEAD_BASED').reduce((n, m) => n + m.earnedPaise, 0);
    const netFinancialPositionPaise = commercial.feeRevenuePaise + commercial.deposits.forfeitedPaise + totals.anytymflyGrossMarginPaise - franchiseWlEarnings;
    return {
      filters: f,
      totals,
      byModel,
      byPartner,
      /** Subscription and plan-change revenue, excluding GST. */
      subscriptionRevenuePaise: commercial.subscription.revenuePaise,
      commercial,
      netFinancialPositionPaise,
      netFinancialPosition: { feeRevenuePaise: commercial.feeRevenuePaise, forfeitedDepositsPaise: commercial.deposits.forfeitedPaise, anytymflyBookingMarginPaise: totals.anytymflyGrossMarginPaise, lessPartnerEarningsPaise: franchiseWlEarnings },
      payoutsPaidPaise: num(payouts._sum.amountPaise ?? 0n),
      /** What AnytymFly owes partners right now: the positive wallet balances (not limited by the date range). */
      owedToPartnersPaise: wallets.reduce((a, w) => a + num(w.balancePaise), 0),
    };
  }

  /**
   * Fee revenue, kept in separate lines. Revenue is shown without GST (GST is collected for the government, shown on its own).
   * A security deposit is a liability to the franchise until it is forfeited, so it has its own block and never touches revenue.
   */
  private async commercial(f: ReportFilter, from?: Date, to?: Date) {
    const end = to ? new Date(to.getTime() + 86_400_000) : undefined;
    const tenantSql = f.tenantId ? Prisma.sql`AND x."tenantId" = ${f.tenantId}::uuid` : Prisma.empty;
    const modelSql = f.model ? Prisma.sql`AND t.type = ${f.model}::"TenantType"` : Prisma.empty;
    const range = (col: string) => Prisma.sql`${Prisma.raw(col)} >= ${from ?? new Date(0)} AND ${Prisma.raw(col)} < ${end ?? new Date('9999-01-01')}`;

    const invoices = await this.prisma.$queryRaw<Array<{ kind: string; revenue: bigint; gst: bigint; total: bigint; n: number }>>(Prisma.sql`
      SELECT x.kind, COALESCE(sum(x."subtotalPaise"),0)::bigint AS revenue, COALESCE(sum(x."taxPaise"),0)::bigint AS gst, COALESCE(sum(x."totalPaise"),0)::bigint AS total, count(*)::int AS n
      FROM tenant_invoices x JOIN tenants t ON t.id = x."tenantId"
      WHERE x.status = 'PAID' AND ${range('x."paidAt"')} ${tenantSql} ${modelSql} GROUP BY x.kind`);
    const line = (kinds: string[]) => {
      const rows = invoices.filter((r) => kinds.includes(r.kind));
      return { revenuePaise: rows.reduce((n, r) => n + num(r.revenue), 0), gstPaise: rows.reduce((n, r) => n + num(r.gst), 0), invoices: rows.reduce((n, r) => n + r.n, 0) };
    };

    const [refunds] = await this.prisma.$queryRaw<Array<{ joining: bigint; other: bigint }>>(Prisma.sql`
      SELECT COALESCE(sum(x."amountPaise") FILTER (WHERE x.type = 'FRANCHISE_JOINING_FEE'),0)::bigint AS joining,
             COALESCE(sum(x."amountPaise") FILTER (WHERE x.type NOT IN ('FRANCHISE_JOINING_FEE','FRANCHISE_SECURITY_DEPOSIT')),0)::bigint AS other
      FROM commercial_payments x JOIN tenants t ON t.id = x."tenantId"
      WHERE x.direction = 'OUT' AND x.status = 'SUCCEEDED' AND ${range('x."paidAt"')} ${tenantSql} ${modelSql}`);
    const joiningRefund = num(refunds?.joining ?? 0n);
    const joiningRefundExGst = joiningRefund - splitInclusive(joiningRefund, this.cfg.TENANT_SUBSCRIPTION_GST_BPS).taxPaise;

    const deposits = await this.prisma.$queryRaw<Array<{ kind: string; amount: bigint }>>(Prisma.sql`
      SELECT x.kind, COALESCE(sum(x."amountPaise"),0)::bigint AS amount
      FROM franchise_deposit_transactions x JOIN tenants t ON t.id = x."tenantId"
      WHERE ${range('x."createdAt"')} ${tenantSql} ${modelSql} GROUP BY x.kind`);
    const dep = (k: string) => num(deposits.find((d) => d.kind === k)?.amount ?? 0n);
    const [held] = await this.prisma.$queryRaw<Array<{ held: bigint }>>(Prisma.sql`
      SELECT COALESCE(sum(l."balanceAfterPaise"),0)::bigint AS held FROM (
        SELECT DISTINCT ON (x."tenantId") x."tenantId", x."balanceAfterPaise" FROM franchise_deposit_transactions x JOIN tenants t ON t.id = x."tenantId"
        WHERE true ${tenantSql} ${modelSql} ORDER BY x."tenantId", x."createdAt" DESC, x.id DESC) l`);

    const subscription = line(['SUBSCRIPTION', 'PLAN_CHANGE']);
    const setup = line(['SETUP_FEE']);
    const joining = line(['JOINING_FEE']);
    const additional = line(['ADDITIONAL_SERVICE']);
    const joiningNet = joining.revenuePaise - joiningRefundExGst;
    return {
      subscription,
      setupFees: setup,
      franchiseJoiningFees: { ...joining, refundedPaise: joiningRefund, netRevenuePaise: joiningNet },
      additionalServices: additional,
      /** Fee revenue after refunds, excluding GST. */
      feeRevenuePaise: subscription.revenuePaise + setup.revenuePaise + joiningNet + additional.revenuePaise,
      gstCollectedPaise: subscription.gstPaise + setup.gstPaise + joining.gstPaise + additional.gstPaise,
      /** A liability to the franchise, not revenue - except what is forfeited. */
      deposits: { collectedPaise: dep('COLLECTED'), refundedPaise: -dep('REFUNDED'), forfeitedPaise: -dep('FORFEITED'), adjustedPaise: dep('ADJUSTED'), heldPaise: num(held?.held ?? 0n) },
      otherFeeRefundsPaise: num(refunds?.other ?? 0n),
    };
  }
}
