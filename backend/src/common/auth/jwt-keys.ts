import { Inject, Injectable, Logger } from '@nestjs/common';
import { generateKeyPairSync } from 'node:crypto';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { SignJWT, jwtVerify, type KeyLike } from 'jose';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { AuthUser } from './auth.types';

/**
 * RS256 key material. Production loads PEMs injected from Secrets Manager (the
 * private key is itself provisioned by KMS-backed tooling); development
 * generates a throw-away pair so tokens just work locally.
 */
@Injectable()
export class JwtKeys {
  private readonly logger = new Logger(JwtKeys.name);
  private readonly privateKey: KeyLike;
  private readonly publicKey: KeyLike;
  readonly kid: string;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    let privatePem = cfg.JWT_PRIVATE_KEY?.replace(/\\n/g, '\n');
    let publicPem = cfg.JWT_PUBLIC_KEY?.replace(/\\n/g, '\n');
    if (!privatePem || !publicPem) {
      this.logger.warn('JWT keys not configured: generating an ephemeral RS256 pair (development only)');
      const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
      privatePem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      publicPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    }
    this.privateKey = createPrivateKey(privatePem);
    this.publicKey = createPublicKey(publicPem);
    this.kid = 'k1';
  }

  async signAccessToken(user: AuthUser): Promise<{ token: string; expiresIn: number }> {
    const expiresIn = this.cfg.ACCESS_TOKEN_TTL_SECONDS;
    const token = await new SignJWT({ roles: user.roles, kind: user.kind, sid: user.sid })
      .setProtectedHeader({ alg: 'RS256', kid: this.kid })
      .setSubject(user.sub)
      .setIssuer(this.cfg.JWT_ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${expiresIn}s`)
      .sign(this.privateKey);
    return { token, expiresIn };
  }

  async verifyAccessToken(token: string): Promise<AuthUser> {
    const { payload } = await jwtVerify(token, this.publicKey, {
      issuer: this.cfg.JWT_ISSUER,
      algorithms: ['RS256'],
    });
    if (!payload.sub) throw new Error('token without subject');
    return {
      sub: payload.sub,
      roles: (payload.roles as AuthUser['roles']) ?? [],
      kind: (payload.kind as AuthUser['kind']) ?? 'customer',
      sid: String(payload.sid ?? ''),
    };
  }
}
