/**
 * Every domain event the platform publishes. Payloads are plain JSON so they
 * survive the outbox table, BullMQ (P1) and EventBridge (P2) unchanged.
 * Adding a field is backwards compatible; renaming/removing requires a new
 * event name (consumers are idempotent and may lag a deploy).
 */
export interface DomainEventCatalog {
  'user.registered': { userId: string; via: 'otp' | 'guest' | 'google' | 'apple' | 'staff' };
  'user.deleted': { userId: string };
  'wallet.credited': { userId: string; amountPaise: number; reason: 'gift_card' | 'referral' | 'refund' | 'adjustment' };

  'catalogue.published': { entityType: string; entityId: string; slug?: string };
  'catalogue.unpublished': { entityType: string; entityId: string; slug?: string };

  'inventory.low': { departureId: string; available: number };
  'inventory.soldout': { departureId: string };
  'inventory.released': { departureId: string; qty: number };
  /** Nightly prices, closed days or minimum stays changed (for a room type: its stay's "from" prices may have moved). */
  'inventory.rates_changed': { itemType: string; itemIds: string[] };

  'cart.abandoned': { cartId: string; userId: string };

  /** An unpaid subscription ran past its grace period; the business is suspended. */
  'tenant.subscription_lapsed': { tenantId: string; reason: string };
  /** A fee, invoice or deposit of a business was paid. A business waiting to go live is switched on if nothing else is missing. */
  'tenant.billing_settled': { tenantId: string };

  'booking.created': { bookingId: string; ref: string; userId: string };
  'booking.confirmed': { bookingId: string; ref: string; userId: string; totalPaise: number };
  'booking.fulfilled': { bookingId: string; ref: string; userId: string };
  'booking.modified': { bookingId: string; ref: string; deltaPaise: number; kind?: string; feePaise?: number; refundPaise?: number };
  'booking.cancelled': {
    bookingId: string;
    ref: string;
    userId: string;
    scope: 'whole' | 'item' | 'traveller';
    departureIds: string[];
    refundPaise: number;
    reason: string;
    /** Set when scope is 'traveller'. */
    travellerId?: string;
    /** Set when scope is 'item'. */
    itemId?: string;
    /** Which cancellation of this booking this is (1 for the first); makes the event idempotent downstream. */
    seq?: number;
    /** The booking's total value, and the part of it being cancelled, on the booking's own line values (partial cancellations). */
    bookingValuePaise?: number;
    cancelledValuePaise?: number;
    /** What had been paid for the cancelled part, and the cancellation fee kept out of it. */
    paidSlicePaise?: number;
    feePaise?: number;
  };
  'booking.completed': { bookingId: string; ref: string; userId: string };
  'booking.expired': { bookingId: string; ref: string };

  'payment.captured': {
    paymentOrderId: string;
    bookingId: string;
    userId: string;
    amountPaise: number;
    gateway: string;
    purpose: 'BOOKING_FULL' | 'TOKEN' | 'BALANCE' | 'MODIFICATION' | 'GROUP_SHARE';
    /** Card BIN (first 6-8 digits) when the method was a card, for bank-offer and fraud checks. */
    cardBin?: string;
    cardCountry?: string;
  };
  'payment.failed': { paymentOrderId: string; bookingId: string; userId: string; reason: string };
  /** `requestRef` makes the request idempotent: one refund per ref, however often it is re-emitted. */
  'refund.requested': { requestRef: string; bookingId: string; amountPaise: number; reason: string; requestedBy?: string };
  'refund.processed': { refundId: string; bookingId: string; amountPaise: number; requestRef?: string };
  'refund.failed': { refundId: string; bookingId: string; amountPaise: number; reason: string };

  'lead.created': { leadId: string; source: string };
  'lead.assigned': { leadId: string; assigneeId: string };
  'lead.sla_breached': { leadId: string; level: 1 | 2 };
  /** Every channel failed for a booking message (email and WhatsApp): staff must reach the customer another way. */
  'notification.undeliverable': { bookingId: string; event: string; channels: string[] };
  /** The pay link itself is never put on the event bus; only the quote id. */
  'quote.published': { quoteId: string; leadId?: string };
  'quote.accepted': { quoteId: string; leadId?: string; userId: string };

  'supplier.fulfilment_succeeded': { bookingId: string; reservations: Array<{ kind: string; supplier: string; ref: string }> };
  'supplier.fulfilment_failed': { bookingId: string; reason: string };
  'flight.status_changed': { bookingId: string; userId: string; flightKey: string; status: string; detail?: string };

  'partner.confirmation_requested': { requestId: string; bookingId: string };
  'partner.confirmation_escalated': { requestId: string; bookingId: string };
  'partner.confirmation_responded': { requestId: string; bookingId: string; response: 'CONFIRMED' | 'DECLINED' | 'DATES_BLOCKED'; reason?: string };

  'review.submitted': { reviewId: string; productType: string; productId: string; rating: number };
  'fraud.review_required': { bookingId: string; score: number };
  'fraud.review_resolved': { bookingId: string; decision: 'approve' | 'reject' };
  'ticket.opened': { ticketId: string; bookingId?: string };
}

export type DomainEventName = keyof DomainEventCatalog;

export interface DomainEvent<N extends DomainEventName = DomainEventName> {
  id: string;
  name: N;
  payload: DomainEventCatalog[N];
  occurredAt: string;
  correlationId?: string;
  /** Aggregate the event belongs to, used for ordering and diagnostics. */
  aggregateType: string;
  aggregateId: string;
}
