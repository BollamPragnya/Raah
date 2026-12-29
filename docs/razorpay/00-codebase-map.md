# 00 · Codebase map (Razorpay readiness)

Branch `twofly` at `d8ee35f` (fast-forwarded to `origin/merge`, no conflicts). Everything below was read from the code on that commit.

## 1. Stack

| Layer | What it is | Where |
|---|---|---|
| Customer site | Next.js 16 (App Router), React 19, TypeScript, Tailwind v4 + project CSS as(`globals.css`), own UI kit (`components/ui/kit.tsx`), TanStack Query, `api()` client in `lib/api.ts` | `apps/customer-web` (port 3000) |
| Staff portal | Same stack, own kit (`components/ui/kit.tsx`, `data.tsx`), role-gated nav in `components/shell/shell.tsx` | `apps/admin-portal` (3001) |
| Backend | NestJS 11 modular monolith, TypeScript. Modules import each other only through `index.ts` facades (enforced by `src/architecture.spec.ts`). Layers per module: `domain/` (pure), `application/` (services), `infrastructure/` (adapters), `presentation/` (controllers + DTOs, class-validator) | `backend/src/modules/*` |
| Database | PostgreSQL 16 via Prisma 6 (`backend/prisma/schema.prisma`, SQL migrations in `prisma/migrations`). Money is integer **paise** everywhere | |
| Events / jobs | Transactional outbox (`OutboxEvent`) + `@OnDomainEvent` handlers; BullMQ on Redis for queues; cron jobs registered through `ScheduledJobs.register(name, cron, handler)` (`src/common/queue/scheduled-jobs.ts`), run by the `worker` container | |
| File storage | `ObjectStorage` port with S3 (`s3-object-storage.ts`) and local (`local-object-storage.ts`) drivers; public + **private** buckets; `presignGet()` gives short-lived signed download URLs | `backend/src/common/storage` |
| PDF | `PdfRenderer` port; `ChromiumPdfRenderer` renders HTML templates with headless Chromium (`puppeteer-core`, `CHROMIUM_EXECUTABLE_PATH`). Without Chromium it stores HTML instead | `backend/src/modules/invoicing/infrastructure/pdf-renderer.ts`, `html-templates.ts` |
| Auth | Customers: phone **OTP** login (`identity/application/otp.service.ts`), Google/Apple optional; JWT access + refresh cookies. Staff: email + password (+ 2FA, IP allowlist) with roles `ADMIN, OPS_MANAGER, FINANCE, CONSULTANT, SUPPORT_AGENT, CONTENT_EDITOR …`; `@Roles(...)` + `PolicyService` row rules | `backend/src/modules/identity`, `src/common/auth` |
| Config | One zod-validated config object (`backend/src/config/app.config.ts`) read from `.env`; production guards (e.g. live Razorpay key requires webhook secret). `.env.example` exists | |
| Deploy | `docker-compose.yml` (postgres, redis, clamav, migrate, api, worker, realtime, customer-web, admin-portal, caddy); `Caddyfile` terminates HTTPS with Let's Encrypt for `WEB_DOMAIN`, `ADMIN_DOMAIN`, `API_DOMAIN` | repo root |

## 2. Customer site: where things live (`apps/customer-web/src`)

