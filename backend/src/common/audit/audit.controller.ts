import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import type { Response } from 'express';
import { IsISO8601, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { AppError } from '../errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from './audit.service';
import { buildAuditWhere, CSV_HEADER, csvRow, decodeCursor, encodeCursor } from './audit-query';

class AuditQueryDto {
  @IsOptional() @IsString() @MaxLength(80) action?: string;
  /** "EntityType" or "EntityType:entityId". */
  @IsOptional() @IsString() @MaxLength(170) entity?: string;
  @IsOptional() @IsString() @MaxLength(60) entityType?: string;
  @IsOptional() @IsString() @MaxLength(100) entityId?: string;
  @IsOptional() @IsString() @MaxLength(40) actor?: string;
  @IsOptional() @IsString() @MaxLength(40) actorId?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  /** Opaque keyset cursor from a previous response's nextCursor. */
  @IsOptional() @IsString() @MaxLength(400) cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  /** Legacy offset paging (with a total count). Omit it to use the cursor. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

const EXPORT_BATCH = 1000;
const EXPORT_MAX_ROWS = 100_000;
const NEWEST_FIRST = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

/**
 * Read-only view of the append-only audit log. Values were redacted when written.
 * Keyset paging (createdAt, id) keeps every page one index range scan however large the table grows.
 * `admin/audit` is the K19 name; `admin/audit-logs` stays as before.
 */
@ApiTags('audit')
@Controller(['admin/audit', 'admin/audit-logs'])
export class AuditController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get()
  async list(@Query() q: AuditQueryDto) {
    if (q.page !== undefined) return this.legacyPage(q);
    if (q.cursor && !decodeCursor(q.cursor)) throw new AppError('VALIDATION_FAILED', 'cursor is not valid');
    const limit = q.limit ?? 50;
    const rows = await this.prisma.auditLog.findMany({
      where: buildAuditWhere(q, decodeCursor(q.cursor)),
      orderBy: NEWEST_FIRST,
      take: limit + 1,
    });
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return { items, nextCursor: rows.length > limit && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null };
  }

  /** CSV of everything the filters match (capped), streamed in index-ordered batches. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('export')
  async exportCsv(@CurrentUser() actor: AuthUser, @Query() q: AuditQueryDto, @Res() res: Response): Promise<void> {
    await this.audit.record({
      actorId: actor?.sub ?? 'system',
      action: 'audit.export',
      entityType: 'audit_log',
      entityId: 'export_csv',
      after: {
        filterAction: q.action,
        filterEntity: q.entity || q.entityType,
        filterActor: q.actor || q.actorId,
        from: q.from,
        to: q.to,
      },
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.write(CSV_HEADER);
    let cursor = decodeCursor(q.cursor);
    let sent = 0;
    while (sent < EXPORT_MAX_ROWS) {
      const rows = await this.prisma.auditLog.findMany({
        where: buildAuditWhere(q, cursor),
        orderBy: NEWEST_FIRST,
        take: Math.min(EXPORT_BATCH, EXPORT_MAX_ROWS - sent),
      });
      if (rows.length === 0) break;
      res.write(rows.map((r) => csvRow(r as unknown as Record<string, unknown>)).join(''));
      sent += rows.length;
      const last = rows[rows.length - 1]!;
      cursor = { t: last.createdAt.toISOString(), id: last.id };
      if (rows.length < EXPORT_BATCH) break;
    }
    res.end();
  }

  private async legacyPage(q: AuditQueryDto) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const where = buildAuditWhere(q);
    const [total, items] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: NEWEST_FIRST, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    return { page, pageSize, total, items };
  }
}
