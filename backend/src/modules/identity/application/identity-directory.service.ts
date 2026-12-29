import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';

export interface UserContact {
  userId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  locale: string;
}

/** Read-only contract other modules use to look users up (instead of reading identity tables). */
@Injectable()
export class IdentityDirectory {
  constructor(private readonly prisma: PrismaService) {}

  async getContact(userId: string): Promise<UserContact | undefined> {
    const u = await this.prisma.user.findUnique({ where: { id: userId } });
    return u && u.status === 'ACTIVE' ? toContact(u) : undefined;
  }

  async getContacts(userIds: string[]): Promise<Map<string, UserContact>> {
    const users = await this.prisma.user.findMany({ where: { id: { in: userIds }, status: 'ACTIVE' } });
    return new Map(users.map((u) => [u.id, toContact(u)]));
  }

  async findByPhone(phone: string): Promise<UserContact | undefined> {
    const u = await this.prisma.user.findUnique({ where: { phone } });
    return u ? toContact(u) : undefined;
  }

  /**
   * The customer account for a phone number, created if there is none yet (a consultant booking for someone who has
   * never signed in). Signing in later with an OTP to that number opens the same account, so My Bookings shows the trip.
   */
  async ensureCustomer(phone: string, details: { name?: string | null; email?: string | null } = {}): Promise<UserContact> {
    const existing = await this.prisma.user.findUnique({ where: { phone } });
    if (existing) {
      if (existing.kind !== 'CUSTOMER') throw new AppError('CONFLICT', 'This phone number belongs to a staff or partner account');
      return toContact(existing);
    }
    // An email already used by another account is left off rather than failing the booking.
    const emailFree = details.email ? !(await this.prisma.user.findUnique({ where: { email: details.email.toLowerCase() } })) : false;
    try {
      const u = await this.prisma.user.create({
        data: { id: uuid7(), kind: 'CUSTOMER', roles: ['CUSTOMER'], phone, name: details.name?.trim() || null, email: emailFree ? details.email!.toLowerCase() : undefined },
      });
      return toContact(u);
    } catch {
      // Created by a concurrent request (unique phone): use that one.
      return toContact(await this.prisma.user.findUniqueOrThrow({ where: { phone } }));
    }
  }

  /** Active staff holding any of the roles (used by CRM assignment and ops alerts). */
  async listStaffByRole(...roles: Array<'ADMIN' | 'OPS_MANAGER' | 'CONSULTANT' | 'SUPPORT_AGENT' | 'FINANCE'>) {
    const users = await this.prisma.user.findMany({
      where: { kind: 'STAFF', status: 'ACTIVE', roles: { hasSome: roles } },
    });
    return users.map(toContact);
  }
}

function toContact(u: { id: string; name: string | null; phone: string | null; email: string | null; locale: string }): UserContact {
  return { userId: u.id, name: u.name, phone: u.phone, email: u.email, locale: u.locale };
}