| Item | Location |
|---|---|
| Header / nav, **"Book now"** button (lines ~335, ~393), mega menu, holidays menu, cart icon | `components/navbar/navbar.tsx`, `mega-menu.tsx`, `holidays-menu.tsx` |
| Footer (explore/help/contact columns + legal links bar) | `components/footer/footer.tsx` |
| Business facts (name, phone, email, addresses, WhatsApp) | `lib/site.ts` (`SITE`) |
| Flight search + results + filters (Duffel) | `components/common/flight-search.tsx` (encoding bug at line 424: `00:00 ? 06:00`), page `app/flights` |
| Hotel search (Duffel Stays) | `components/common/hotel-search.tsx`, `app/hotels` |
| Cruises (catalogue cruises + sailings feed) | `app/cruises/[slug]`, `app/cruise-sailings/[id]` (`sailing-booking.tsx`), `components/common/booking-widget.tsx` |
| Holiday packages listing / detail | listing via `app/search?type=package`, `app/collections`, `app/destinations`; detail `app/packages/[slug]/page.tsx` → `components/common/package-presentation.tsx` (itinerary, inclusions/exclusions, `BookingWidget` with live departures + "Talk to a consultant") |
| "Request a call back" | page `app/callback` + `components/common/callback-form.tsx`; in-place modal `components/common/booking-enquiry.tsx` (flights/hotels/cruises/stays "Request booking") |
| Cart / checkout (self-serve) | `app/cart`, `app/checkout`, `app/payment/[ref]`, `components/common/pay-panel.tsx` |
| Quote pay link from a consultant | `app/q/[token]` (accept → cart filled → checkout) |
| Cookie banner | `components/common/analytics.tsx` (consent) |
| WhatsApp button | `components/common/whatsapp-button.tsx` |
| Policy pages (new in `merge`) | `app/terms-and-conditions`, `app/privacy-policy`, `app/refund-and-cancellation-policy`, `app/service-delivery-policy`, `app/contact-us`, `app/faq`, rendered by `components/common/legal-page.tsx` |
| Insurance mentions | `app/insurance/page.tsx`, `components/navbar/navbar.tsx`, `lib/services.ts`, `components/common/service-page.tsx`, `service-enquiry.tsx`, `booking-detail.tsx`, `app/faq`, `app/terms-and-conditions` |
| My bookings | `app/bookings` (list), `app/bookings/[ref]` → `components/common/booking-detail.tsx` (status, paid, balance due, voucher, invoices); `app/account/requests` (my trip requests) |

## 3. Lead / booking flow today

1. Customer submits **Request a call back** (`POST /api/v1/leads`, `crm.controller.ts`) or a product "Request booking" popup. Stored in `leads` (one row per trip request, reference `EQ-YY-XXXXXXX`) with `lead_activities`, `sla_timers`, `lead_submissions` (idempotency). Fields: status `NEW → CONTACTED → QUOTED → WON | LOST | CANCELLED`, team, product, selection, dates, budget, consent, owner, follow-ups.
2. Routing assigns a consultant (capacity pools, queue, follow-ups, escalation); consultant and managers are notified; the customer gets an SMS/email acknowledgement (`lead.received`).
3. Consultant builds a **Quote** (`crm-quote.service.ts`, `Quote`/`QuoteVersion`) and sends a link `/q/:token`. The customer accepts → their cart is filled → checkout → **Booking** (`booking` module) → payment through the gateway port → `booking.confirmed` event → lead closes as WON, invoice + voucher generated.

So an online payment path already exists in code (self-serve checkout and quote links), running on the **mock** gateway locally; production is not taking money yet.

## 4. Staff portal (`apps/admin-portal/src/app/(portal)`)

`leads` (list/detail, quote builder, follow-ups), `bookings` (list, `[ref]` detail with cancel, refund, partner confirmation resend, transfer), `payments`, `finance` (reconcile), `consultants` (shifts, teams, limits), `ops-tasks`, `staff`, `support`, `catalogue/*` (packages, etc.), `templates` (notification templates), `flags`, `reports`, `audit`, `security`. Navigation and role gates in `components/shell/shell.tsx`; API calls go through the BFF (`/api/bff/*`).

## 5. Existing integrations

