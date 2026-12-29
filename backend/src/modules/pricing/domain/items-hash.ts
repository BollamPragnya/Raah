import { createHash } from 'node:crypto';

export interface HashableItem {
  productType: string;
  productId: string;
  departureId?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  adults: number;
  children?: number | null;
  rooms?: number | null;
  offerRef?: string | null;
  /** Selected options; only the cabin choice is part of what is being bought. */
  options?: Record<string, unknown> | null;
}

/**
 * Stable fingerprint of what is being bought. The quote stores it; checkout
 * recomputes it from the cart, so a cart edited after quoting cannot ride on
 * the old (cheaper) quote.
 */
export function hashItems(items: HashableItem[]): string {
  const normalised = items
    .map((i) => ({
      t: i.productType,
      p: i.productId,
      d: i.departureId ?? null,
      ci: i.checkIn ?? null,
      co: i.checkOut ?? null,
      a: i.adults,
      c: i.children ?? 0,
      r: i.rooms ?? 1,
      o: i.offerRef ?? null,
      // Added only when present, so the fingerprint of every other kind of item is unchanged.
      ...(typeof i.options?.cabinId === 'string' ? { cb: i.options.cabinId } : {}),
    }))
    .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
  return createHash('sha256').update(JSON.stringify(normalised)).digest('hex');
}
