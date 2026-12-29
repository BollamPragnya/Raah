/**
 * Stable, client-facing error codes. Web and mobile map these to friendly
 * messages; never rename a code once released.
 */
export const ErrorCodes = {
  // generic
  VALIDATION_FAILED: { status: 400, title: 'Validation failed' },
  UNAUTHENTICATED: { status: 401, title: 'Authentication required' },
  FORBIDDEN: { status: 403, title: 'Not allowed' },
  NOT_FOUND: { status: 404, title: 'Not found' },
  CONFLICT: { status: 409, title: 'Conflict' },
  RATE_LIMITED: { status: 429, title: 'Too many requests' },
  INTERNAL: { status: 500, title: 'Internal error' },
  SERVICE_UNAVAILABLE: { status: 503, title: 'Service unavailable' },

  // idempotency
  IDEMPOTENCY_KEY_REQUIRED: { status: 400, title: 'Idempotency-Key header is required' },
  IDEMPOTENCY_KEY_REUSED: { status: 422, title: 'Idempotency-Key reused with a different request' },
  IDEMPOTENCY_IN_PROGRESS: { status: 409, title: 'A request with this Idempotency-Key is still in progress' },

  // identity
  AUTH_OTP_INVALID: { status: 401, title: 'Invalid or expired OTP' },
  AUTH_OTP_LOCKED: { status: 423, title: 'Too many OTP attempts, try later' },
  AUTH_REFRESH_INVALID: { status: 401, title: 'Refresh token invalid' },
  AUTH_REFRESH_REUSED: { status: 401, title: 'Refresh token reuse detected; session revoked' },
  AUTH_OAUTH_INVALID: { status: 401, title: 'OAuth token could not be verified' },
  AUTH_2FA_REQUIRED: { status: 401, title: 'Two-factor code required' },
  AUTH_2FA_INVALID: { status: 401, title: 'Two-factor code invalid' },
  AUTH_IP_NOT_ALLOWED: { status: 403, title: 'IP address not allowed' },
  AUTH_CREDENTIALS_INVALID: { status: 401, title: 'Invalid credentials' },
  AUTH_ACCOUNT_SUSPENDED: { status: 403, title: 'Your account has been suspended. Please contact your administrator.' },
  AUTH_ACCOUNT_DELETED: { status: 403, title: 'This account has been deactivated.' },

  // catalogue / cms
  CAT_SLUG_TAKEN: { status: 409, title: 'Slug already in use' },
  CAT_BLOCK_INVALID: { status: 400, title: 'Page block failed schema validation' },
  CAT_MEDIA_REJECTED: { status: 400, title: 'Media upload rejected' },
  CAT_RATE_CONFLICT: { status: 409, title: 'Someone else changed these dates; reload and try again' },
  MEDIA_REJECTED: { status: 422, title: 'The file was rejected' },
  MEDIA_SCAN_UNAVAILABLE: { status: 503, title: 'The virus scanner is unavailable; try again shortly' },

  // inventory
  INV_SOLD_OUT: { status: 409, title: 'Not enough availability' },
  INV_HOLD_EXPIRED: { status: 409, title: 'Hold has expired' },
  INV_HOLD_NOT_FOUND: { status: 404, title: 'Hold not found' },

  // pricing
  PRC_QUOTE_INVALID: { status: 400, title: 'Price quote signature is invalid' },
  PRC_QUOTE_STALE: { status: 409, title: 'The price has changed; review the new quote' },
  PRC_QUOTE_EXPIRED: { status: 410, title: 'Price quote has expired' },
  PRC_COUPON_INVALID: { status: 400, title: 'Coupon cannot be applied' },

  // booking
  BKG_SOLD_OUT: { status: 409, title: 'Sold out' },
  BKG_INVALID_TRANSITION: { status: 409, title: 'Booking cannot move to that state' },
  BKG_NOT_FOUND: { status: 404, title: 'Booking not found' },
  BKG_CART_EMPTY: { status: 400, title: 'Cart is empty' },
  BKG_QUOTE_MISMATCH: { status: 409, title: 'Cart no longer matches the quote' },
  BKG_NOT_CANCELLABLE: { status: 409, title: 'Booking cannot be cancelled' },
  BKG_FRAUD_REVIEW: { status: 202, title: 'Booking is under review' },

  // payments
  PAY_ORDER_FAILED: { status: 502, title: 'Could not create payment order' },
  PAY_SIGNATURE_INVALID: { status: 400, title: 'Payment signature invalid' },
  PAY_AMOUNT_MISMATCH: { status: 409, title: 'Payment amount mismatch' },
  PAY_NOT_FOUND: { status: 404, title: 'Payment not found' },
  PAY_REFUND_FAILED: { status: 502, title: 'Refund failed' },

  // suppliers
  SUP_UNAVAILABLE: { status: 503, title: 'Supplier temporarily unavailable' },
  SUP_PRICE_CHANGED: { status: 409, title: 'Supplier price changed' },

  // crm / partner / visa / misc
  CRM_LEAD_NOT_FOUND: { status: 404, title: 'Lead not found' },
  LINK_INVALID: { status: 410, title: 'Link is invalid, used or expired' },
  WAL_INSUFFICIENT_FUNDS: { status: 409, title: 'Insufficient wallet balance' },
  WAL_GIFT_CARD_INVALID: { status: 400, title: 'Gift card is invalid or already redeemed' },
  REV_NOT_ELIGIBLE: { status: 403, title: 'Only completed bookings can be reviewed' },
} as const;

export type ErrorCode = keyof typeof ErrorCodes;
