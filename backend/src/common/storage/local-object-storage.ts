import { createHmac, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { AppError } from '../errors/app-error';
import { Bucket, ObjectStorage, PresignedPost } from './object-storage';

/** A local POST upload policy, mirroring the conditions of an S3 POST policy. */
export interface UploadPolicy {
  b: Bucket;
  k: string;
  ct: string;
  max: number;
  exp: number;
}

/**
 * Development stand-in for S3: files live under LOCAL_STORAGE_DIR and "signed" URLs point back at this API
 * (see LocalStorageController). Used only when no AWS credentials are configured; never in staging or production.
 */
@Injectable()
export class LocalObjectStorage implements ObjectStorage {
  private readonly logger = new Logger(LocalObjectStorage.name);
  private readonly root: string;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    this.root = resolve(cfg.LOCAL_STORAGE_DIR);
    this.logger.warn(`No AWS credentials: storing files on disk in ${this.root} (development only)`);
  }

  private pathOf(bucket: Bucket, key: string): string {
    const full = resolve(join(this.root, bucket, key));
    if (!full.startsWith(join(this.root, bucket) + sep)) throw new AppError('VALIDATION_FAILED', 'Invalid storage key');
    return full;
  }

  private sign(bucket: Bucket, key: string, expires: number, name = ''): string {
    return createHmac('sha256', this.cfg.LINK_HMAC_SECRET).update(`${bucket}|${key}|${expires}|${name}`).digest('base64url');
  }

  private urlFor(bucket: Bucket, key: string, query = ''): string {
    const base = `${(this.cfg.API_PUBLIC_URL ?? `http://localhost:${this.cfg.PORT}`).replace(/\/$/, '')}/${this.cfg.API_PREFIX}/storage/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
    return query ? `${base}?${query}` : base;
  }

  /** Checks a URL produced by presignGet. The public bucket needs no signature. */
  verify(bucket: Bucket, key: string, q: { exp?: string; sig?: string; name?: string }): boolean {
    if (bucket === 'public') return true;
    const expires = Number(q.exp);
    if (!q.sig || !Number.isFinite(expires) || expires < Date.now()) return false;
    const expected = Buffer.from(this.sign(bucket, key, expires, q.name ?? ''));
    const actual = Buffer.from(q.sig);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  /**
   * Same contract as S3's POST policy: a form the browser posts with the file as its last field. The policy (bucket,
   * key, content type, size cap, expiry) travels in a signed field, so the upload route needs no session.
   */
  async presignPost(args: { bucket: Bucket; key: string; contentType: string; maxBytes: number; expiresSeconds?: number }): Promise<PresignedPost> {
    const policy: UploadPolicy = { b: args.bucket, k: args.key, ct: args.contentType, max: args.maxBytes, exp: Date.now() + (args.expiresSeconds ?? 300) * 1000 };
    const encoded = Buffer.from(JSON.stringify(policy)).toString('base64url');
    return {
      url: this.uploadUrl('upload'),
      fields: { key: args.key, 'Content-Type': args.contentType, policy: encoded, signature: this.signPolicy(encoded) },
      key: args.key,
    };
  }

  /** Same contract as an S3 presigned PUT: the URL alone authorises one upload of one content type. */
  async presignPut(args: { bucket: Bucket; key: string; contentType: string; expiresSeconds?: number }): Promise<string> {
    const expires = Date.now() + (args.expiresSeconds ?? 300) * 1000;
    const query = new URLSearchParams({ exp: String(expires), ct: args.contentType, sig: this.sign(args.bucket, args.key, expires, `put:${args.contentType}`) });
    return `${this.uploadUrl(`put/${args.bucket}`)}/${args.key.split('/').map(encodeURIComponent).join('/')}?${query}`;
  }

  /** Checks a POST policy; returns it when the signature is good and it has not expired. */
  readPolicy(encoded: string, signature: string): UploadPolicy | undefined {
    const expected = Buffer.from(this.signPolicy(encoded));
    const actual = Buffer.from(signature ?? '');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return undefined;
    try {
      const p = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as UploadPolicy;
      return p.exp >= Date.now() ? p : undefined;
    } catch {
      return undefined;
    }
  }

  /** Checks a URL produced by presignPut. */
  verifyPut(bucket: Bucket, key: string, q: { exp?: string; ct?: string; sig?: string }): boolean {
    const expires = Number(q.exp);
    if (!q.sig || !q.ct || !Number.isFinite(expires) || expires < Date.now()) return false;
    const expected = Buffer.from(this.sign(bucket, key, expires, `put:${q.ct}`));
    const actual = Buffer.from(q.sig);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  private signPolicy(encoded: string): string {
    return createHmac('sha256', this.cfg.LINK_HMAC_SECRET).update(`policy|${encoded}`).digest('base64url');
  }

  private uploadUrl(path: string): string {
    return `${(this.cfg.API_PUBLIC_URL ?? `http://localhost:${this.cfg.PORT}`).replace(/\/$/, '')}/${this.cfg.API_PREFIX}/storage/${path}`;
  }

  async presignGet(args: { bucket: Bucket; key: string; expiresSeconds?: number; downloadName?: string }): Promise<string> {
    const expires = Date.now() + (args.expiresSeconds ?? 300) * 1000;
    const name = args.downloadName ?? '';
    const query = new URLSearchParams({ exp: String(expires), sig: this.sign(args.bucket, args.key, expires, name) });
    if (name) query.set('name', name);
    return this.urlFor(args.bucket, args.key, query.toString());
  }

  async put(args: { bucket: Bucket; key: string; body: Buffer; contentType: string }): Promise<void> {
    const file = this.pathOf(args.bucket, args.key);
    await fs.mkdir(dirname(file), { recursive: true });
    await fs.writeFile(file, args.body);
    await fs.writeFile(`${file}.meta.json`, JSON.stringify({ contentType: args.contentType }));
  }

  get(args: { bucket: Bucket; key: string }): Promise<Buffer> {
    return fs.readFile(this.pathOf(args.bucket, args.key));
  }

  async contentType(bucket: Bucket, key: string): Promise<string> {
    try {
      return (JSON.parse(await fs.readFile(`${this.pathOf(bucket, key)}.meta.json`, 'utf8')) as { contentType?: string }).contentType ?? 'application/octet-stream';
    } catch {
      return 'application/octet-stream';
    }
  }

  async head(args: { bucket: Bucket; key: string }): Promise<{ size: number; contentType?: string } | undefined> {
    try {
      const st = await fs.stat(this.pathOf(args.bucket, args.key));
      return { size: st.size, contentType: await this.contentType(args.bucket, args.key) };
    } catch {
      return undefined;
    }
  }

  async delete(args: { bucket: Bucket; key: string }): Promise<void> {
    const file = this.pathOf(args.bucket, args.key);
    await fs.rm(file, { force: true });
    await fs.rm(`${file}.meta.json`, { force: true });
  }

  publicUrl(key: string): string {
    return this.urlFor('public', key);
  }
}
