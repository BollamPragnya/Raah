import { createHmac, timingSafeEqual } from 'node:crypto';

export interface QuoteSigningPayload {
  quoteId: string;
  userId: string | null;
  totalPaise: number;
  currency: string;
  expiresAt: number; // epoch ms
  itemsHash: string;
}

const canonical = (p: QuoteSigningPayload): string =>
  [p.quoteId, p.userId ?? '-', p.totalPaise, p.currency, p.expiresAt, p.itemsHash].join('|');

export function signQuote(secret: string, payload: QuoteSigningPayload): string {
  return createHmac('sha256', secret).update(canonical(payload)).digest('base64url');
}

export function verifyQuoteSignature(secret: string, payload: QuoteSigningPayload, signature: string): boolean {
  const expected = Buffer.from(signQuote(secret, payload));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Opaque handle given to clients: `<quoteId>.<signature>`. */
export const toToken = (quoteId: string, signature: string): string => `${quoteId}.${signature}`;

export function parseToken(token: string): { quoteId: string; signature: string } | undefined {
  const dot = token.indexOf('.');
  if (dot < 0) return undefined;
  const quoteId = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  return /^[0-9a-f-]{36}$/.test(quoteId) && signature ? { quoteId, signature } : undefined;
}
