import { Inject, Injectable } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser, STAFF_ROLES } from '../../../common/auth/auth.types';
import { FieldCipher } from '../../../common/crypto/field-cipher';
import { hashPassword, verifyPassword } from '../../../common/crypto/hash';
import { generateTotpSecret, totpUri, verifyTotp } from '../../../common/crypto/totp';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { ClientInfo, SessionService, TokenPair } from './session.service';

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// Verified against when the account doesn't exist, so timing doesn't reveal valid emails.
const DUMMY_HASH =
  'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

export interface StaffLoginInput {
  email: string;
  password: string;
  totp?: string;
}

export interface CreateStaffInput {
  email: string;
  name: string;
  password: string;
  roles: RoleName[];
  ipAllowlist?: string[];
  phone?: string;
}

/** Staff sign-in: password + TOTP 2FA + per-user IP allowlist + lockout. */
@Injectable()
export class StaffAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /** `kind` keeps the two populations apart: a partner password never opens the admin console, and vice versa. */
  async login(input: StaffLoginInput, client: ClientInfo, kind: 'STAFF' | 'PARTNER' | 'TENANT' = 'STAFF'): Promise<TokenPair> {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email }, include: { staff: true } });
    const cred = user?.kind === kind ? user.staff : null;

    const passwordOk = await verifyPassword(input.password, cred?.passwordHash ?? DUMMY_HASH);
    if (!user || !cred) throw new AppError('AUTH_CREDENTIALS_INVALID');
    if (user.deletedAt || user.status === 'DELETED') {
      throw new AppError('AUTH_ACCOUNT_DELETED', 'This account has been deactivated.');
    }
    if (user.status === 'SUSPENDED') {
      throw new AppError('AUTH_ACCOUNT_SUSPENDED', 'Your account has been suspended. Please contact your administrator.');
    }
    if (cred.lockedUntil && cred.lockedUntil > new Date()) {
      throw new AppError('AUTH_OTP_LOCKED', 'Account temporarily locked', { lockedUntil: cred.lockedUntil });
    }

    if (!passwordOk) {
      const failed = cred.failedAttempts + 1;
      await this.prisma.staffCredential.update({
        where: { userId: user.id },
        data: {
          failedAttempts: failed,
          lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        },
      });
      throw new AppError('AUTH_CREDENTIALS_INVALID');
    }

    this.assertIpAllowed(cred.ipAllowlist, client.ip, kind === 'STAFF');

    if (cred.totpEnabled) {
      if (!input.totp) throw new AppError('AUTH_2FA_REQUIRED');
      const secret = await this.cipher.decrypt(cred.totpSecretEnc!);
      if (!verifyTotp(secret, input.totp)) {
        await this.prisma.staffCredential.update({
          where: { userId: user.id },
          data: { failedAttempts: { increment: 1 } },
        });
        throw new AppError('AUTH_2FA_INVALID');
      }
    }

    await this.prisma.staffCredential.update({
      where: { userId: user.id },
      data: { failedAttempts: 0, lockedUntil: null },
    });
    return this.sessions.issue(user, client);
  }

  /** The mandatory-allowlist switch is for platform staff; tenant users may still opt in to one. */
  private assertIpAllowed(allowlist: string[], ip: string | undefined, enforceRequired: boolean): void {
    if (allowlist.length === 0) {
      if (enforceRequired && this.cfg.ADMIN_IP_ALLOWLIST_ENFORCED) throw new AppError('AUTH_IP_NOT_ALLOWED', 'No IP allowlist configured');
      return;
    }
    if (!ip || !allowlist.some((rule) => ipMatches(rule, ip))) throw new AppError('AUTH_IP_NOT_ALLOWED');
  }

  async beginTwoFactorSetup(userId: string): Promise<{ secret: string; otpauthUri: string }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = generateTotpSecret();
    await this.prisma.staffCredential.update({
      where: { userId },
      data: { totpSecretEnc: await this.cipher.encrypt(secret), totpEnabled: false },
    });
    return { secret, otpauthUri: totpUri(secret, user.email ?? userId) };
  }

  async enableTwoFactor(userId: string, code: string): Promise<void> {
    const cred = await this.prisma.staffCredential.findUniqueOrThrow({ where: { userId } });
    if (!cred.totpSecretEnc) throw new AppError('AUTH_2FA_INVALID', 'Run setup first');
    if (!verifyTotp(await this.cipher.decrypt(cred.totpSecretEnc), code)) throw new AppError('AUTH_2FA_INVALID');
    await this.prisma.staffCredential.update({ where: { userId }, data: { totpEnabled: true } });
  }

  /** The signed-in staff member's own account page. Credentials are never selected. */
  async getProfile(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { staff: true } });
    const lastSession = await this.prisma.session.findFirst({ where: { userId, parentId: null }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, ip: true } });
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      roles: u.roles,
      status: u.status,
      locale: u.locale,
      avatarUrl: u.avatarUrl,
      createdAt: u.createdAt,
      totpEnabled: u.staff?.totpEnabled ?? false,
      ipAllowlist: u.staff?.ipAllowlist ?? [],
      lastSignInAt: lastSession?.createdAt ?? null,
      lastSignInIp: lastSession?.ip ?? null,
    };
  }

  async updateProfile(userId: string, patch: { name?: string; phone?: string; locale?: string }) {
    try {
      await this.prisma.user.update({ where: { id: userId }, data: { name: patch.name?.trim(), phone: patch.phone?.trim() || undefined, locale: patch.locale } });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'Phone number already in use');
      throw err;
    }
    await this.audit.record({ actorId: userId, action: 'identity.staff.profile_update', entityType: 'user', entityId: userId, after: patch });
    return this.getProfile(userId);
  }

  /** Uses a photo this person uploaded through the media pipeline (purpose PROFILE_PHOTO) and has confirmed. */
  async setAvatar(userId: string, assetId: string) {
    const m = await this.prisma.media.findFirst({ where: { id: assetId, ownerType: 'STAFF', ownerId: userId, purpose: 'PROFILE_PHOTO', status: 'READY' } });
    if (!m) throw new AppError('VALIDATION_FAILED', 'That photo was not found or has not finished uploading');
    const previous = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { avatarUrl: true } });
    const avatarUrl = m.key.startsWith('https://') ? m.key : this.storage.publicUrl(m.key);
    await this.prisma.user.update({ where: { id: userId }, data: { avatarUrl } });
    await this.audit.record({ actorId: userId, action: 'identity.staff.avatar_set', entityType: 'user', entityId: userId, before: { avatarUrl: previous.avatarUrl }, after: { avatarUrl } });
    await this.dropOldAvatars(userId, m.id);
    return this.getProfile(userId);
  }

  async removeAvatar(userId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { avatarUrl: null } });
    await this.audit.record({ actorId: userId, action: 'identity.staff.avatar_remove', entityType: 'user', entityId: userId });
    await this.dropOldAvatars(userId);
    return this.getProfile(userId);
  }

  /** Earlier profile photos are no longer used; delete the files so they do not pile up. */
  private async dropOldAvatars(userId: string, keepId?: string): Promise<void> {
    const old = await this.prisma.media.findMany({ where: { ownerType: 'STAFF', ownerId: userId, purpose: 'PROFILE_PHOTO', ...(keepId ? { id: { not: keepId } } : {}) }, select: { id: true, key: true } });
    for (const m of old) {
      await this.storage.delete({ bucket: 'public', key: m.key }).catch(() => undefined);
      await this.prisma.media.delete({ where: { id: m.id } }).catch(() => undefined);
    }
  }

  /** Needs the current password. Every other device is signed out; this one stays. */
  async changePassword(user: AuthUser, currentPassword: string, newPassword: string): Promise<void> {
    const cred = await this.prisma.staffCredential.findUniqueOrThrow({ where: { userId: user.sub } });
    if (!(await verifyPassword(currentPassword, cred.passwordHash))) throw new AppError('AUTH_CREDENTIALS_INVALID', 'Current password is incorrect');
    if (newPassword.length < 12) throw new AppError('VALIDATION_FAILED', 'Password must be at least 12 characters');
    if (newPassword === currentPassword) throw new AppError('VALIDATION_FAILED', 'The new password must differ from the current one');
    await this.prisma.staffCredential.update({ where: { userId: user.sub }, data: { passwordHash: await hashPassword(newPassword), failedAttempts: 0, lockedUntil: null } });
    await this.revokeOtherSessions(user);
    await this.audit.record({ actorId: user.sub, action: 'identity.staff.password_change', entityType: 'user', entityId: user.sub });
  }

  /** Needs the password and a current authenticator code, so a stolen session cannot switch 2FA off. */
  async disableTwoFactor(userId: string, password: string, code: string): Promise<void> {
    const cred = await this.prisma.staffCredential.findUniqueOrThrow({ where: { userId } });
    if (!(await verifyPassword(password, cred.passwordHash))) throw new AppError('AUTH_CREDENTIALS_INVALID', 'Password is incorrect');
    if (!cred.totpEnabled || !cred.totpSecretEnc) return;
    if (!verifyTotp(await this.cipher.decrypt(cred.totpSecretEnc), code)) throw new AppError('AUTH_2FA_INVALID');
    await this.prisma.staffCredential.update({ where: { userId }, data: { totpEnabled: false, totpSecretEnc: null } });
    await this.audit.record({ actorId: userId, action: 'identity.staff.2fa_disable', entityType: 'user', entityId: userId });
  }

  /** One row per signed-in device (a refresh chain is one device). */
  async listSessions(user: AuthUser) {
    const currentFamily = await this.currentFamily(user);
    const rows = await this.prisma.session.findMany({
      where: { userId: user.sub, revokedAt: null, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, familyId: true, ip: true, userAgent: true, createdAt: true },
    });
    return rows.map(({ familyId, ...r }) => ({ ...r, current: familyId === currentFamily }));
  }

  async revokeOtherSessions(user: AuthUser): Promise<void> {
    const currentFamily = await this.currentFamily(user);
    await this.prisma.session.updateMany({
      where: { userId: user.sub, revokedAt: null, ...(currentFamily ? { familyId: { not: currentFamily } } : {}) },
      data: { revokedAt: new Date() },
    });
  }

  async revokeSession(user: AuthUser, sessionId: string): Promise<void> {
    const s = await this.prisma.session.findFirst({ where: { id: sessionId, userId: user.sub } });
    if (!s) throw new AppError('NOT_FOUND');
    await this.prisma.session.updateMany({ where: { familyId: s.familyId, userId: user.sub, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private async currentFamily(user: AuthUser): Promise<string | undefined> {
    if (!user.sid) return undefined;
    return (await this.prisma.session.findUnique({ where: { id: user.sid }, select: { familyId: true } }))?.familyId;
  }

  /** Everyone with a staff login. Credentials are never selected; only whether 2FA is on. */
  async listStaff() {
    const rows = await this.prisma.user.findMany({
      where: { kind: 'STAFF', deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        roles: true,
        status: true,
        createdAt: true,
        staff: {
          select: {
            totpEnabled: true,
            ipAllowlist: true,
            lockedUntil: true,
            failedAttempts: true,
          },
        },
      },
    });
    return rows.map(({ staff, ...u }) => ({
      ...u,
      totpEnabled: staff?.totpEnabled ?? false,
      ipAllowlist: staff?.ipAllowlist ?? [],
      lockedUntil: staff?.lockedUntil ?? null,
      failedAttempts: staff?.failedAttempts ?? 0,
    }));
  }

  async updateStaff(
    actor: AuthUser,
    id: string,
    input: { name?: string; phone?: string; roles?: RoleName[]; ipAllowlist?: string[] },
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { staff: true },
    });
    if (!existing || existing.kind !== 'STAFF' || existing.deletedAt) {
      throw new AppError('NOT_FOUND', 'Staff member not found');
    }

    if (input.roles) {
      const roles = input.roles.filter((r) => (STAFF_ROLES as readonly string[]).includes(r));
      if (roles.length === 0) throw new AppError('VALIDATION_FAILED', 'At least one staff role is required');
      if (roles.includes('SUPER_ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
        throw new AppError('FORBIDDEN', 'Only a super admin can grant super admin role');
      }
      if (existing.roles.includes('SUPER_ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
        throw new AppError('FORBIDDEN', 'Only a super admin can modify a super admin');
      }
    }

    const sanitizedPhone = input.phone !== undefined ? sanitizeAndValidatePhone(input.phone) : undefined;
    if (sanitizedPhone) {
      const phoneInUse = await this.prisma.user.findFirst({
        where: { phone: sanitizedPhone, id: { not: id } },
      });
      if (phoneInUse) {
        throw new AppError('CONFLICT', 'Phone number is already associated with another user');
      }
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.phone !== undefined ? { phone: sanitizedPhone } : {}),
        ...(input.roles ? { roles: input.roles } : {}),
        ...(input.ipAllowlist !== undefined
          ? {
              staff: {
                update: { ipAllowlist: input.ipAllowlist },
              },
            }
          : {}),
      },
      select: { id: true, name: true, email: true, phone: true, roles: true, status: true },
    });

    await this.audit.record({
      actorId: actor.sub,
      action: 'identity.staff.update',
      entityType: 'user',
      entityId: id,
      after: { name: updated.name, roles: updated.roles, phone: updated.phone },
    });

    return updated;
  }

  async updateStaffStatus(actor: AuthUser, id: string, status: 'ACTIVE' | 'SUSPENDED') {
    if (id === actor.sub) {
      throw new AppError('VALIDATION_FAILED', 'You cannot change your own status');
    }
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing || existing.kind !== 'STAFF' || existing.deletedAt) {
      throw new AppError('NOT_FOUND', 'Staff member not found');
    }
    if (existing.roles.includes('SUPER_ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN', 'Only a super admin can modify a super admin');
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { status },
      select: { id: true, status: true },
    });

    // If suspended, revoke all active sessions immediately
    if (status === 'SUSPENDED') {
      await this.prisma.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await this.audit.record({
      actorId: actor.sub,
      action: 'identity.staff.status',
      entityType: 'user',
      entityId: id,
      after: { status },
    });

    return updated;
  }

  async resetStaffPassword(actor: AuthUser, id: string, newPassword: string) {
    if (newPassword.length < 12) throw new AppError('VALIDATION_FAILED', 'Password must be at least 12 characters');
    const existing = await this.prisma.user.findUnique({ where: { id }, include: { staff: true } });
    if (!existing || existing.kind !== 'STAFF' || existing.deletedAt) {
      throw new AppError('NOT_FOUND', 'Staff member not found');
    }
    if (existing.roles.includes('SUPER_ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN', 'Only a super admin can reset a super admin password');
    }

    const passwordHash = await hashPassword(newPassword);
    await this.prisma.staffCredential.update({
      where: { userId: id },
      data: {
        passwordHash,
        failedAttempts: 0,
        lockedUntil: null,
      },
    });

    // Revoke all existing sessions so old logins must sign in with new password
    await this.prisma.session.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorId: actor.sub,
      action: 'identity.staff.reset_password',
      entityType: 'user',
      entityId: id,
    });

    return { ok: true };
  }

  async revokeStaffSessionsAdmin(actor: AuthUser, id: string) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing || existing.kind !== 'STAFF' || existing.deletedAt) {
      throw new AppError('NOT_FOUND', 'Staff member not found');
    }

    await this.prisma.session.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorId: actor.sub,
      action: 'identity.staff.revoke_sessions',
      entityType: 'user',
      entityId: id,
    });

    return { ok: true };
  }

  async deleteStaff(actor: AuthUser, id: string) {
    if (id === actor.sub) {
      throw new AppError('VALIDATION_FAILED', 'You cannot delete your own account');
    }
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing || existing.kind !== 'STAFF' || existing.deletedAt) {
      throw new AppError('NOT_FOUND', 'Staff member not found');
    }
    if (existing.roles.includes('SUPER_ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN', 'Only a super admin can delete a super admin');
    }

    // Soft delete
    await this.prisma.user.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        status: 'DELETED',
      },
    });

    // Revoke all sessions
    await this.prisma.session.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorId: actor.sub,
      action: 'identity.staff.delete',
      entityType: 'user',
      entityId: id,
    });

    return { ok: true };
  }

  async createStaff(actor: AuthUser, input: CreateStaffInput): Promise<{ id: string }> {
    if (input.password.length < 12) throw new AppError('VALIDATION_FAILED', 'Password must be at least 12 characters');
    const roles = input.roles.filter((r) => (STAFF_ROLES as readonly string[]).includes(r));
    if (roles.length === 0) throw new AppError('VALIDATION_FAILED', 'At least one staff role is required');
    if (roles.includes('SUPER_ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN', 'Only a super admin can create another super admin');
    }

    // One account per email (and phone) across customers, businesses and staff: say so, rather than failing with a 500.
    const email = input.email.trim().toLowerCase();
    const taken = await this.prisma.user.findFirst({ where: { OR: [{ email }, ...(input.phone ? [{ phone: input.phone }] : [])] }, select: { email: true, kind: true } });
    if (taken) {
      const what = taken.email === email ? 'email' : 'phone number';
      throw new AppError('CONFLICT', `An account with this ${what} already exists${taken.kind === 'STAFF' ? '' : ' (a customer or business account)'}. Use a different ${what}.`);
    }

    const id = uuid7();
    const sanitizedPhone = sanitizeAndValidatePhone(input.phone);
    await this.prisma.user.create({
      data: {
        id,
        kind: 'STAFF',
        email,
        name: input.name,
        phone: sanitizedPhone,
        roles,
        staff: {
          create: { passwordHash: await hashPassword(input.password), ipAllowlist: input.ipAllowlist ?? [] },
        },
      },
    });
    await this.audit.record({
      actorId: actor.sub,
      action: 'identity.staff.create',
      entityType: 'user',
      entityId: id,
      after: { email: input.email, roles },
    });
    return { id };
  }
}

