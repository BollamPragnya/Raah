import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { getContext } from '../context/request-context';
import { uuid7 } from '../ids/uuid7';
import { PrismaService, Tx } from '../prisma/prisma.service';

export interface AuditEntry {
  actorId: string;
  action: string; // e.g. "catalogue.package.update"
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

const SENSITIVE = /(password|secret|token|passport|otp|totp|hash)/i;

/** Strip secrets before they are written to an append-only log. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : redact(v)]),
    );
  }
  return value;
}

/** Every staff write produces an audit_log row: who, what, before, after, IP. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx?: Tx): Promise<void> {
    const ctx = getContext();
    const client = tx ?? this.prisma;
    await client.auditLog.create({
      data: {
        id: uuid7(),
        actorId: entry.actorId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: entry.before === undefined ? Prisma.JsonNull : (redact(entry.before) as Prisma.InputJsonValue),
        after: entry.after === undefined ? Prisma.JsonNull : (redact(entry.after) as Prisma.InputJsonValue),
        ip: ctx?.ip,
        correlationId: ctx?.correlationId,
      },
    });
  }
}
