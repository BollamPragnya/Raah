/** A request merges only into an open request of the same customer made within this window. */
export const DEDUPE_WINDOW_DAYS = 7;
/** Two booking requests for the same product and selection this close together are one double submit. */
export const BOOKING_REPEAT_MINUTES = 30;

export const OPEN_STATUSES = ['NEW', 'CONTACTED', 'QUOTED'] as const;

export interface ExistingRequest {
  id: string;
  status: string;
  source: string;
  createdAt: Date;
  dedupeOfId: string | null;
  productType: string | null;
  productId: string | null;
  destinationInterest: string | null;
  selectionKey?: string | null;
}

export interface IncomingRequest {
  source: string;
  productType?: string | null;
  productId?: string | null;
  destinationInterest?: string | null;
  selectionKey?: string | null;
}

const norm = (s?: string | null): string => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Channels that say "talk to me", not which trip: they join the customer's latest open request. */
const CONVERSATIONAL = new Set(['WHATSAPP', 'MISSED_CALL']);

/**
 * Which open request (if any) a new ask from the SAME customer belongs to. The rule is "same customer AND same trip":
 *  - closed requests (won, lost, cancelled, merged) never absorb a new ask;
 *  - a product ask joins an open request for that product (a booking request for it included); a booking ask only
 *    when it is a repeat of the same selection within 30 minutes (a different room or dates is a different trip);
 *  - a destination ask joins an open request for that destination;
 *  - a general "call me" (no product, no destination), a WhatsApp message or a missed call joins the latest open request.
 * Anything else is a new trip request.
 */
export function findOpenMatch(incoming: IncomingRequest, existing: ExistingRequest[], now: Date): ExistingRequest | undefined {
  const cutoff = now.getTime() - DEDUPE_WINDOW_DAYS * 86_400_000;
  const open = existing
    .filter((r) => r.dedupeOfId === null && (OPEN_STATUSES as readonly string[]).includes(r.status) && r.createdAt.getTime() >= cutoff)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  if (open.length === 0) return undefined;

  if (incoming.source === 'BOOKING_ENQUIRY') {
    const recent = now.getTime() - BOOKING_REPEAT_MINUTES * 60_000;
    return open.find((r) => r.source === 'BOOKING_ENQUIRY' && r.createdAt.getTime() >= recent && r.productType === (incoming.productType ?? null) && r.productId === (incoming.productId ?? null) && (r.selectionKey ?? null) === (incoming.selectionKey ?? null));
  }
  // A general ask about a trip the customer already has a booking request for joins that request too (one customer,
  // one trip, one consultant), though an ordinary request for it is preferred.
  const find = (same: (r: ExistingRequest) => boolean) => open.find((r) => r.source !== 'BOOKING_ENQUIRY' && same(r)) ?? open.find((r) => r.source === 'BOOKING_ENQUIRY' && same(r));
  if (incoming.productType && incoming.productId) {
    const sameProduct = find((r) => r.productType === incoming.productType && r.productId === incoming.productId);
    if (sameProduct) return sameProduct;
  }
  const dest = norm(incoming.destinationInterest);
  if (dest && !incoming.productId) return find((r) => !r.productId && norm(r.destinationInterest) === dest);
  if (dest) return undefined; // a product ask with no open request for that product is a new trip
  if (CONVERSATIONAL.has(incoming.source) || !incoming.productId) return open[0];
  return undefined;
}

/** A stable key for "the same booking selection" (room + dates, cabin + sailing, flight + date). */
export function selectionKey(selection: unknown): string | null {
  if (!selection || typeof selection !== 'object') return null;
  const s = selection as Record<string, unknown>;
  const parts = ['roomId', 'roomName', 'checkIn', 'checkOut', 'cabin', 'sailingId', 'date', 'flight', 'departureId'].map((k) => (s[k] === undefined || s[k] === null ? '' : String(s[k])));
  return parts.some(Boolean) ? parts.join('|').toLowerCase() : null;
}
