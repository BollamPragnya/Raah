import { createHmac, timingSafeEqual } from 'node:crypto';

export interface LinkPayload {
  requestId: string;
  bookingId: string;
  /** epoch ms after which the link is dead even if it was never used. */
  expiresAt: number;
}

const body = (p: LinkPayload): string => `${p.requestId}|${p.bookingId}|${p.expiresAt}`;
const sign = (secret: string, p: LinkPayload): string => createHmac('sha256', secret).update(body(p)).digest('base64url');

/** `<requestId>.<expiresAt>.<signature>`: the id and expiry are readable, but not forgeable. */
export function issueLinkToken(secret: string, p: LinkPayload): string {
  return `${p.requestId}.${p.expiresAt}.${sign(secret, p)}`;
}

export function parseLinkToken(token: string): { requestId: string; expiresAt: number; signature: string } | undefined {
  const [requestId, expires, signature, ...rest] = token.split('.');
  const expiresAt = Number(expires);
  if (rest.length || !requestId || !signature || !Number.isFinite(expiresAt) || !/^[0-9a-f-]{36}$/.test(requestId)) return undefined;
  return { requestId, expiresAt, signature };
}

/** Verifies the signature against the booking the request really belongs to (never trust the token for that). */
export function verifyLinkToken(secret: string, token: string, bookingId: string, now = Date.now()): { ok: true; requestId: string } | { ok: false; reason: 'MALFORMED' | 'BAD_SIGNATURE' | 'EXPIRED' } {
  const parsed = parseLinkToken(token);
  if (!parsed) return { ok: false, reason: 'MALFORMED' };
  const expected = Buffer.from(sign(secret, { requestId: parsed.requestId, bookingId, expiresAt: parsed.expiresAt }));
  const actual = Buffer.from(parsed.signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: 'BAD_SIGNATURE' };
  if (parsed.expiresAt <= now) return { ok: false, reason: 'EXPIRED' };
  return { ok: true, requestId: parsed.requestId };
}
