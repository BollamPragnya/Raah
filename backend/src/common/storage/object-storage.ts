/**
 * Object storage behind an interface; business code never sees the AWS SDK.
 * "public" holds catalogue media (served via CDN); "private" holds KYC / visa
 * documents, KMS-encrypted, only ever reachable through short-lived signed URLs.
 */
export type Bucket = 'public' | 'private';

export interface PresignedPost {
  url: string;
  fields: Record<string, string>;
  key: string;
}

export interface ObjectStorage {
  presignPost(args: {
    bucket: Bucket;
    key: string;
    contentType: string;
    maxBytes: number;
    expiresSeconds?: number;
  }): Promise<PresignedPost>;
  presignPut(args: { bucket: Bucket; key: string; contentType: string; expiresSeconds?: number }): Promise<string>;
  presignGet(args: { bucket: Bucket; key: string; expiresSeconds?: number; downloadName?: string }): Promise<string>;
  put(args: { bucket: Bucket; key: string; body: Buffer; contentType: string }): Promise<void>;
  get(args: { bucket: Bucket; key: string }): Promise<Buffer>;
  head(args: { bucket: Bucket; key: string }): Promise<{ size: number; contentType?: string } | undefined>;
  delete(args: { bucket: Bucket; key: string }): Promise<void>;
  publicUrl(key: string): string;
}

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');
