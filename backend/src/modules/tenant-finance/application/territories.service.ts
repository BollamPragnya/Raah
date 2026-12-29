import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';

export interface TerritoryInput {
  name: string;
  level: 'COUNTRY' | 'STATE' | 'CITY' | 'REGION';
  countryCode?: string;
  state?: string;
  city?: string;
  parentId?: string | null;
  notes?: string;
}

const clean = (v: string | undefined, max: number, what: string): string | undefined => {
  const t = v?.trim();
  if (!t) return undefined;
  if (t.length > max || /[<>]/.test(t)) throw new AppError('VALIDATION_FAILED', `${what} is too long or contains < or >`);
  return t;
};

/**
 * Territories are configured data. A territory can sit inside another (a city in a state). An exclusive assignment
 * means no other franchise may hold the same territory, a territory above it, or one inside it.
 */
@Injectable()
export class TerritoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(filter: { level?: string; active?: boolean } = {}) {
    const rows = await this.prisma.territory.findMany({
      where: { level: filter.level, active: filter.active },
      orderBy: [{ level: 'asc' }, { name: 'asc' }],
      take: 1000,
      include: { assignments: { where: { status: 'ACTIVE' }, select: { id: true, tenantId: true, exclusive: true, startsOn: true } } },
    });
    const owners = await this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => r.assignments.map((a) => a.tenantId)))] } }, select: { id: true, name: true } });
    return rows.map((r) => ({ ...r, assignments: r.assignments.map((a) => ({ ...a, tenantName: owners.find((o) => o.id === a.tenantId)?.name ?? null })) }));
  }

  async create(actor: AuthUser, i: TerritoryInput) {
    const name = clean(i.name, 80, 'The name');
    if (!name) throw new AppError('VALIDATION_FAILED', 'A territory needs a name');
    if (!['COUNTRY', 'STATE', 'CITY', 'REGION'].includes(i.level)) throw new AppError('VALIDATION_FAILED', 'Choose a level: country, state, city or region');
    const state = clean(i.state, 80, 'The state');
    if (i.level === 'CITY' && !state) throw new AppError('VALIDATION_FAILED', 'A city territory needs its state');
    if (i.parentId && !(await this.prisma.territory.findUnique({ where: { id: i.parentId }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Parent territory not found');
    try {
      const t = await this.prisma.territory.create({ data: { id: uuid7(), name, level: i.level, countryCode: (i.countryCode ?? 'IN').toUpperCase().slice(0, 2), state, city: clean(i.city, 80, 'The city'), parentId: i.parentId ?? null, notes: clean(i.notes, 300, 'Notes'), createdBy: actor.sub } });
      await this.audit.record({ actorId: actor.sub, action: 'territory.create', entityType: 'Territory', entityId: t.id, after: t });
      return t;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'That territory already exists');
      throw e;
    }
  }

  async setActive(actor: AuthUser, id: string, active: boolean) {
    if (!active && (await this.prisma.territoryAssignment.count({ where: { territoryId: id, status: 'ACTIVE' } }))) throw new AppError('CONFLICT', 'This territory is assigned to a franchise. End the assignment first.');
    const t = await this.prisma.territory.update({ where: { id }, data: { active } }).catch(() => null);
    if (!t) throw new AppError('NOT_FOUND', 'Territory not found');
    await this.audit.record({ actorId: actor.sub, action: active ? 'territory.activate' : 'territory.deactivate', entityType: 'Territory', entityId: id });
    return t;
  }

  /** The territory itself, every territory above it, and every territory inside it. */
  private async related(tx: Tx, id: string): Promise<string[]> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      WITH RECURSIVE up AS (SELECT id, "parentId" FROM territories WHERE id = ${id}::uuid UNION SELECT t.id, t."parentId" FROM territories t JOIN up ON t.id = up."parentId"),
      down AS (SELECT id FROM territories WHERE id = ${id}::uuid UNION SELECT t.id FROM territories t JOIN down ON t."parentId" = down.id)
      SELECT id::text FROM up UNION SELECT id::text FROM down`;
    return rows.map((r) => r.id);
  }

  async assign(actor: AuthUser, territoryId: string, tenantId: string, exclusive = true) {
    return this.prisma.inTransaction(async (tx) => {
      const row = await this.assignIn(tx, actor, territoryId, tenantId, exclusive);
      return row;
    });
  }

  private async assignIn(tx: Tx, actor: AuthUser, territoryId: string, tenantId: string, exclusive: boolean) {
    // One writer at a time per territory tree is enough: lock the whole table's rows we are about to compare against.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('territory-assign'))`;
    const territory = await tx.territory.findUnique({ where: { id: territoryId } });
    if (!territory) throw new AppError('NOT_FOUND', 'Territory not found');
    if (!territory.active) throw new AppError('CONFLICT', 'This territory is switched off');
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { type: true, status: true, name: true } });
    if (!tenant) throw new AppError('NOT_FOUND', 'Business not found');
    if (tenant.type !== 'FRANCHISE') throw new AppError('CONFLICT', 'Territories are assigned to franchises only');
    if (tenant.status === 'TERMINATED') throw new AppError('CONFLICT', 'This franchise is terminated');
    const ids = await this.related(tx, territoryId);
    const others = await tx.territoryAssignment.findMany({ where: { territoryId: { in: ids }, status: 'ACTIVE', tenantId: { not: tenantId } }, include: { territory: { select: { name: true } } } });
    const clash = others.find((o) => o.exclusive || exclusive);
    if (clash) throw new AppError('CONFLICT', `${clash.territory.name} is already ${clash.exclusive ? 'exclusively ' : ''}assigned to another franchise${clash.territoryId === territoryId ? '' : ' (it overlaps this territory)'}`);
    if (await tx.territoryAssignment.findFirst({ where: { territoryId, tenantId, status: 'ACTIVE' } })) throw new AppError('CONFLICT', 'This franchise already holds this territory');
    const a = await tx.territoryAssignment.create({ data: { id: uuid7(), territoryId, tenantId, exclusive, createdBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: 'territory.assign', entityType: 'Territory', entityId: territoryId, after: { tenantId, exclusive } }, tx);
    return a;
  }

  async end(actor: AuthUser, assignmentId: string, reason: string) {
    if (!reason?.trim()) throw new AppError('VALIDATION_FAILED', 'A reason is required');
    const { count } = await this.prisma.territoryAssignment.updateMany({ where: { id: assignmentId, status: 'ACTIVE' }, data: { status: 'ENDED', endedAt: new Date(), endReason: reason.trim() } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Assignment not found or already ended');
    await this.audit.record({ actorId: actor.sub, action: 'territory.unassign', entityType: 'TerritoryAssignment', entityId: assignmentId, after: { reason } });
  }

  /** Moves a territory from its current holder to another franchise in one step, keeping the history. */
  async transfer(actor: AuthUser, assignmentId: string, toTenantId: string, reason: string, exclusive = true) {
    if (!reason?.trim()) throw new AppError('VALIDATION_FAILED', 'A reason is required');
    return this.prisma.inTransaction(async (tx) => {
      const current = await tx.territoryAssignment.findFirst({ where: { id: assignmentId, status: 'ACTIVE' } });
      if (!current) throw new AppError('NOT_FOUND', 'Assignment not found or already ended');
      if (current.tenantId === toTenantId) throw new AppError('VALIDATION_FAILED', 'Choose a different franchise');
      await tx.territoryAssignment.update({ where: { id: current.id }, data: { status: 'ENDED', endedAt: new Date(), endReason: reason.trim() } });
      return this.assignIn(tx, actor, current.territoryId, toTenantId, exclusive);
    });
  }

  forTenant(tenantId: string) {
    return this.prisma.territoryAssignment.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, include: { territory: true } });
  }
}
