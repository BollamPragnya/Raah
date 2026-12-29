# 01 · Gap analysis

## Review findings (each flow traced in code; these override the rows below where they differ)

| Finding | Effect | Fix in plan |
|---|---|---|
| Unpaid bookings expire after a 15-minute hold (`booking.expire-unpaid`) | A consultant booking waiting for a payment link would expire | Link-pay bookings have no hold expiry; they expire with the link (or a staff-set date) |
| Packages auto-move to FULFILLED after payment | FULFILLED cannot mean DOCS_SENT | Separate `docsSentAt` marker; stage DOCS_SENT derived from it |
| Quotes always use catalogue price; no staff booking creation | Brief's "enter final quote" impossible today | New "Confirm booking" with a custom final price (with audit, optional manager limit) |
| Self-checkout live on packages, **experiences** and catalogue **cruises** | Money can be taken outside the consultant flow | Per-category switch; see questions |
| Hotels show Duffel Stays **test** prices | Fake prices visible, like flights | Same enquiry-only switch |
| Consultants can list **all** bookings | Privacy gap (leads are owner-only) | Optional row rule: consultants see bookings from their own leads |
| Invoice supplier name/GSTIN defaults differ from the website and GSTIN is a dummy | Mismatch in Razorpay review and GST | Set from one confirmed source |
| All 569 packages mention "travel insurance" in exclusions; FAQ has an insurance section | Breaks "no insurance mentioned anywhere" | Content clean-up (data migration) + FAQ edit |
| Itineraries are one line per day; page adds generic filler text | Thin content for Razorpay review | Remove filler; content team expands itineraries (or accept one-liners) |
| Grievance Officer already named in Terms (two directors) | Earlier "missing" was wrong | Show on Contact page too |
| No customer PAN; TCS threshold spend not tracked | TCS lines may be wrong above threshold | Capture PAN; track yearly spend per PAN if required |

Legend: ✅ exists · 🟡 partly · ❌ missing. Paths are relative to `apps/customer-web/src` (CW), `apps/admin-portal/src` (AP) or `backend/` (BE).

## A. Razorpay website compliance

