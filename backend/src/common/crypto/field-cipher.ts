import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { KmsKeyEncryptionProvider } from './kms-key-provider';

/**
 * Key-encryption-key (KEK) provider. In production this is backed by AWS KMS
 * (GenerateDataKey / Decrypt); locally an AES key from FIELD_ENCRYPTION_KEY
 * plays the KEK role so the envelope format is identical.
 */
export interface KeyEncryptionProvider {
  wrap(dataKey: Buffer): Promise<string>;
  unwrap(wrapped: string): Promise<Buffer>;
}

export const KEY_ENCRYPTION_PROVIDER = Symbol('KEY_ENCRYPTION_PROVIDER');

export class LocalKeyEncryptionProvider implements KeyEncryptionProvider {
  constructor(private readonly kek: Buffer) {
    if (kek.length !== 32) throw new Error('FIELD_ENCRYPTION_KEY must be 32 bytes (base64)');
  }

  async wrap(dataKey: Buffer): Promise<string> {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.kek, iv);
    const ct = Buffer.concat([c.update(dataKey), c.final()]);
    return [iv, c.getAuthTag(), ct].map((b) => b.toString('base64url')).join('.');
  }

  async unwrap(wrapped: string): Promise<Buffer> {
    const [iv, tag, ct] = wrapped.split('.').map((p) => Buffer.from(p, 'base64url'));
    const d = createDecipheriv('aes-256-gcm', this.kek, iv!);
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(ct!), d.final()]);
  }
}

/**
 * Envelope encryption for sensitive fields (e.g. passport numbers). Each value
 * gets its own random data key; only the wrapped key is stored beside the
 * ciphertext, so a DB dump alone reveals nothing.
 * Format: v1.<wrappedKey>.<iv>.<tag>.<ciphertext>   (all base64url)
 */
@Injectable()
export class FieldCipher {
  constructor(@Inject(KEY_ENCRYPTION_PROVIDER) private readonly kek: KeyEncryptionProvider) {}

  async encrypt(plaintext: string): Promise<string> {
    const dek = randomBytes(32);
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', dek, iv);
    const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
    const wrapped = await this.kek.wrap(dek);
    return ['v1', wrapped, iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join(
      '|',
    );
  }

  async decrypt(envelope: string): Promise<string> {
    const [version, wrapped, iv, tag, ct] = envelope.split('|');
    if (version !== 'v1' || !wrapped || !iv || !tag || !ct) throw new Error('Unsupported envelope format');
    const dek = await this.kek.unwrap(wrapped);
    const d = createDecipheriv('aes-256-gcm', dek, Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  }

  /** Last 4 characters for display without decrypting (stored separately). */
  static mask(value: string): string {
    return value.length <= 4 ? '****' : `${'*'.repeat(value.length - 4)}${value.slice(-4)}`;
  }
}

export function keyEncryptionProviderFactory(cfg: AppConfig): KeyEncryptionProvider {
  const local = cfg.FIELD_ENCRYPTION_KEY ? new LocalKeyEncryptionProvider(Buffer.from(cfg.FIELD_ENCRYPTION_KEY, 'base64')) : undefined;
  // KMS wraps new keys; a local key, if still configured, only reads what was written before KMS was switched on.
  if (cfg.KMS_KEY_ID) return KmsKeyEncryptionProvider.create(cfg.AWS_REGION, cfg.KMS_KEY_ID, local);
  if (local) return local;
  if (cfg.isProduction) throw new Error('KMS_KEY_ID or FIELD_ENCRYPTION_KEY is required in production');
  // Deterministic dev key so restarts can still decrypt local data. Never used in production.
  return new LocalKeyEncryptionProvider(Buffer.alloc(32, 7));
}

export const keyEncryptionProviderToken = {
  provide: KEY_ENCRYPTION_PROVIDER,
  inject: [APP_CONFIG],
  useFactory: keyEncryptionProviderFactory,
};
