import { Injectable } from '@nestjs/common';
import { hashPassword, verifyPassword } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';

export interface CreateLoginInput {
  email: string;
  name: string;
  password: string;
  phone?: string;
}

/**
 * Contract for modules that own a population of logins (partners today) but must not touch identity tables.
 * Partner users get kind PARTNER and role PARTNER, which no admin route accepts.
 */
@Injectable()
export class IdentityAccounts {
  constructor(private readonly prisma: PrismaService) {}

  async createPartnerLogin(input: CreateLoginInput): Promise<{ id: string }> {
    if (input.password.length < 10) throw new AppError('VALIDATION_FAILED', 'Password must be at least 10 characters');
    const email = input.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) throw new AppError('CONFLICT', 'An account with this email already exists');
    const id = uuid7();
    await this.prisma.user.create({
      data: { id, kind: 'PARTNER', email, name: input.name, phone: input.phone, roles: ['PARTNER'], staff: { create: { passwordHash: await hashPassword(input.password) } } },
    });
    return { id };
  }

  /**
   * A tenant (franchise / white-label) user. Kind TENANT and no roles, so no platform route accepts them.
   * There is no credential yet: the person sets a password by accepting an invitation.
   */
  async createTenantUser(input: { email: string; name: string; phone?: string }): Promise<{ id: string }> {
    const email = input.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) throw new AppError('CONFLICT', 'An account with this email already exists');
    const id = uuid7();
    await this.prisma.user.create({ data: { id, kind: 'TENANT', email, name: input.name, phone: input.phone, roles: [] } });
    return { id };
  }

  /** First password for an invited tenant user. Refuses if a credential already exists (an invite cannot reset a password). */
  async setInitialTenantPassword(userId: string, password: string): Promise<void> {
    if (password.length < 12) throw new AppError('VALIDATION_FAILED', 'Password must be at least 12 characters');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { staff: true } });
    if (!user || user.kind !== 'TENANT' || user.staff) throw new AppError('NOT_FOUND', 'This invitation is invalid or has expired');
    await this.prisma.staffCredential.create({ data: { userId, passwordHash: await hashPassword(password) } });
  }

  async setStatus(userId: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { status } });
  }

  async setPassword(userId: string, password: string): Promise<void> {
    if (password.length < 10) throw new AppError('VALIDATION_FAILED', 'Password must be at least 10 characters');
    await this.prisma.staffCredential.update({ where: { userId }, data: { passwordHash: await hashPassword(password), failedAttempts: 0, lockedUntil: null } });
  }

  async verifyPassword(userId: string, password: string): Promise<boolean> {
    const cred = await this.prisma.staffCredential.findUnique({ where: { userId } });
    if (!cred) return false;
    return verifyPassword(password, cred.passwordHash);
  }
}
