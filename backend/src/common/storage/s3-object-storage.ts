import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { Bucket, ObjectStorage, PresignedPost } from './object-storage';

@Injectable()
export class S3ObjectStorage implements ObjectStorage {
  private readonly s3: S3Client;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    this.s3 = new S3Client({
      region: cfg.AWS_REGION,
      endpoint: cfg.S3_ENDPOINT,
      forcePathStyle: !!cfg.S3_ENDPOINT, // MinIO / localstack in development
      // Since SDK 3.729 a presigned PUT carries a CRC32 of the (empty) body it was signed with, so S3 refuses every real
      // upload through it with BadDigest. Only add checksums where an operation requires one.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  private bucketName(bucket: Bucket): string {
    return bucket === 'public' ? this.cfg.S3_BUCKET : this.cfg.S3_PRIVATE_BUCKET;
  }

  /** Encryption for the private bucket (KMS in every real environment; see S3_PRIVATE_SSE). */
  private sse(bucket: Bucket): 'aws:kms' | 'AES256' | undefined {
    if (bucket !== 'private' || this.cfg.S3_PRIVATE_SSE === 'none') return undefined;
    return this.cfg.S3_PRIVATE_SSE;
  }

  /** Browser uploads straight to S3 with a size-capped, type-locked POST policy. */
  async presignPost(args: {
    bucket: Bucket;
    key: string;
    contentType: string;
    maxBytes: number;
    expiresSeconds?: number;
  }): Promise<PresignedPost> {
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: this.bucketName(args.bucket),
      Key: args.key,
      Conditions: [
        ['content-length-range', 1, args.maxBytes],
        ['eq', '$Content-Type', args.contentType],
        ...(this.sse(args.bucket) ? ([['eq', '$x-amz-server-side-encryption', this.sse(args.bucket)]] as never[]) : []),
      ],
      Fields: {
        'Content-Type': args.contentType,
        ...(this.sse(args.bucket) ? { 'x-amz-server-side-encryption': this.sse(args.bucket)! } : {}),
      },
      Expires: args.expiresSeconds ?? 300,
    });
    return { url, fields, key: args.key };
  }

  presignPut(args: { bucket: Bucket; key: string; contentType: string; expiresSeconds?: number }): Promise<string> {
    return getSignedUrl(
      this.s3,
      new PutObjectCommand({
        Bucket: this.bucketName(args.bucket),
        Key: args.key,
        ContentType: args.contentType,
        ...(this.sse(args.bucket) ? { ServerSideEncryption: this.sse(args.bucket) } : {}),
      }),
      // Sign the content type too, so the URL cannot be used to store a different kind of file.
      { expiresIn: args.expiresSeconds ?? 300, signableHeaders: new Set(['content-type']) },
    );
  }

  presignGet(args: { bucket: Bucket; key: string; expiresSeconds?: number; downloadName?: string }): Promise<string> {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucketName(args.bucket),
        Key: args.key,
        ResponseContentDisposition: args.downloadName ? `attachment; filename="${args.downloadName}"` : undefined,
      }),
      { expiresIn: args.expiresSeconds ?? 300 },
    );
  }

  async put(args: { bucket: Bucket; key: string; body: Buffer; contentType: string }): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucketName(args.bucket),
        Key: args.key,
        Body: args.body,
        ContentType: args.contentType,
        ...(this.sse(args.bucket) ? { ServerSideEncryption: this.sse(args.bucket) } : {}),
      }),
    );
  }

  async get(args: { bucket: Bucket; key: string }): Promise<Buffer> {
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucketName(args.bucket), Key: args.key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async head(args: { bucket: Bucket; key: string }): Promise<{ size: number; contentType?: string } | undefined> {
    try {
      const res = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucketName(args.bucket), Key: args.key }));
      return { size: res.ContentLength ?? 0, contentType: res.ContentType };
    } catch (err) {
      if ((err as { name?: string }).name === 'NotFound') return undefined;
      throw err;
    }
  }

  async delete(args: { bucket: Bucket; key: string }): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucketName(args.bucket), Key: args.key }));
  }

  publicUrl(key: string): string {
    if (this.cfg.CDN_BASE_URL) return `${this.cfg.CDN_BASE_URL.replace(/\/$/, '')}/${key}`;
    // MinIO / localstack: path-style address on the configured endpoint.
    if (this.cfg.S3_ENDPOINT) return `${this.cfg.S3_ENDPOINT.replace(/\/$/, '')}/${this.cfg.S3_BUCKET}/${key}`;
    return `https://${this.cfg.S3_BUCKET}.s3.${this.cfg.AWS_REGION}.amazonaws.com/${key}`;
  }
}
