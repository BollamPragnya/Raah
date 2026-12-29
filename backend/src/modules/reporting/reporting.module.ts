import { Body, Controller, Get, HttpCode, Inject, Injectable, Logger, Module, OnApplicationBootstrap, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional } from 'class-validator';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators';
import { AuthUser } from '../../common/auth/auth.types';
import { PolicyService } from '../../common/auth/policy.service';
import { AppError } from '../../common/errors/app-error';
import { uuid7 } from '../../common/ids/uuid7';
import { PrismaService } from '../../common/prisma/prisma.service';
import { NotificationJob } from '../../common/queue/jobs';
import { QueueService } from '../../common/queue/queue.service';
import { QUEUES } from '../../common/queue/queues';
import { OBJECT_STORAGE, ObjectStorage } from '../../common/storage/object-storage';
import { IdentityDirectory, IdentityModule } from '../identity';
import { toCsv } from './domain/csv';

export const REPORTS = ['gmv', 'funnel', 'lead_aging', 'bookings', 'refunds'] as const;
export type ReportName = (typeof REPORTS)[number];

interface ReportParams {
  from?: string;
  to?: string;
}

class ExportDto {
  @IsIn(REPORTS) name!: ReportName;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
}

class RangeDto {
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
}

const MAX_ROWS = 500_000;

/** Plain numbers for JSON/CSV: Postgres bigint aggregates arrive as BigInt. */
const plain = <T extends Record<string, unknown>>(rows: T[]): T[] =>
  rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])) as T);

