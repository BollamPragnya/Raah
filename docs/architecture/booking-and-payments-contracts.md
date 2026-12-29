# Booking, trips, payments and finance: contracts

The endpoints that one screen or service consumes from another, as built. Money is integer paise (minor units of the
currency named in the field, where another currency is involved). Everything here is additive: no existing route or
field was renamed or removed. Errors are RFC 9457 problem details with a `code`.

## Dev 1: booking and trips

| ID | Method and path | Request | Response | Notes |
|---|---|---|---|---|
| K1 | `POST /waitlist/:id/accept` (also `/me/waitlist/:id/accept`) | none | `entryId, holdId, departureId, qty, expiresAt, checkoutUrl` | The held seats become a 15-minute checkout hold. **409** `INV_HOLD_EXPIRED` when the offer expired, was already accepted, or lost the race. Of two simultaneous accepts exactly one wins. |
| K2 | `GET /waitlist/mine` (also `/me/waitlist`) | none | `{ items: [{ id, departureId, itemType, itemId, holdId, title, date, qty, state, position, offerExpiresAt, secondsLeft, checkoutUrl }] }` | `state` is `WAITING`, `OFFERED` or `ACCEPTED` (in checkout). Lapsed offers are not listed. |
| K3 | `GET /bookings/:ref/modify/options` | none | `canChangeDate, dateChangeBlockedReason, canAddTravellers, blockedReason, tripStartDate, daysToDeparture, currentDepartureId, travellers {adults, children}, feePaise, feeBps, alternatives [{ departureId, date, endDate, available }]` | `feePaise` is the date-change fee if the date were moved today. |
| K4 | `POST /bookings/:ref/modify` | `departureId?`, `travellers? {adults, children}`, `newTravellers?`, `quoteHash` (from `POST /bookings/:ref/modify/quote`) | `modificationId, action (PAY / REFUND / NONE), diffPaise, feePaise, deltaPaise, refundPaise, payUrl?, booking?` | A price that moved since the quote is refused with **409** `PRC_QUOTE_STALE` and the fresh quote in `quote`; nothing is created. `payUrl` is the booking page, which shows the pending change with its payment panel. The older `{ quoteId }` request still works. |
| K4a | `POST /bookings/:ref/modify/quote` | `departureId?`, `travellers?` | `quoteHash, kind, currentTotalPaise, newTotalPaise, diffPaise, feePaise, netPaise, action, payPaise, refundPaise, addedTravellers, expiresAt, refundCappedAtPaid` | Prices a change without committing to it. |
| K5 | `POST /bookings/:ref/travellers/:id/cancel` | `{ dryRun?, reason?, expectedRefundPaise? }` | `dryRun, travellerId, status (PREVIEW / CANCELLED), refundPaise, feePaise, lines, bookingStatus` | The preview and the real cancel use the same plan. If the real refund no longer equals `expectedRefundPaise` the cancel is refused with **409** `PRC_QUOTE_STALE` and the new figure. |
| K9 | `POST /internal/refunds` (Dev 2) | `{ bookingRef, amountPaise, reason }` + `Idempotency-Key` | `refundId, status, refunds [{ refundId, amountPaise, walletPaise, status }]` | Built. The booking module still asks for refunds through the `refund.requested` event; this is the same machinery by reference. |

Events Dev 1 emits for notifications (`common/events/event-catalog.ts`): `waitlist.offered`, `waitlist.extended`,
`waitlist.accepted`, `waitlist.expired`, `booking.modified` (now with `kind`, `feePaise`, `refundPaise`),
`booking.cancelled` (with `travellerId` when one traveller left), `partner.confirmation_responded` (with `reason`).

Other additions: `GET /admin/waitlist`, `POST /admin/waitlist/:id/offer`, `POST /admin/waitlist/:id/extend`;
partner requests carry `slaDueAt`, `slaState` (`ON_TRACK`, `DUE_SOON` in the last 30 minutes, `OVERDUE`, `ANSWERED`) and
`slaSecondsLeft`; declining a request needs a reason (`note`, at least 3 characters).

## Dev 2: payments and finance

| ID | Method and path | Request | Response | Notes |
|---|---|---|---|---|
| K6 | `POST /checkout/:orderId/wallet` | `{ amountPaise? }` (0 or missing = as much as possible) | `appliedPaise, remainingPaise, captured, order` | The wallet debit and the order update are one transaction; applying again returns the same result. When the wallet covers everything the order is captured in that transaction and no gateway is involved. `DELETE /checkout/:orderId/wallet` gives it back. Unpaid wallet money returns when the order or its booking expires. Refunds go to the card first and the rest to the wallet. |
| K7 | `POST /payments/cashfree/session` | `{ orderId }` | `orderId, paymentSessionId, environment, amountPaise, currency` | Owner only, while the order is open. After the window closes the page calls `POST /payments/verify { orderId }` (no payment id needed for Cashfree) and the server decides. A window closed by the customer is neither paid nor failed. |
| K8 | `POST /admin/payments/reconcile` | `{ gateway, day }` or `{ gateway, csv }` | `id, matched (count), unmatched [{ kind, note, gatewayPaymentId, currency, expectedPaise, reportedPaise, row }], notInReport, parseErrors, summary { lines, matched, unmatched, byCurrency, fxVariances, status }` | `GET /admin/payments/reconcile` lists runs, `GET .../:id` is one, `GET .../:id/export` is the CSV of what needs attention. `matched` stayed a count (it already was); the matched lines are `matchedLines`. Re-uploading the same file updates the same run. |
| K10 | `GET` / `PUT /admin/currency/settings` | `{ fxMarginBps, staleHours, enabledCurrencies }` (any subset) | the settings plus `rates [{ currency, perInr, fetchedAt, ageHours, stale }]`, `chargeable` | Finance and admin only; audited. Applies to payments opened afterwards. |
| K11 | `GET` / `POST /admin/tax/rates` | `{ productType, sac, ratePct, tcs { lowPct, highPct, thresholdPaise }, gstin, effectiveFrom, description }` | `{ rows }` (one per kind written); GET also returns `current` and `placeholders` | Finance and admin only; audited. Effective-dated, never in the past; a new row closes the one it replaces. GST and TCS rows also write the pricing rule the price engine reads; invoices print the SAC and GSTIN in force on their issue date. |
| K12 | `GET /partner/statements`, `GET /partner/statements/:month`, `GET /partner/statements/:month/pdf` | month is `YYYY-MM` | `{ statements [{ id, month, label, items, grossPaise, commissionPaise, netPaise, paidPaise, owedPaise, reviewStatus }] }`, rows, PDF | Months follow the Indian calendar. Totals are computed from the same payables as the earnings page. Finance review: `GET /admin/payouts/statements?month=`, `POST /admin/payouts/statements/:partnerId/:month/review`. |

Gateway status for the go-live checklist: `GET /admin/payments/gateways`.
