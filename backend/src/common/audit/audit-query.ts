import type { Prisma } from '@prisma/client';

export interface AuditCursor {
  t: string; // createdAt ISO
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v?: string): boolean => !!v && UUID.test(v);
const NO_ROWS = '00000000-0000-0000-0000-000000000000';

export const encodeCursor = (c: AuditCursor): string => Buffer.from(JSON.stringify(c)).toString('base64url');

/** Undefined for anything that is not a cursor we issued. */
export function decodeCursor(raw: string | undefined): AuditCursor | undefined {
  if (!raw) return undefined;
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<AuditCursor>;
    if (typeof c.t === 'string' && typeof c.id === 'string' && !Number.isNaN(new Date(c.t).getTime()) && UUID.test(c.id)) return { t: c.t, id: c.id };
  } catch {
    /* fall through */
  }
  return undefined;
}

export interface AuditFilters {
  action?: string;
  /** "Type" or "Type:id". */
  entity?: string;
  entityType?: string;
  entityId?: string;
  actor?: string;
  actorId?: string;
  from?: string;
  to?: string;
}

export function buildAuditWhere(f: AuditFilters, cursor?: AuditCursor): Prisma.AuditLogWhereInput {
  const [entityFromEntity, idFromEntity] = (f.entity ?? '').split(':', 2);
  const entityType = f.entityType ?? (entityFromEntity || undefined);
  const entityId = f.entityId ?? idFromEntity;
  const actor = f.actorId ?? f.actor;
  const and: Prisma.AuditLogWhereInput[] = [];
  if (cursor) {
    const t = new Date(cursor.t);
    and.push({ OR: [{ createdAt: { lt: t } }, { createdAt: t, id: { lt: cursor.id } }] });
  }
  return {
    ...(f.action ? { action: { startsWith: f.action } } : {}),
    ...(entityType ? { entityType } : {}),
    ...(entityId ? { entityId } : {}),
    // actorId is a uuid column: a non-uuid actor can match nothing rather than error.
    ...(actor ? { actorId: isUuid(actor) ? actor : NO_ROWS } : {}),
    ...(f.from || f.to ? { createdAt: { ...(f.from ? { gte: new Date(f.from) } : {}), ...(f.to ? { lte: new Date(f.to) } : {}) } } : {}),
    ...(and.length ? { AND: and } : {}),
  };
}

const CSV_COLUMNS = ['createdAt', 'id', 'actorId', 'action', 'entityType', 'entityId', 'ip', 'correlationId', 'before', 'after'] as const;
export const CSV_HEADER = CSV_COLUMNS.join(',') + '\r\n';

/** Quotes a cell and defuses spreadsheet formulas (=, +, -, @, tab, CR at the start). */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvRow = (row: Record<string, unknown>): string => CSV_COLUMNS.map((c) => csvCell(row[c])).join(',') + '\r\n';
