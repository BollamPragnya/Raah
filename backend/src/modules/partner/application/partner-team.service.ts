import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { IdentityAccounts } from '../../identity';
import { INVITABLE_ROLES, INVITE_TTL_MS, normaliseRole } from '../domain/team';
import { PartnerNotificationsService } from './partner-notifications.service';

/** The people who can sign in to one partner account, and the invitations to add more (K23). */
@Injectable()
export class PartnerTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: IdentityAccounts,
    private readonly audit: AuditService,
    private readonly bell: PartnerNotificationsService,
  ) {}

  async list(partnerId: string) {
    const [members, invites] = await Promise.all([
      this.prisma.partnerUser.findMany({ where: { partnerId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.partnerInvite.findMany({ where: { partnerId, acceptedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } }),
    ]);
    const users = await this.prisma.user.findMany({ where: { id: { in: members.map((m) => m.userId) } }, select: { id: true, name: true, email: true, status: true } });
    return {
      members: members.map((m) => {
        const u = users.find((x) => x.id === m.userId);
        return { userId: m.userId, name: u?.name ?? null, email: u?.email ?? null, role: normaliseRole(m.role), active: u?.status === 'ACTIVE', joinedAt: m.createdAt };
      }),
      invites: invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt })),
    };
  }

  /** The raw token is returned once so the owner can share the link; only its hash is stored. */
  async invite(partnerId: string, actorId: string, input: { email: string; role: string }) {
    if (!(INVITABLE_ROLES as readonly string[]).includes(input.role)) throw new AppError('VALIDATION_FAILED', 'role must be MANAGER or VIEWER');
    const email = input.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) throw new AppError('CONFLICT', 'An account with this email already exists');
    await this.prisma.partnerInvite.deleteMany({ where: { partnerId, email, acceptedAt: null } });
    const token = randomBytes(24).toString('base64url');
    const row = await this.prisma.partnerInvite.create({ data: { id: uuid7(), partnerId, email, role: input.role, tokenHash: sha256(token), invitedBy: actorId, expiresAt: new Date(Date.now() + INVITE_TTL_MS) } });
    await this.audit.record({ actorId, action: 'partner.team.invited', entityType: 'partner', entityId: partnerId, after: { email, role: input.role } });
    return { id: row.id, email, role: row.role, expiresAt: row.expiresAt, token };
  }

  async revokeInvite(partnerId: string, actorId: string, id: string): Promise<void> {
    const { count } = await this.prisma.partnerInvite.deleteMany({ where: { id, partnerId, acceptedAt: null } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Invitation not found');
    await this.audit.record({ actorId, action: 'partner.team.invite_revoked', entityType: 'partner', entityId: partnerId, after: { inviteId: id } });
  }

  /** Public: an invitee turns a valid token into a login on the inviting partner. */
  async accept(token: string, input: { name: string; password: string }) {
    const invite = await this.prisma.partnerInvite.findUnique({ where: { tokenHash: sha256(token) } });
    if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) throw new AppError('NOT_FOUND', 'This invitation is invalid or has expired');
    const { id: userId } = await this.accounts.createPartnerLogin({ email: invite.email, name: input.name, password: input.password });
    try {
      const { count } = await this.prisma.partnerInvite.updateMany({ where: { id: invite.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
      if (count !== 1) throw new AppError('NOT_FOUND', 'This invitation is invalid or has expired');
      await this.prisma.partnerUser.create({ data: { userId, partnerId: invite.partnerId, role: invite.role } });
    } catch (err) {
      await this.accounts.setStatus(userId, 'SUSPENDED');
      throw err;
    }
    await this.audit.record({ actorId: userId, action: 'partner.team.joined', entityType: 'partner', entityId: invite.partnerId, after: { role: invite.role } });
    await this.bell.notify(invite.partnerId, { kind: 'team.joined', title: `${input.name} joined your team`, body: `Role: ${invite.role.toLowerCase()}`, link: '/team' });
    return { partnerId: invite.partnerId, role: invite.role, email: invite.email };
  }

  async setRole(partnerId: string, actorId: string, userId: string, role: string) {
    if (!(INVITABLE_ROLES as readonly string[]).includes(role)) throw new AppError('VALIDATION_FAILED', 'role must be MANAGER or VIEWER');
    const member = await this.mustFind(partnerId, userId);
    if (member.role === 'OWNER') throw new AppError('CONFLICT', 'The owner role cannot be changed');
    await this.prisma.partnerUser.update({ where: { userId }, data: { role } });
    await this.audit.record({ actorId, action: 'partner.team.role_changed', entityType: 'partner', entityId: partnerId, before: { userId, role: member.role }, after: { userId, role } });
    return { userId, role };
  }

  async remove(partnerId: string, actorId: string, userId: string): Promise<void> {
    const member = await this.mustFind(partnerId, userId);
    if (member.role === 'OWNER') throw new AppError('CONFLICT', 'The owner cannot be removed');
    await this.prisma.partnerUser.delete({ where: { userId } });
    await this.accounts.setStatus(userId, 'SUSPENDED');
    await this.audit.record({ actorId, action: 'partner.team.removed', entityType: 'partner', entityId: partnerId, before: { userId, role: member.role } });
  }

  private async mustFind(partnerId: string, userId: string) {
    const member = await this.prisma.partnerUser.findFirst({ where: { partnerId, userId } });
    if (!member) throw new AppError('NOT_FOUND', 'Team member not found');
    return member;
  }
}
