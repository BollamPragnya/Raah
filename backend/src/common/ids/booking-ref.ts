import { randomInt } from 'node:crypto';

// Crockford base32 without I, L, O, U: unambiguous when read over the phone.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Human booking reference such as AF-26-7K3Q9P (2-digit year + 6 random chars). */
export function generateBookingRef(now: Date = new Date()): string {
  const yy = String(now.getUTCFullYear()).slice(-2);
  let tail = '';
  for (let i = 0; i < 6; i++) tail += ALPHABET[randomInt(ALPHABET.length)];
  return `AF-${yy}-${tail}`;
}

export function isBookingRef(value: string): boolean {
  return /^AF-\d{2}-[0-9A-HJKMNP-TV-Z]{6}$/.test(value);
}
