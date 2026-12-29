import { Injectable } from '@nestjs/common';
import { FieldCipher } from '../../../common/crypto/field-cipher';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { isoCountry } from '../domain/countries';
import { SessionService } from './session.service';

export interface TravellerInput {
  firstName: string;
  lastName: string;
  dob: string; // ISO date
  gender?: string;
  nationality?: string;
  passportNumber?: string;
  passportExpiry?: string;
  isPrimary?: boolean;
}

export interface TravellerView {
  id: string;
  firstName: string;
  lastName: string;
  dob: string;
  gender: string | null;
  nationality: string | null;
  passportLast4: string | null;
  passportExpiry: string | null;
  isPrimary: boolean;
}

const toDate = (iso: string): Date => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso.slice(0, 10)) throw new AppError('VALIDATION_FAILED', `Invalid date: ${iso}`);
  return d;
};

const cleanName = (value: string): string => value.trim().replace(/\s+/gu, ' ');

@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: FieldCipher,
    private readonly sessions: SessionService,
    private readonly outbox: OutboxService,
  ) {}

  async getMe(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (u.deletedAt || u.status === 'DELETED') {
      throw new AppError('UNAUTHENTICATED', 'Account has been deactivated');
    }
    if (u.status === 'SUSPENDED') {
      throw new AppError('UNAUTHENTICATED', 'Account is suspended');
    }
    return { id: u.id, name: u.name, phone: u.phone, email: u.email, locale: u.locale, country: u.country, roles: u.roles, kind: u.kind, avatarUrl: u.avatarUrl };
  }

  async updateMe(userId: string, patch: { name: string; email: string; locale?: string; country: string }) {
    const country = patch.country === undefined ? undefined : isoCountry(patch.country);
    if (patch.country !== undefined && !country) throw new AppError('VALIDATION_FAILED', 'country must be an ISO 3166-1 alpha-2 code');
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { name: cleanName(patch.name), email: patch.email.trim().toLowerCase(), locale: patch.locale, country },
      });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'Email already in use');
      throw err;
    }
    return this.getMe(userId);
  }

  async listTravellers(userId: string): Promise<TravellerView[]> {
    const rows = await this.prisma.traveller.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map(toView);
  }

  async addTraveller(userId: string, input: TravellerInput): Promise<TravellerView> {
    const firstName = cleanName(input.firstName);
    const lastName = cleanName(input.lastName);
    const dob = toDate(input.dob);
    if (dob > new Date()) throw new AppError('VALIDATION_FAILED', 'Date of birth cannot be in the future');
    const existing = await this.prisma.traveller.findMany({ where: { userId, deletedAt: null }, select: { firstName: true, lastName: true, dob: true } });
    const duplicate = existing.some((t) => cleanName(t.firstName).toLocaleLowerCase() === firstName.toLocaleLowerCase() && cleanName(t.lastName).toLocaleLowerCase() === lastName.toLocaleLowerCase() && t.dob.toISOString().slice(0, 10) === input.dob);
    if (duplicate) throw new AppError('CONFLICT', 'This traveller is already saved');
    const row = await this.prisma.traveller.create({
      data: {
        id: uuid7(),
        userId,
        firstName,
        lastName,
        dob,
        gender: input.gender,
        nationality: input.nationality,
        passportNumberEnc: input.passportNumber ? await this.cipher.encrypt(input.passportNumber) : undefined,
        passportLast4: input.passportNumber?.slice(-4),
        passportExpiry: input.passportExpiry ? toDate(input.passportExpiry) : undefined,
        isPrimary: input.isPrimary ?? false,
      },
    });
    return toView(row);
  }

  async updateTraveller(userId: string, id: string, input: Partial<TravellerInput>): Promise<TravellerView> {
    await this.mustOwn(userId, id);
    const dob = input.dob ? toDate(input.dob) : undefined;
    if (dob && dob > new Date()) throw new AppError('VALIDATION_FAILED', 'Date of birth cannot be in the future');
    const row = await this.prisma.traveller.update({
      where: { id },
      data: {
        firstName: input.firstName ? cleanName(input.firstName) : undefined,
        lastName: input.lastName ? cleanName(input.lastName) : undefined,
        dob,
        gender: input.gender,
        nationality: input.nationality,
        passportNumberEnc: input.passportNumber ? await this.cipher.encrypt(input.passportNumber) : undefined,
        passportLast4: input.passportNumber?.slice(-4),
        passportExpiry: input.passportExpiry ? toDate(input.passportExpiry) : undefined,
        isPrimary: input.isPrimary,
      },
    });
    return toView(row);
  }

  async removeTraveller(userId: string, id: string): Promise<void> {
    await this.mustOwn(userId, id);
    await this.prisma.traveller.update({
      where: { id },
      data: { deletedAt: new Date(), passportNumberEnc: null, passportLast4: null },
    });
  }

  /** Saved travellers the owner wants on a booking, with the passport still encrypted (copied as-is). */
  async getForBooking(userId: string, ids: string[]) {
    const rows = await this.prisma.traveller.findMany({ where: { id: { in: ids }, userId, deletedAt: null } });
    if (rows.length !== new Set(ids).size) throw new AppError('NOT_FOUND', 'One or more saved travellers were not found');
    return ids.map((id) => rows.find((r) => r.id === id)!);
  }

  /** Encrypts a passport number typed inline at checkout (same envelope as saved travellers). */
  encryptPassport(passportNumber: string): Promise<string> {
    return this.cipher.encrypt(passportNumber);
  }

  decryptPassport(envelope: string): Promise<string> {
    return this.cipher.decrypt(envelope);
  }

  /** Decrypts a passport number for a booking the owner is making. Never returned by the profile API. */
  async revealPassport(userId: string, travellerId: string): Promise<string | undefined> {
    const t = await this.mustOwn(userId, travellerId);
    return t.passportNumberEnc ? this.cipher.decrypt(t.passportNumberEnc) : undefined;
  }

  /** Account deletion: anonymise the identity, wipe traveller PII, keep financial records. */
  async deleteAccount(userId: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      await tx.traveller.deleteMany({ where: { userId } });
      await tx.oAuthIdentity.deleteMany({ where: { userId } });
      await tx.user.update({
        where: { id: userId },
        data: {
          status: 'DELETED',
          deletedAt: new Date(),
          name: null,
          email: null,
          phone: null,
        },
      });
      await this.outbox.publish(tx, {
        name: 'user.deleted',
        payload: { userId },
        aggregateType: 'user',
        aggregateId: userId,
      });
    });
    await this.sessions.revokeAllForUser(userId);
  }

  private async mustOwn(userId: string, id: string) {
    const t = await this.prisma.traveller.findFirst({ where: { id, userId, deletedAt: null } });
    if (!t) throw new AppError('NOT_FOUND', 'Traveller not found');
    return t;
  }
}

function toView(t: {
  id: string;
  firstName: string;
  lastName: string;
  dob: Date;
  gender: string | null;
  nationality: string | null;
  passportLast4: string | null;
  passportExpiry: Date | null;
  isPrimary: boolean;
}): TravellerView {
  return {
    id: t.id,
    firstName: t.firstName,
    lastName: t.lastName,
    dob: t.dob.toISOString().slice(0, 10),
    gender: t.gender,
    nationality: t.nationality,
    passportLast4: t.passportLast4,
    passportExpiry: t.passportExpiry?.toISOString().slice(0, 10) ?? null,
    isPrimary: t.isPrimary,
  };
}
