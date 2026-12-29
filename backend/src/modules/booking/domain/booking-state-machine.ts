/**
 * Booking state machine (Service Implementation Guide, section 3).
 *
 *   Draft -> Held -> Payment pending -> Confirmed -> Fulfilled -> Completed
 *
 * A booking confirms ONLY after payment is captured. Exits: Expired (payment
 * fails or the 15-minute hold lapses), Cancelled -> Refunded.
 * Any transition not listed here is rejected.
 *
 * Two edges are implied by the prose rather than drawn:
 *  - Held -> Expired / Draft -> Expired: an unpaid booking whose hold lapses,
 *    or is abandoned, expires from wherever it is before payment.
 *  - Confirmed -> Cancelled: "if a supplier fails to confirm after payment, a
 *    compensating saga moves the booking to Cancelled and triggers an automatic
 *    refund" - the saga runs while the booking is still Confirmed.
 */
export const BOOKING_STATES = [
  'DRAFT',
  'HELD',
  'PAYMENT_PENDING',
  'CONFIRMED',
  'FULFILLED',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED',
  'REFUNDED',
] as const;

export type BookingState = (typeof BOOKING_STATES)[number];

export type TransitionTrigger =
  | 'QUOTE_LOCKED'
  | 'PAY_CLICKED'
  | 'PAYMENT_CAPTURED'
  | 'HOLD_LAPSED'
  | 'PAYMENT_FAILED'
  | 'ABANDONED'
  | 'VOUCHERS_ISSUED'
  | 'TRIP_ENDED'
  | 'CUSTOMER_CANCELLED'
  | 'SUPPLIER_FAILED'
  | 'REFUND_PROCESSED';

const TRANSITIONS: Record<BookingState, Partial<Record<BookingState, readonly TransitionTrigger[]>>> = {
  DRAFT: { HELD: ['QUOTE_LOCKED'], EXPIRED: ['ABANDONED', 'HOLD_LAPSED'] },
  HELD: { PAYMENT_PENDING: ['PAY_CLICKED'], EXPIRED: ['HOLD_LAPSED', 'ABANDONED'] },
  PAYMENT_PENDING: { CONFIRMED: ['PAYMENT_CAPTURED'], EXPIRED: ['PAYMENT_FAILED', 'HOLD_LAPSED', 'ABANDONED'] },
  CONFIRMED: { FULFILLED: ['VOUCHERS_ISSUED'], CANCELLED: ['SUPPLIER_FAILED', 'CUSTOMER_CANCELLED'] },
  FULFILLED: { COMPLETED: ['TRIP_ENDED'], CANCELLED: ['CUSTOMER_CANCELLED'] },
  CANCELLED: { REFUNDED: ['REFUND_PROCESSED'] },
  COMPLETED: {},
  EXPIRED: {},
  REFUNDED: {},
};

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: BookingState,
    readonly to: BookingState,
    readonly trigger?: TransitionTrigger,
  ) {
    super(`Booking cannot move from ${from} to ${to}${trigger ? ` (${trigger})` : ''}`);
  }
}

export function canTransition(from: BookingState, to: BookingState, trigger?: TransitionTrigger): boolean {
  const triggers = TRANSITIONS[from][to];
  if (!triggers) return false;
  return trigger === undefined || triggers.includes(trigger);
}

export function assertTransition(from: BookingState, to: BookingState, trigger?: TransitionTrigger): void {
  if (!canTransition(from, to, trigger)) throw new InvalidTransitionError(from, to, trigger);
}

export const TERMINAL_STATES: readonly BookingState[] = ['COMPLETED', 'EXPIRED', 'REFUNDED'];
export const isTerminal = (s: BookingState): boolean => TERMINAL_STATES.includes(s);

/** States in which seats/stock are still reserved or sold for the customer. */
export const HOLDS_STOCK: readonly BookingState[] = ['DRAFT', 'HELD', 'PAYMENT_PENDING', 'CONFIRMED', 'FULFILLED'];

/** Unpaid states a customer may walk away from. */
export const UNPAID_STATES: readonly BookingState[] = ['DRAFT', 'HELD', 'PAYMENT_PENDING'];

/** States in which the customer can cancel a paid booking. */
export const CANCELLABLE_PAID: readonly BookingState[] = ['CONFIRMED', 'FULFILLED'];

export function allowedNext(from: BookingState): BookingState[] {
  return Object.keys(TRANSITIONS[from]) as BookingState[];
}