| # | Requirement | (a) Exists today | (b) Must change | (c) Files to touch | (d) New files | (e) Risk / notes |
|---|---|---|---|---|---|---|
| A1 | Terms & Conditions | ✅ `app/terms-and-conditions` (143 lines, uses `SITE`) | Rewrite for "packages paid, flights/cruises enquiry-only"; remove insurance; placeholders for jurisdiction, liability | CW `app/terms-and-conditions/page.tsx` | – | Content needs your facts |
| A2 | Privacy Policy | ✅ `app/privacy-policy` | Add PAN (international), Razorpay handles card data, retention, grievance contact | CW `app/privacy-policy/page.tsx` | – | |
| A3 | Cancellation & Refund | ✅ `app/refund-and-cancellation-policy` | Slabs `{{CANCELLATION_SLABS}}`, advance refundability, no-show, force majeure, `{{REFUND_DAYS}}` | same | – | |
| A4 | Shipping / Delivery | 🟡 `app/service-delivery-policy` | Rename the footer label to "Shipping & Delivery Policy" (Razorpay's wording), add `/shipping-policy` redirect; SLAs as placeholders | CW `app/service-delivery-policy/page.tsx`, `footer.tsx`, `next.config` redirect | – | Keep the existing URL so links don't break |
| A5 | Pricing page | ❌ | New page: per-person twin-sharing price, advance %, balance timing, GST/TCS lines | CW `footer.tsx` | CW `app/pricing/page.tsx` | |
| A6 | Contact Us | ✅ `app/contact-us` (addresses, phone, email) | Add support hours and Grievance Officer name/contact | CW `app/contact-us/page.tsx`, `lib/site.ts` | – | Grievance officer is only named generically today |
| A7 | About Us | ❌ | New page: legal entity, what we sell, since when | CW `footer.tsx` | CW `app/about-us/page.tsx` | |
| A8 | Footer links on every page | 🟡 legal bar has 5 policies + FAQ | Add Pricing, About Us; rename Shipping | CW `components/footer/footer.tsx` | – | Footer is in the root layout, so it is on every page |
| A9 | Business name = KYC name | 🟡 `SITE.legalName` = "Truerize IQ Strategic Solutions Private Limited" | Confirm against KYC; brand "AnytymFly" shown as "AnytymFly (a brand of {{LEGAL_ENTITY_NAME}})" | CW `lib/site.ts`, footer | – | Must match the Razorpay KYC exactly |
| A10 | No insurance anywhere | ❌ 9 files mention it, incl. `/insurance` page and a nav item | Hide behind a flag: nav item, service cards, `/insurance` → 404/redirect, FAQ/T&C text, service enquiry type | CW `navbar.tsx`, `lib/services.ts`, `service-page.tsx`, `service-enquiry.tsx`, `booking-detail.tsx`, `app/insurance/page.tsx`, `app/faq`, terms | – | Admin "Insurance requests" filter stays (no customer-facing text) |
| A11 | HTTPS, no placeholder/lorem | ✅ Caddy auto-HTTPS; 🟡 need a sweep for "coming soon"/lorem | Grep + fix | various | – | Will report every hit |

## B. Flights & cruises → enquiry-only (flagged)

| # | Requirement | Exists | Must change | Files | New | Risk |
|---|---|---|---|---|---|---|
| B1 | Hide Duffel fare listings and prices | ❌ results always render | Flag `PAYMENT_ENABLED_CATEGORIES` (BE) + public `GET /config/commerce` → CW reads it; when flights not enabled: keep the search form, no results/prices | CW `flight-search.tsx`, `app/flights/*`; BE config + small public endpoint | CW `lib/commerce.ts` (hook) | Hotels (Duffel Stays, test data) have the same problem: see Q4 |
| B2 | Same for cruises (dummy API) | ❌ sailing prices + booking widget shown | Hide prices/booking widget; enquiry CTA | CW `app/cruises/[slug]`, `app/cruise-sailings/*`, `booking-widget.tsx`, cruise cards | – | |
| B3 | Submit opens call-back modal pre-filled | 🟡 `booking-enquiry.tsx` modal exists (used per result) | Open it on search submit with route/dates/pax (or cruise) | CW `flight-search.tsx`, cruise pages | – | Reuses the lead pipeline (trip request, routing, SLA) |
| B4 | "Handled by our travel consultants" line | ❌ | Add notice in the enquiry sections | same | – | |
| B5 | Remove refundable / lowest price / taxes-included claims | ❌ in flight results/filters | Removed together with results | `flight-search.tsx`, cruise widgets | – | |
| B6 | Remove cart icon | ❌ in navbar | Hide behind flag (no cart checkout while payment is link-only) | CW `navbar.tsx` | – | `/cart` and `/checkout` routes stay but are unlinked (Q2) |
| B7 | Header "Book now" → call-back | ❌ goes elsewhere | Point to `/callback` (or open the modal) | CW `navbar.tsx` (~335, ~393) | – | |
| B8 | Encoding bug `00:00 ? 06:00` | ❌ | Use en dash `–` | CW `flight-search.tsx:424` | – | Trivial |

## C. Holiday package pages

| # | Requirement | Exists | Must change | Files | New | Risk |
|---|---|---|---|---|---|---|
| C1 | Day-by-day itinerary | ✅ `PackageDay` + timeline | Remove the generated filler text ("Plan for the day…", hard-coded Bali title) so only real data shows | CW `package-presentation.tsx` | – | Packages without days need content (data task) |
| C2 | Inclusions / exclusions | ✅ `Package.inclusions/exclusions` | Optionally group by type (hotels, meals, transfers, sightseeing): extend to structured items only if you want grouping (Q6) | CW `package-presentation.tsx`; BE schema (optional) | – | |
| C3 | "Starting ₹XX,XXX per person on twin sharing", whole rupees | 🟡 `basePricePaise` shown in `BookingWidget` (live departures) | Show headline price in whole rupees with that exact wording | CW `package-presentation.tsx`, `booking-widget.tsx` | – | Confirm `basePricePaise` is per person twin-sharing in your data |
| C4 | Payment schedule | ❌ | "{{ADVANCE_PERCENT}}% advance to confirm, balance {{BALANCE_DUE_DAYS}} days before travel" from config (`TOKEN_PAYMENT_BPS`, `BALANCE_DUE_DAYS_BEFORE_TRIP` already exist) | CW `package-presentation.tsx`; BE public config | – | One source of truth with the Pricing page |
| C5 | Link to Cancellation & Refund Policy | ❌ on package page | Add | same | – | |
| C6 | CTA "Request a call back" pre-filled | 🟡 "Talk to a consultant" link with package prefilled | Make it the primary CTA, labelled "Request a call back"; hide self-serve "Book" when packages are link-pay only (Q2) | same | – | |

## D. Booking + Razorpay Payment Links

| # | Requirement | Exists | Must change | Files | New | Risk |
|---|---|---|---|---|---|---|
| D1 | Booking fields (category, statuses, quoted/advance/balance/paid, travel date, payments[], statusHistory[]) | 🟡 `Booking` (`totalPaise`, `paidPaise`, `refundedPaise`, `tripStartDate`, `status`), `PaymentSchedule` (token/balance/due), `PaymentOrder` + `PaymentAttempt` (= payments[]), `BookingEvent` (append-only = statusHistory) | **Extend, not duplicate**: add `Booking.category`, `docsSentAt`, `panEnc` (international); map the brief's statuses onto the existing enum + derived stage (see plan §2.1, Q1) | BE `schema.prisma`, migration, `booking` module | migration | Changing `BookingStatus` affects checkout, cancellations, reports: mapping avoids that |
| D2 | Staff: enter quote + travel date → "Send advance link", later "Send balance link" | ❌ (staff can quote via `/q/` link, not Razorpay links) | New booking-from-lead action + payment link actions on the booking page | AP `leads/[id]/page.tsx`, `bookings/[ref]/page.tsx`; BE `booking`/`payments` controllers | BE `payments/application/payment-link.service.ts` | Needs `Roles` decision (Q8) |
| D3 | Create Razorpay Payment Link (`reference_id` = booking + type, customer, notify sms/email) | ❌ | Add `createPaymentLink` / `cancelPaymentLink` to the `PaymentGateway` port; implement in Razorpay + mock adapters | BE `payments/domain/gateway.ts`, `razorpay.gateway.ts`, `mock.gateway.ts` | – | Must be verified with test keys |
| D4 | Only for `PAYMENT_ENABLED_CATEGORIES` | ❌ | New config, enforced in the service | BE `app.config.ts`, `.env.example` | – | |
| D5 | Webhook: signature on raw body, `payment_link.paid`, refunds, idempotent, log every event | 🟡 raw-body HMAC ✅, inbox idempotency ✅, refund events ✅, every delivery stored ✅; `payment_link.*` ❌ | Parse `payment_link.paid` (+ `.cancelled/.expired`), map `reference_id` → our `PaymentOrder`, reuse `PaymentService.capture()` | BE `razorpay.gateway.ts`, `webhook.service.ts` | – | Low: same pipeline as orders |
| D6 | Tax lines; international PAN + TCS from config | 🟡 GST + TCS policy configurable (`tax-rates.service.ts`), `Invoice.tcsPaise`; PAN capture ❌ | Capture PAN (encrypted) on international bookings; show GST/TCS lines on the quote, links, receipts | BE booking + invoicing; AP booking page; CW My Bookings | – | `{{TCS_RULES}}` needed |
| D7 | Staff refunds (full/partial, reason) | ✅ `POST admin/payments/refunds` + refund UI on booking page | Use with payment-link payments; add role/limits check | AP `bookings/[ref]`; BE `refund.service.ts` | – | Ensure refunds go to the link payment's `payment_id` |

## E. Document delivery

| # | Requirement | Exists | Must change | Files | New | Risk |
|---|---|---|---|---|---|---|
| E1 | `documents` per booking with types, storage, uploadedBy, signed URLs | 🟡 `Document` (ownerType/ownerId/kind/bucket/key), private bucket, `presignGet` | Add kinds (CONFIRMATION, RECEIPT, ITINERARY, HOTEL_VOUCHER, TRANSFER_VOUCHER, ACTIVITY_VOUCHER), `uploadedBy`, `title` | BE schema + `invoicing`/`booking` | migration | |
| E2 | PDFs from HTML templates | ✅ Chromium renderer + templates | New templates: confirmation, receipt, itinerary, trip reminder, cancellation note | BE `invoicing/infrastructure/html-templates.ts` | – | **Production image has no Chromium**: add it to `backend/Dockerfile` (Q9) |
| E3 | Staff upload screen + checklist; "Send documents" gated | ❌ | Booking page section: required docs checklist, upload (presigned PUT, ClamAV scan exists), send button | AP `bookings/[ref]/page.tsx`; BE booking docs endpoints | AP `components/bookings/documents.tsx` | |
| E4 | Single `notify(bookingId, event)` | 🟡 `NotificationsService` + templates + channel policies exist (user-centric) | Add booking-scoped wrapper with (booking, event) idempotency key and per-channel fan-out | BE `notifications` | BE `notifications/application/booking-notifier.ts` | |
| E5 | Email with PDF attachments | ❌ SES *Simple* content | Switch to SES *Raw* MIME when attachments exist | BE `providers.ts` | – | |
| E6 | SMS with DLT `{#var#}` templates as config | 🟡 `dltTemplateId` per template; vars are `{{x}}` | Store the DLT text per template, render `{#var#}` order exactly as registered | BE `default-templates.ts`, `render.ts` | – | Needs approved DLT templates (Q10) |
| E7 | WhatsApp template with PDF | 🟡 Cloud API provider (text) | Add template message with document header | BE `providers.ts` | – | Needs approved WhatsApp templates |
| E8 | Provider interface; skip + log unconfigured | ✅ `ChannelProvider` + `LogProvider` fallback | Mark skipped sends as `SKIPPED` in the log | BE `notifications.processor.ts` | – | |
| E9 | Retries, staff alert if all fail, delivery log | 🟡 retries + DEAD status + SES delivery receipts | Add `bookingId`, `event`, unique `(bookingId, event, channel)`; alert ops (OpsTask) when all channels fail | BE schema `NotificationLog`, processor | migration | This log is the chargeback evidence |
| E10 | Scheduled jobs: balance reminders, docs-not-sent alert, pre-trip reminder | 🟡 `payments.balance-reminders` (14/7/3 days, no link) | Reminder sends (or reissues) the balance link; new `bookings.docs-alert` and `bookings.pre-trip-reminder` | BE `payments-jobs.service.ts`, booking jobs | – | |

## F. My Bookings

| # | Requirement | Exists | Must change | Files | New | Risk |
|---|---|---|---|---|---|---|
| F1 | Phone OTP login | ✅ | – | – | – | |
| F2 | List with status, paid/due, payment history, documents; own bookings only | 🟡 `app/bookings` + `booking-detail.tsx` (status, paid, balance due, voucher, invoices); row-level ownership ✅ | Add payment history (advance/balance with pay-link button while unpaid) and the document list (signed URLs) | CW `booking-detail.tsx`; BE `me/bookings/:ref` payload | – | |

## G. Policy content

| # | Requirement | Exists | Must change | Files | New | Risk |
|---|---|---|---|---|---|---|
| G1–G4 | Draft text for all pages with placeholders | 🟡 pages exist with some real facts | Redraft every page for packages-paid / flights-cruises-enquiry; every business fact as `{{PLACEHOLDER}}` unless already confirmed in `lib/site.ts` | CW policy pages, `legal-page.tsx` | About, Pricing | Needs legal review before go-live |