| Integration | State | Where |
|---|---|---|
| **Razorpay** | Adapter exists: Orders, client signature check, server fetch + capture, webhook HMAC on raw body (`x-razorpay-signature`), refunds with idempotency header, settlements recon. **No Payment Links yet.** Marked "untested against a live sandbox" | `payments/infrastructure/razorpay.gateway.ts` (+ spec) |
| Cashfree, mock, on-account | Adapters behind the same `PaymentGateway` port; `PAYMENT_PRIMARY_GATEWAY` picks one | `payments/infrastructure/*` |
| Webhooks | `POST /api/v1/webhooks/razorpay` with raw body → `WebhookInbox` (unique `(gateway, eventId)` = idempotent), processed by `payments.process-inbox` job with retries | `payments/application/webhook.service.ts` |
| Token + balance plans | `planPayment()` (token % `TOKEN_PAYMENT_BPS`, `BALANCE_DUE_DAYS_BEFORE_TRIP`), `PaymentSchedule`, daily `payments.balance-reminders` (14/7/3 days) | `payments/domain/payment-plan.ts`, `payments-jobs.service.ts` |
| Refunds | `RefundService` (idempotent `requestRef`, retries), staff endpoint `POST admin/payments/refunds` (ADMIN, FINANCE) | `payments/application/refund.service.ts` |
| Duffel | Flights + Stays, test key | `supplier-adapters`, `FLIGHT_SUPPLIERS`, `HOTEL_SUPPLIERS`, `DUFFEL_API_KEY` |
| Cruise feed | Dummy sailings API | `modules/cruise-feed` |
| Email | Amazon SES v2 (`SesEmailProvider`, *Simple* content: **no attachments today**) | `notifications/infrastructure/providers.ts` |
| SMS | Generic HTTP provider (`SMS_PROVIDER=http`, DLT template id per template) | same |
| WhatsApp | Meta WhatsApp Cloud API | same |
| Push | FCM | same |
| Notification log | `NotificationLog` (channel, template, status QUEUED→SENT→DELIVERED/FAILED/DEAD, providerMessageId, attempts, receipt); SES delivery events via SNS (`sns-verifier.ts`) | `notifications` |
| PDFs | Invoices / credit notes / vouchers rendered from HTML with Chromium; stored as `Document` rows in the private bucket | `invoicing` |
| Taxes | GST per product + **TCS policy** (rates/threshold) editable by finance without a deploy | `pricing/application/tax-rates.service.ts`, `TaxRate`, `Invoice.tcsPaise` |
| Feature flags | `FeatureFlag` table, `GET /flags` (public) and admin screen | `analytics/application/flags.service.ts` |

## 6. Package content

Stored in Postgres (no external CMS): `Package` (title, summary, description JSON, `durationDays/Nights`, `basePricePaise`, offer prices, `isInternational`, `inclusions[]`, `exclusions[]`, gallery, highlights, customisation graph), `PackageDay` (day number, title, description, property, activities), `Batch`/`Departure` (dated departures with prices and seats). Edited in the staff portal under Catalogue; seeds in `backend/src/testing` and `docs/anytymfly-packages.json`. Rendered server-side by `package-presentation.tsx`.

## 7. Notable facts for this brief (verified by tracing each flow)

- Business facts already on the site (`lib/site.ts`): legal name **Truerize IQ Strategic Solutions Private Limited**, registered and corporate addresses, phone, email. The Terms page names the Grievance Officer (Srinivas Kalagara and Naga Anusha Gogineni, Directors). All must match the Razorpay KYC exactly; to be confirmed.
- **Invoices default to different supplier details**: `SUPPLIER_LEGAL_NAME = "AnytymFly Travels Private Limited"` and a dummy `SUPPLIER_GSTIN = 29AAAAA0000A1Z5` (`config/app.config.ts`), unless production overrides them.
- **Booking lifecycle assumes self-checkout**: a booking waiting for payment holds for **15 minutes**, then `booking.expire-unpaid` (every minute) marks it EXPIRED. A consultant booking waiting days for a payment link needs different handling.
- **Packages auto-fulfil**: after payment the fulfilment job finds no supplier work and moves the booking to FULFILLED with a voucher at once, so FULFILLED cannot mean "documents sent".
- **Consultants cannot set a price**: quotes are always priced from the catalogue for a chosen departure (`crm-quote.service.ts → pricing.create`). No staff screen creates a booking.
- **Self-checkout is live** for packages, experiences and catalogue cruises (`BookingWidget` → cart → checkout → Razorpay Checkout with a "pay a deposit" option: 25%, trip ≥ 30 days away, balance 15 days before).
- **Consultants see every booking**: `GET admin/bookings` has no row rule for CONSULTANT (leads do).
- **Content**: all 569 seeded packages have price, inclusions, exclusions, itinerary, but itineraries are one line per day (the page pads them with generic text), and every package's exclusions mention "travel insurance"; the FAQ has an insurance section.
- **TCS** is computed for international packages (finance-editable rates), but no customer PAN is captured and yearly spend toward the threshold is not tracked.
- Production Docker image for the backend has **no Chromium**, so PDFs would be HTML in production until it is added. SES emails cannot carry attachments (Simple content).
- `Booking`, `PaymentOrder`, `PaymentSchedule`, `Refund`, `WebhookInbox`, `Document`, `NotificationLog` already cover most of section D/E's data; the gaps are Payment Links, consultant booking creation with a custom price, document kinds, delivery tracking per booking, and the consultant-side screens.
