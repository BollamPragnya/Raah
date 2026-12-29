import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';

export type OAuthProvider = 'google' | 'apple';

export interface VerifiedOAuthIdentity {
  provider: OAuthProvider;
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  /** Stable fingerprint of this exact token, for one-time-use tracking. */
  tokenHash: string;
  expiresAt: Date;
}

export interface OAuthVerifier {
  /** When `nonce` is given the token must have been issued for it (raw, or SHA-256 hex as Apple does). */
  verify(provider: OAuthProvider, idToken: string, nonce?: string): Promise<VerifiedOAuthIdentity>;
}

export const tokenFingerprint = (provider: OAuthProvider, idToken: string): string =>
  createHash('sha256').update(`${provider}:${idToken}`).digest('hex');

/** True when the token's nonce claim matches the nonce the client generated. */
export function nonceMatches(claim: unknown, nonce: string): boolean {
  if (typeof claim !== 'string' || !claim) return false;
  return claim === nonce || claim === createHash('sha256').update(nonce).digest('hex');
}

export const OAUTH_VERIFIER = Symbol('OAUTH_VERIFIER');

const PROVIDERS = {
  google: { jwks: 'https://www.googleapis.com/oauth2/v3/certs', issuers: ['https://accounts.google.com', 'accounts.google.com'] },
  apple: { jwks: 'https://appleid.apple.com/auth/keys', issuers: ['https://appleid.apple.com'] },
} as const;

/** Verifies Google / Apple ID tokens against the providers' public JWKS. */
@Injectable()
export class JwksOAuthVerifier implements OAuthVerifier {
  private readonly keySets = {
    google: createRemoteJWKSet(new URL(PROVIDERS.google.jwks)),
    apple: createRemoteJWKSet(new URL(PROVIDERS.apple.jwks)),
  };

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async verify(provider: OAuthProvider, idToken: string, nonce?: string): Promise<VerifiedOAuthIdentity> {
    const audiences = (provider === 'google' ? this.cfg.GOOGLE_CLIENT_IDS : this.cfg.APPLE_CLIENT_IDS)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (audiences.length === 0) throw new AppError('AUTH_OAUTH_INVALID', `${provider} sign-in is not configured`);
    try {
      const { payload } = await jwtVerify(idToken, this.keySets[provider], {
        issuer: [...PROVIDERS[provider].issuers],
        audience: audiences,
      });
      if (!payload.sub) throw new Error('missing sub');
      if (nonce !== undefined && !nonceMatches(payload.nonce, nonce)) throw new Error('nonce mismatch');
      return {
        tokenHash: tokenFingerprint(provider, idToken),
        expiresAt: new Date((payload.exp ?? Math.floor(Date.now() / 1000) + 3600) * 1000),
        provider,
        subject: payload.sub,
        email: typeof payload.email === 'string' ? payload.email.toLowerCase() : undefined,
        emailVerified: payload.email_verified === true || payload.email_verified === 'true',
        name: typeof payload.name === 'string' ? payload.name : undefined,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('AUTH_OAUTH_INVALID');
    }
  }
}