@Injectable()
export class ReportingService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReportingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
    private readonly queues: QueueService,
    private readonly directory: IdentityDirectory,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.cfg.ENABLE_WORKERS) return;
    this.queues.worker<{ jobId: string }>(QUEUES.REPORTS, (job) => this.run(job.data.jobId), { concurrency: 1 });
  }

  // -- interactive (light) -----------------------------------------------------------

  async dashboard(actor: AuthUser, range: ReportParams) {
    this.policy.assert(actor, 'report:read');
    const { from, to } = this.window(range, 30);
    // Whole IST days, matching the daily views.
    const createdAt = { gte: new Date(`${from.slice(0, 10)}T00:00:00+05:30`), lte: new Date(`${to.slice(0, 10)}T23:59:59.999+05:30`) };
    const [gmv, funnel, aging, leads, customers, statuses] = await Promise.all([
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`SELECT * FROM v_gmv_daily WHERE day BETWEEN ${from}::date AND ${to}::date ORDER BY day`),
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`SELECT * FROM v_booking_funnel_daily WHERE day BETWEEN ${from}::date AND ${to}::date ORDER BY day`),
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`SELECT age_bucket, status, COUNT(*)::int AS leads FROM v_lead_aging GROUP BY 1, 2 ORDER BY 1, 2`),
      this.prisma.lead.count({ where: { createdAt, status: { not: 'DUPLICATE' } } }),
      this.prisma.booking.findMany({ where: { createdAt, status: { in: ['CONFIRMED', 'FULFILLED', 'COMPLETED'] } }, distinct: ['userId'], select: { userId: true } }),
      this.prisma.booking.groupBy({ by: ['status'], where: { createdAt, status: { not: 'DRAFT' } }, _count: { _all: true } }),
    ]);
    const g = plain(gmv);
    const f = plain(funnel);
    const sum = (rows: Array<Record<string, unknown>>, k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
    return {
      range: { from, to },
      totals: { bookings: sum(g, 'bookings'), gmvPaise: sum(g, 'gmv_paise'), refundedPaise: sum(g, 'refunded_paise'), started: sum(f, 'started'), confirmed: sum(f, 'confirmed'), conversionPct: sum(f, 'started') ? Math.round((10_000 * sum(f, 'confirmed')) / sum(f, 'started')) / 100 : 0, leads, customers: customers.length },
      bookingStatus: Object.fromEntries(statuses.map((s) => [s.status, s._count._all])),
      gmvDaily: g,
      funnelDaily: f,
      leadAging: plain(aging),
    };
  }

  // -- heavy: queued, emailed as a link ------------------------------------------------

  async requestExport(actor: AuthUser, name: ReportName, params: ReportParams) {
    this.policy.assert(actor, 'report:read');
    const job = await this.prisma.reportJob.create({ data: { id: uuid7(), name, params: params as Prisma.InputJsonValue, requestedBy: actor.sub } });
    await this.queues.add(QUEUES.REPORTS, 'export', { jobId: job.id }, { jobId: `report:${job.id}`, attempts: 2 });
    return { jobId: job.id, status: 'QUEUED' as const };
  }

  async jobStatus(actor: AuthUser, jobId: string) {
    const job = await this.prisma.reportJob.findUnique({ where: { id: jobId } });
    if (!job || (job.requestedBy !== actor.sub && !this.policy.can(actor, 'report:read'))) throw new AppError('NOT_FOUND', 'Report not found');
    return { jobId: job.id, name: job.name, status: job.status, error: job.error, downloadUrl: job.status === 'DONE' && job.resultKey ? await this.storage.presignGet({ bucket: 'private', key: job.resultKey, expiresSeconds: 3600, downloadName: `${job.name}.csv` }) : null };
  }

  /** Worker: build the CSV, store it, and email the requester a time-limited link. */
  async run(jobId: string): Promise<void> {
    const job = await this.prisma.reportJob.findUniqueOrThrow({ where: { id: jobId } });
    if (job.status === 'DONE') return;
    await this.prisma.reportJob.update({ where: { id: jobId }, data: { status: 'RUNNING' } });
    try {
      const params = (job.params ?? {}) as ReportParams;
      const csv = await this.build(job.name as ReportName, params);
      const key = `reports/${new Date().toISOString().slice(0, 10)}/${job.name}-${jobId}.csv`;
      await this.storage.put({ bucket: 'private', key, body: Buffer.from(csv, 'utf8'), contentType: 'text/csv' });
      await this.prisma.reportJob.update({ where: { id: jobId }, data: { status: 'DONE', resultKey: key, completedAt: new Date() } });

      const requester = await this.directory.getContact(job.requestedBy);
      if (requester?.email) {
        const url = await this.storage.presignGet({ bucket: 'private', key, expiresSeconds: 24 * 3600, downloadName: `${job.name}.csv` });
        const mail: NotificationJob = { kind: 'direct', channel: 'EMAIL', to: requester.email, templateKey: 'report.ready', data: { report: job.name, link: url }, userId: requester.userId, critical: true };
        await this.queues.add(QUEUES.NOTIFICATIONS, 'report.ready', mail);
      }
    } catch (err) {
      await this.prisma.reportJob.update({ where: { id: jobId }, data: { status: 'FAILED', error: (err as Error).message.slice(0, 500) } });
      this.logger.error(`report ${job.name} failed: ${(err as Error).message}`);
      throw err;
    }
  }

  private async build(name: ReportName, p: ReportParams): Promise<string> {
    const { from, to } = this.window(p, 90);
    const q = <T extends Record<string, unknown>>(sql: Prisma.Sql) => this.prisma.$queryRaw<T[]>(sql).then(plain);
    switch (name) {
      case 'gmv': {
        const rows = await q(Prisma.sql`SELECT * FROM v_gmv_daily WHERE day BETWEEN ${from}::date AND ${to}::date ORDER BY day`);
        return toCsv(rows, ['day', 'bookings', 'gmv_paise', 'refunded_paise', 'net_paise', 'cancelled'].map((k) => ({ key: k, header: k })));
      }
      case 'funnel': {
        const rows = await q(Prisma.sql`SELECT * FROM v_booking_funnel_daily WHERE day BETWEEN ${from}::date AND ${to}::date ORDER BY day`);
        return toCsv(rows, ['day', 'started', 'confirmed', 'expired', 'conversion_pct'].map((k) => ({ key: k, header: k })));
      }
      case 'lead_aging': {
        const rows = await q(Prisma.sql`SELECT * FROM v_lead_aging ORDER BY created_at LIMIT ${MAX_ROWS}`);
        return toCsv(rows, ['id', 'phone', 'source', 'status', 'assignee_id', 'created_at', 'age_minutes', 'age_bucket', 'first_response_minutes'].map((k) => ({ key: k, header: k })));
      }
      case 'bookings': {
        const rows = await q(Prisma.sql`
          SELECT ref, status, "totalPaise" AS total_paise, "paidPaise" AS paid_paise, "refundedPaise" AS refunded_paise,
                 "createdAt" AS created_at, "confirmedAt" AS confirmed_at, "tripStartDate" AS trip_start
          FROM bookings WHERE "createdAt" BETWEEN ${from}::date AND (${to}::date + 1) ORDER BY "createdAt" LIMIT ${MAX_ROWS}`);
        return toCsv(rows, ['ref', 'status', 'total_paise', 'paid_paise', 'refunded_paise', 'created_at', 'confirmed_at', 'trip_start'].map((k) => ({ key: k, header: k })));
      }
      case 'refunds': {
        const rows = await q(Prisma.sql`
          SELECT r.id, b.ref AS booking_ref, r."amountPaise" AS amount_paise, r.status, r.reason, r."createdAt" AS created_at, r."processedAt" AS processed_at
          FROM refunds r JOIN bookings b ON b.id = r."bookingId"
          WHERE r."createdAt" BETWEEN ${from}::date AND (${to}::date + 1) ORDER BY r."createdAt" LIMIT ${MAX_ROWS}`);
        return toCsv(rows, ['id', 'booking_ref', 'amount_paise', 'status', 'reason', 'created_at', 'processed_at'].map((k) => ({ key: k, header: k })));
      }
    }
  }

  private window(p: ReportParams, defaultDays: number): { from: string; to: string } {
    const to = (p.to ?? new Date().toISOString()).slice(0, 10);
    const from = (p.from ?? new Date(new Date(to).getTime() - defaultDays * 86_400_000).toISOString()).slice(0, 10);
    if (from > to) throw new AppError('VALIDATION_FAILED', 'from must not be after to');
    if (new Date(to).getTime() - new Date(from).getTime() > 366 * 86_400_000) throw new AppError('VALIDATION_FAILED', 'Range is limited to one year');
    return { from, to };
  }
}

@ApiTags('reporting')
@ApiBearerAuth()
@Roles('ADMIN', 'OPS_MANAGER', 'FINANCE')
@Controller('admin/reports')
export class ReportingController {
  constructor(private readonly reporting: ReportingService) {}

  @Get('dashboard')
  dashboard(@CurrentUser() user: AuthUser, @Query() q: RangeDto) {
    return this.reporting.dashboard(user, q);
  }

  @Post('exports')
  @HttpCode(202)
  export(@CurrentUser() user: AuthUser, @Body() dto: ExportDto) {
    return this.reporting.requestExport(user, dto.name, dto);
  }

  @Get('exports/:id')
  status(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.reporting.jobStatus(user, id);
  }
}

@Module({
  imports: [IdentityModule],
  controllers: [ReportingController],
  providers: [ReportingService],
  exports: [ReportingService],
})
export class ReportingModule {}
