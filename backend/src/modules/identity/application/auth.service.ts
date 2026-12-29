import { Inject, Injectable } from '@nestjs/common';
import { User } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { countBusinessEvent } from '../../../common/observability/metrics';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { OAUTH_VERIFIER, OAuthProvider, OAuthVerifier } from '../infrastructure/oauth-verifier';
import { isoCountry } from '../domain/countries';
import { OtpService } from './otp.service';
import { ClientInfo, SessionService, TokenPair } from './session.service';

export interface LoginResult extends TokenPair {
  user: { id: string; name: string | null; phone: string | null; email: string | null; isNewUser: boolean };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly outbox: OutboxService,
    @Inject(OAUTH_VERIFIER) private readonly oauth: OAuthVerifier,
  ) {}

  async loginWithOtp(rawPhone: string, code: string, client: ClientInfo, country?: string): Promise<LoginResult> {
    const signupCountry = this.requireCountry(country);
    const phone = await this.otp.verify(rawPhone, code);
    const { user, isNew } = await this.findOrCreateByPhone(phone, signupCountry);
    return this.finish(user, isNew, client);
  }

  /**
   * Guest checkout. Always a brand-new account: an email already in use is not
   * attached, so a guest can never sign in as (or see the bookings of) someone else.
   */
  async loginAsGuest(name: string | undefined, email: string | undefined, client: ClientInfo): Promise<LoginResult> {
    const normalised = email?.trim().toLowerCase();
    const taken = normalised ? await this.prisma.user.findUnique({ where: { email: normalised } }) : null;
    const user = await this.prisma.inTransaction(async (tx) => {
      const u = await tx.user.create({
        data: { id: uuid7(), kind: 'CUSTOMER', roles: ['CUSTOMER'], name: name?.trim() || 'Guest', email: taken ? undefined : normalised },
      });
      await this.outbox.publish(tx, {
        name: 'user.registered',
        payload: { userId: u.id, via: 'guest' },
        aggregateType: 'user',
        aggregateId: u.id,
      });
      return u;
    });
    return this.finish(user, true, client);
  }

  async loginWithOAuth(provider: OAuthProvider, idToken: string, client: ClientInfo, nonce?: string, country?: string): Promise<LoginResult> {
    const signupCountry = this.requireCountry(country);
    const identity = await this.oauth.verify(provider, idToken, nonce);
    await this.consumeToken(provider, identity.tokenHash, identity.expiresAt);

    const existing = await this.prisma.oAuthIdentity.findUnique({
      where: { provider_subject: { provider, subject: identity.subject } },
      include: { user: true },
    });
    if (existing) return this.finish(existing.user, false, client);

    // Link to an existing account only when the provider vouches for the email.
    const byEmail =
      identity.email && identity.emailVerified
        ? await this.prisma.user.findUnique({ where: { email: identity.email } })
        : null;

    const { user, isNew } = await this.prisma.inTransaction(async (tx) => {
      let u = byEmail;
      let created = false;
      if (!u) {
        u = await tx.user.create({
          data: {
            id: uuid7(),
            kind: 'CUSTOMER',
            roles: ['CUSTOMER'],
            email: identity.emailVerified ? identity.email : undefined,
            name: identity.name,
            country: signupCountry,
          },
        });
        created = true;
        await this.outbox.publish(tx, {
          name: 'user.registered',
          payload: { userId: u.id, via: provider },
          aggregateType: 'user',
          aggregateId: u.id,
        });
      }
      await tx.oAuthIdentity.create({
        data: { id: uuid7(), provider, subject: identity.subject, userId: u.id, email: identity.email },
      });
      return { user: u, isNew: created };
    });
    return this.finish(user, isNew, client);
  }

  /** A supplied country must be an assigned ISO 3166-1 alpha-2 code; absent is fine. */
  private requireCountry(country?: string): string | undefined {
    if (country === undefined || country === '') return undefined;
    const c = isoCountry(country);
    if (!c) throw new AppError('VALIDATION_FAILED', 'country must be an ISO 3166-1 alpha-2 code');
    return c;
  }

  /** An ID token buys one session. A second exchange of the same token is a replay. */
  private async consumeToken(provider: OAuthProvider, tokenHash: string, expiresAt: Date): Promise<void> {
    try {
      await this.prisma.oAuthTokenUse.create({ data: { tokenHash, provider, expiresAt } });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('AUTH_OAUTH_INVALID', 'This sign-in token has already been used');
      throw err;
    }
    // Opportunistic cleanup keeps the table small without a scheduled job.
    if (Math.random() < 0.02) await this.prisma.oAuthTokenUse.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => undefined);
  }

  private async findOrCreateByPhone(phone: string, country?: string): Promise<{ user: User; isNew: boolean }> {
    const existing = await this.prisma.user.findUnique({ where: { phone } });
    if (existing) return { user: existing, isNew: false };
    try {
      const user = await this.prisma.inTransaction(async (tx) => {
        const u = await tx.user.create({ data: { id: uuid7(), kind: 'CUSTOMER', roles: ['CUSTOMER'], phone, country } });
        await this.outbox.publish(tx, {
          name: 'user.registered',
          payload: { userId: u.id, via: 'otp' },
          aggregateType: 'user',
          aggregateId: u.id,
        });
        return u;
      });
      return { user, isNew: true };
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        // Lost a registration race with a parallel verify: use the winner.
        const user = await this.prisma.user.findUniqueOrThrow({ where: { phone } });
        return { user, isNew: false };
      }
      throw err;
    }
  }

  private async finish(user: User, isNew: boolean, client: ClientInfo): Promise<LoginResult> {
    if (user.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'Account is not active');
    // OTP and OAuth prove a phone or an email, not a password and 2FA. Staff, partner and tenant accounts sign in
    // through their own endpoints, so a shared phone number or email can never turn into one of those sessions here.
    if (user.kind !== 'CUSTOMER') throw new AppError('FORBIDDEN', 'Use the sign-in page for your account type');
    const tokens = await this.sessions.issue(user, client);
    if (isNew) countBusinessEvent('user_registered');
    countBusinessEvent('user_login');
    return {
      ...tokens,
      user: { id: user.id, name: user.name, phone: user.phone, email: user.email, isNewUser: isNew },
    };
  }
}
