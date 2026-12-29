import type { BookingWithRelations } from '../infrastructure/booking.repository';

export interface BookingItemView {
  id: string;
  productType: string;
  productId: string;
  title: string;
  qty: number;
  totalPaise: number;
  status: string;
  departureId: string | null;
  meta: Record<string, unknown>;
}

export interface BookingView {
  id: string;
  ref: string;
  status: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  /** Booked by a consultant (paid through their Razorpay link), not at website checkout. */
  viaConsultant: boolean;
  currency: string;
  holdExpiresAt: string | null;
  tripStartDate: string | null;
  tripEndDate: string | null;
  fraudDecision: string | null;
  contact: { phone: string | null; email: string | null };
  items: BookingItemView[];
  travellers: Array<{ id: string; firstName: string; lastName: string; status: string }>;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  /** Airline / hotel confirmations (PNR) once the supplier has issued them. */
  reservations?: ReservationView[];
}

export interface ReservationView {
  kind: string;
  supplier: string;
  /** PNR for flights, confirmation number for hotels. */
  pnr: string;
  status: string;
  tickets: string[];
}

// Internal bookkeeping that clients have no business seeing.
const INTERNAL_META = new Set(['holdIds', 'resolvedCostPaise']);

/** Customer-facing projection: no passports, no internal hold ids or cost basis. */
export function toBookingView(b: BookingWithRelations): BookingView {
  return {
    id: b.id,
    ref: b.ref,
    status: b.status,
    totalPaise: b.totalPaise,
    paidPaise: b.paidPaise,
    refundedPaise: b.refundedPaise,
    viaConsultant: !!b.createdBy,
    currency: b.currency,
    holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
    tripStartDate: b.tripStartDate?.toISOString().slice(0, 10) ?? null,
    tripEndDate: b.tripEndDate?.toISOString().slice(0, 10) ?? null,
    fraudDecision: null, // never exposed to the customer
    contact: { phone: b.contactPhone, email: b.contactEmail },
    items: b.items.map((i) => ({
      id: i.id,
      productType: i.productType,
      productId: i.productId,
      title: i.title,
      qty: i.qty,
      totalPaise: i.totalPaise,
      status: i.status,
      departureId: i.departureId,
      meta: Object.fromEntries(Object.entries((i.meta as Record<string, unknown> | null) ?? {}).filter(([k]) => !INTERNAL_META.has(k))),
    })),
    travellers: b.travellers.map((t) => ({ id: t.id, firstName: t.firstName, lastName: t.lastName, status: t.status })),
    createdAt: b.createdAt.toISOString(),
    confirmedAt: b.confirmedAt?.toISOString() ?? null,
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
  };
}

/** Staff projection adds the fraud decision. */
export function toStaffBookingView(b: BookingWithRelations): BookingView {
  return { ...toBookingView(b), fraudDecision: b.fraudDecision };
}