export function sanitizeAndValidatePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;

  if (!/^\+?[\d\s-]+$/.test(trimmed)) {
    throw new AppError('VALIDATION_FAILED', 'Phone number can only contain digits, spaces, hyphens, and an optional leading "+".');
  }

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) throw new AppError('VALIDATION_FAILED', 'Enter a valid phone number.');

  const isIndia = trimmed.startsWith('+91') || trimmed.startsWith('91');
  if (isIndia) {
    if (digits.length > 12) {
      throw new AppError('VALIDATION_FAILED', 'Indian mobile number (+91) cannot exceed 10 digits.');
    }
    if (digits.length < 12) {
      throw new AppError('VALIDATION_FAILED', 'Indian mobile number (+91) must have exactly 10 digits.');
    }
    const mobileDigits = digits.slice(2);
    if (!/^[6-9]\d{9}$/.test(mobileDigits)) {
      throw new AppError('VALIDATION_FAILED', 'Indian mobile number (+91) must be 10 digits starting with 6, 7, 8, or 9.');
    }
    return `+91 ${mobileDigits}`;
  } else if (!trimmed.startsWith('+')) {
    if (digits.length > 10) {
      throw new AppError('VALIDATION_FAILED', 'Indian mobile number cannot exceed 10 digits (include "+" for international numbers).');
    }
    if (digits.length < 10) {
      throw new AppError('VALIDATION_FAILED', 'Indian mobile number must have 10 digits.');
    }
    if (!/^[6-9]\d{9}$/.test(digits)) {
      throw new AppError('VALIDATION_FAILED', '10-digit mobile number must start with 6, 7, 8, or 9.');
    }
    return `+91 ${digits}`;
  }

  // Non-Indian international numbers (E.164)
  if (digits.length < 7) {
    throw new AppError('VALIDATION_FAILED', 'Phone number must be at least 7 digits.');
  }
  if (digits.length > 15) {
    throw new AppError('VALIDATION_FAILED', 'Phone number cannot exceed 15 digits (ITU-T E.164 standard).');
  }

  return trimmed;
}

/** Exact IPv4/IPv6 match or IPv4 CIDR (e.g. 10.0.0.0/24). */
export function ipMatches(rule: string, ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '');
  if (!rule.includes('/')) return rule === clean;
  const [base, bitsStr] = rule.split('/');
  const bits = Number(bitsStr);
  const a = ipv4ToInt(base!);
  const b = ipv4ToInt(clean);
  if (a === undefined || b === undefined || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

function ipv4ToInt(ip: string): number | undefined {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return undefined;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}
