import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const sha256 = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');

export const hmacSha256 = (secret: string, value: string | Buffer, encoding: 'hex' | 'base64' = 'hex'): string =>
  createHmac('sha256', secret).update(value).digest(encoding);

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export function randomDigits(length: number): string {
  // Rejection-free: draw a uint32 per digit; modulo bias is negligible for decimal digits.
  const buf = randomBytes(length * 4);
  let out = '';
  for (let i = 0; i < length; i++) out += String(buf.readUInt32BE(i * 4) % 10);
  return out;
}

/** Salted OTP hash: the salt is per request so equal OTPs hash differently. */
export function hashWithSalt(secret: string, salt: string): string {
  return hmacSha256(salt, secret);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, keyB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length);
  return timingSafeEqual(expected, actual);
}
