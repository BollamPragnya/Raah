import { Inject, Injectable } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuthUser } from '../../../common/auth/auth.types';
import { JwtKeys } from '../../../common/auth/jwt-keys';
import { randomToken, sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: 'Bearer';
}

export interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

/**
 * Short-lived RS256 access tokens + rotating opaque refresh tokens. Refresh
 * tokens are stored hashed and chained into a family; presenting a token that
 * was already rotated is treated as theft and revokes the whole family.
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: JwtKeys,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async issue(user: { id: string; kind: 'CUSTOMER' | 'STAFF' | 'PARTNER' | 'TENANT'; roles: RoleName[] }, client: ClientInfo, family?: { familyId: string; parentId: string }): Promise<TokenPair> {
    const sessionId = uuid7();
    const refreshToken = randomToken(48);
    await this.prisma.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        familyId: family?.familyId ?? uuid7(),
        parentId: family?.parentId,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + this.cfg.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
        ip: client.ip,
        userAgent: client.userAgent?.slice(0, 255),
      },
    });
    const authUser: AuthUser = {
      sub: user.id,
      roles: user.roles as AuthUser['roles'],
      kind: user.kind === 'STAFF' ? 'staff' : user.kind === 'PARTNER' ? 'partner' : user.kind === 'TENANT' ? 'tenant' : 'customer',
      sid: sessionId,
    };
    const { token, expiresIn } = await this.keys.signAccessToken(authUser);
    return { accessToken: token, refreshToken, expiresIn, tokenType: 'Bearer' };
  }

  async refresh(refreshToken: string, client: ClientInfo): Promise<TokenPair> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { user: true },
    });
    if (!session) throw new AppError('AUTH_REFRESH_INVALID');

    if (session.revokedAt || session.usedAt) {
      // A rotated/revoked token came back: assume it leaked and kill the family.
      await this.revokeFamily(session.familyId);
      throw new AppError('AUTH_REFRESH_REUSED');
    }
    if (session.expiresAt <= new Date() || session.user.status !== 'ACTIVE') {
      throw new AppError('AUTH_REFRESH_INVALID');
    }

    // Atomic claim: of two concurrent refreshes with one token, exactly one wins.
    const { count } = await this.prisma.session.updateMany({
      where: { id: session.id, usedAt: null, revokedAt: null },
      data: { usedAt: new Date() },
    });
    if (count !== 1) {
      await this.revokeFamily(session.familyId);
      throw new AppError('AUTH_REFRESH_REUSED');
    }
    return this.issue(session.user, client, { familyId: session.familyId, parentId: session.id });
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async logout(refreshToken: string): Promise<void> {
    const session = await this.prisma.session.findUnique({ where: { tokenHash: sha256(refreshToken) } });
    if (session) await this.revokeFamily(session.familyId);
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}
