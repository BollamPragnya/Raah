import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { IdentityAccounts } from '../../identity';
import { SubscriptionsService } from '../../tenant-finance';
import { canGrant, canManageMember, canPlaceInBranch } from '../domain/team-rules';
import { isTenantRole } from '../../../common/tenant/tenant-permissions';

const INVITE_TTL_DAYS = 7;
const CODE = /^[A-Z0-9][A-Z0-9-]{1,19}$/;

/** Branches and employees of ONE business. Every query is pinned to the caller's verified tenant. */
@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: IdentityAccounts,
    private readonly queues: QueueService,
    private readonly subs: SubscriptionsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // -- branches --------------------------------------------------------------------------------------------

  /** A branch-limited person sees only their own branch. */
  listBranches(t: TenantContext) {
    return this.prisma.branch.findMany({ where: { tenantId: t.tenantId, ...(t.branchId ? { id: t.branchId } : {}) }, orderBy: { name: 'asc' } });
  }

  async createBranch(t: TenantContext, input: { name: string; code: string; city?: string; phone?: string; email?: string; address?: string }) {
    if (t.branchId) throw new AppError('FORBIDDEN', 'Only business-wide users can add branches');
    await this.subs.assertRoom(t.tenantId, 'branch');
    const code = input.code.trim().toUpperCase();
    if (!CODE.test(code)) throw new AppError('VALIDATION_FAILED', 'Branch code must be letters, digits or hyphens (2-20 characters)');
    try {
      const b = await this.prisma.branch.create({ data: { id: uuid7(), tenantId: t.tenantId, name: input.name.trim(), code, city: input.city?.trim(), phone: input.phone?.trim(), email: input.email?.trim().toLowerCase(), address: input.address?.trim(), createdBy: t.userId } });
      await this.audit.record({ actorId: t.userId, action: 'tenant.branch.create', entityType: 'Branch', entityId: b.id, after: { tenantId: t.tenantId, code } });
      return b;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'A branch with this code already exists');
      throw err;
    }
  }

  async updateBranch(t: TenantContext, id: string, patch: { name?: string; city?: string; phone?: string; email?: string; address?: string; status?: string }) {
    if (t.branchId) throw new AppError('FORBIDDEN', 'Only business-wide users can change branches');
    if (patch.status && !['ACTIVE', 'CLOSED'].includes(patch.status)) throw new AppError('VALIDATION_FAILED', 'status must be ACTIVE or CLOSED');
    const { count } = await this.prisma.branch.updateMany({ where: { id, tenantId: t.tenantId }, data: { name: patch.name?.trim(), city: patch.city?.trim(), phone: patch.phone?.trim(), email: patch.email?.trim().toLowerCase(), address: patch.address?.trim(), status: patch.status } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Branch not found');
    await this.audit.record({ actorId: t.userId, action: 'tenant.branch.update', entityType: 'Branch', entityId: id, after: { tenantId: t.tenantId, ...patch } });
    return this.prisma.branch.findFirstOrThrow({ where: { id, tenantId: t.tenantId } });
  }

  // -- employees -------------------------------------------------------------------------------------------

  async listMembers(t: TenantContext) {
    const rows = await this.prisma.tenantMembership.findMany({ where: { tenantId: t.tenantId, ...(t.branchId ? { branchId: t.branchId } : {}) }, orderBy: { createdAt: 'asc' } });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true, email: true, staff: { select: { totpEnabled: true } } } });
    return rows.map((m) => {
      const u = users.find((x) => x.id === m.userId);
      return { userId: m.userId, name: u?.name ?? null, email: u?.email ?? null, role: m.role, branchId: m.branchId, status: m.status, totpEnabled: u?.staff?.totpEnabled ?? false, joinedAt: m.createdAt };
    });
  }

  /** The people leads can be assigned to: names only, active members the caller can see. */
  async assignees(t: TenantContext) {
    const rows = await this.prisma.tenantMembership.findMany({ where: { tenantId: t.tenantId, status: 'ACTIVE', ...(t.branchId ? { branchId: t.branchId } : {}) }, select: { userId: true, role: true, branchId: true } });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true, email: true } });
    return rows.map((m) => ({ userId: m.userId, role: m.role, branchId: m.branchId, name: users.find((u) => u.id === m.userId)?.name ?? users.find((u) => u.id === m.userId)?.email ?? 'Member' }));
  }

  async invite(t: TenantContext, input: { email: string; name: string; role: string; branchId?: string }) {
    if (!isTenantRole(input.role) || !canGrant(t.role, input.role)) throw new AppError('FORBIDDEN', 'You cannot grant that role');
    const branchId = input.branchId ?? t.branchId ?? null;
    if (!canPlaceInBranch(t, branchId)) throw new AppError('FORBIDDEN', 'You can only add people to your own branch');
    if (input.role === 'BRANCH_MANAGER' && !branchId) throw new AppError('VALIDATION_FAILED', 'A branch manager needs a branch');
    if (branchId && !(await this.prisma.branch.findFirst({ where: { id: branchId, tenantId: t.tenantId, status: 'ACTIVE' }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Branch not found');

    await this.subs.assertRoom(t.tenantId, 'employee');
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true, kind: true } });
    // An email that belongs to a customer, staff member or supplier is not reusable here; we do not say which.
    if (existing && existing.kind !== 'TENANT') throw new AppError('CONFLICT', 'This email cannot be invited');
    const userId = existing?.id ?? (await this.accounts.createTenantUser({ email, name: input.name.trim() })).id;
    if (await this.prisma.tenantMembership.findUnique({ where: { tenantId_userId: { tenantId: t.tenantId, userId } }, select: { id: true } })) throw new AppError('CONFLICT', 'This person is already on your team');

    const token = randomBytes(32).toString('base64url');
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: t.tenantId }, select: { name: true } });
    await this.prisma.$transaction([
      this.prisma.tenantMembership.create({ data: { id: uuid7(), tenantId: t.tenantId, userId, role: input.role, status: 'INVITED', branchId, createdBy: t.userId } }),
      this.prisma.tenantInvite.create({ data: { id: uuid7(), tenantId: t.tenantId, userId, role: input.role, tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000), invitedBy: t.userId } }),
    ]);
    await this.audit.record({ actorId: t.userId, action: 'tenant.member.invite', entityType: 'Tenant', entityId: t.tenantId, after: { userId, role: input.role, branchId } });
    const job: NotificationJob = { kind: 'direct', channel: 'EMAIL', to: email, templateKey: 'tenant.invite', data: { name: input.name.trim(), businessName: tenant.name, days: INVITE_TTL_DAYS, agreementNote: '', link: `${this.cfg.ADMIN_WEB_URL}/accept-invite?token=${encodeURIComponent(token)}` }, critical: true };
    await this.queues.add(QUEUES.NOTIFICATIONS, 'tenant.invite', job).catch(() => undefined);
    return { userId, role: input.role, branchId, inviteToken: token };
  }

  async update(t: TenantContext, userId: string, patch: { role?: string; branchId?: string | null; status?: 'ACTIVE' | 'SUSPENDED' }) {
    const target = await this.prisma.tenantMembership.findUnique({ where: { tenantId_userId: { tenantId: t.tenantId, userId } } });
    // Same answer for "not in this business" and "not yours to manage": nothing to learn from probing ids.
    if (!target || userId === t.userId || !canManageMember(t, target)) throw new AppError('NOT_FOUND', 'Team member not found');
    if (patch.role && (!isTenantRole(patch.role) || !canGrant(t.role, patch.role))) throw new AppError('FORBIDDEN', 'You cannot grant that role');
    if (patch.branchId !== undefined) {
      if (!canPlaceInBranch(t, patch.branchId)) throw new AppError('FORBIDDEN', 'You can only place people in your own branch');
      if (patch.branchId && !(await this.prisma.branch.findFirst({ where: { id: patch.branchId, tenantId: t.tenantId, status: 'ACTIVE' }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Branch not found');
    }
    if (patch.status && target.status === 'INVITED') throw new AppError('CONFLICT', 'This person has not accepted the invitation yet');
    const after = await this.prisma.tenantMembership.update({ where: { id: target.id }, data: { role: patch.role, branchId: patch.branchId, status: patch.status } });
    // Sign-out of a removed person does not wait for their token to expire: the guard re-checks membership every request.
    await this.audit.record({ actorId: t.userId, action: 'tenant.member.update', entityType: 'Tenant', entityId: t.tenantId, before: { userId, role: target.role, branchId: target.branchId, status: target.status }, after: { userId, role: after.role, branchId: after.branchId, status: after.status } });
    return { userId, role: after.role, branchId: after.branchId, status: after.status };
  }
}
