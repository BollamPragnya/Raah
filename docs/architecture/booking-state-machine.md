# Booking state machine

Source of truth: `backend/src/modules/booking/domain/booking-state-machine.ts`. Every status change goes through
`BookingRepository.transition`, which rejects anything not listed here and writes a `booking_events` row named after the trigger.

```
Draft -> Held -> Payment pending -> Confirmed -> Fulfilled -> Completed
                                        |            |
 Draft/Held/Payment pending -> Expired  +-> Cancelled <-+ -> Refunded
```

| From | To | Trigger(s) | Stated in the guide? |
|---|---|---|---|
| DRAFT | HELD | QUOTE_LOCKED | yes |
| HELD | PAYMENT_PENDING | PAY_CLICKED | yes |
| PAYMENT_PENDING | CONFIRMED | PAYMENT_CAPTURED | yes |
| PAYMENT_PENDING | EXPIRED | PAYMENT_FAILED, HOLD_LAPSED, ABANDONED | yes |
| CONFIRMED | FULFILLED | VOUCHERS_ISSUED | yes |
| FULFILLED | COMPLETED | TRIP_ENDED | yes |
| CONFIRMED, FULFILLED | CANCELLED | CUSTOMER_CANCELLED | yes |
| CANCELLED | REFUNDED | REFUND_PROCESSED | yes |
| **HELD** | **EXPIRED** | HOLD_LAPSED, ABANDONED | **inferred** |
| **DRAFT** | **EXPIRED** | HOLD_LAPSED, ABANDONED | **inferred** |
| **CONFIRMED** | **CANCELLED** | SUPPLIER_FAILED | **inferred** |

## The inferred edges

**Held or Draft to Expired.** The guide only draws Expired from "payment fails or the 15-minute hold lapses". A customer who
never clicks pay is still in Held when their hold lapses, and one who walks away is Held or Draft, so unpaid bookings
expire from wherever they are before payment.
- Hold lapse: `BookingLifecycleService.expireOne(id, 'HOLD_LAPSED')` (a scheduled job and the `inventory` hold-expiry event). Idempotent: a second call returns false and writes nothing.
- Abandon: `POST /bookings/:ref/cancel` on an unpaid booking, trigger `ABANDONED`. Only the whole booking can be abandoned.
- Seats and supplier holds are released in the same transaction; a `booking.expired` event follows, and any money already captured is refunded by the booking events handler.
- Expired is terminal: a second cancel is refused with 409.

**Confirmed to Cancelled on supplier failure.** "If a supplier fails to confirm after payment, a compensating saga moves the
booking to Cancelled and triggers an automatic refund." The saga runs while the booking is still Confirmed (before vouchers
are issued), so the edge starts at CONFIRMED.
- `ConfirmBookingUseCase.compensate`: returns every seat, cancels the items, transitions with `SUPPLIER_FAILED`, and requests a refund of everything paid (`requestRef = <bookingId>:compensation`, so it refunds once).
- It does nothing for a booking that is no longer Confirmed (for example already Fulfilled), so a late failure signal cannot cancel a delivered trip.
- Once the refund is processed the booking moves Cancelled to Refunded.

## Partial changes do not move the state

Cancelling one traveller, or modifying a booking, keeps it Confirmed/Fulfilled. They add `partial_cancel`, `modification_requested`,
`modified` and `modification_discarded` events to the timeline instead. If the last traveller or item is cancelled, the booking
goes to Cancelled with `CUSTOMER_CANCELLED`.

## Tests

- Unit: `booking-state-machine.spec.ts` (every pair of states is checked against the table above).
- Full stack (real PostgreSQL): `backend/src/e2e/booking-trips.int-spec.ts`, section "inferred state edges".
