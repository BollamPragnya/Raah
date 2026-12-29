# Implementation status

Source: *AnytymFly - Service Implementation Guide*. Scope built: all 22 Phase 1 services (`backend/`), the customer
storefront (`apps/customer-web`), the admin/operations portal (`apps/admin-portal`).

## Backend

- Cross-cutting patterns (`backend/src/common`): config + secrets, RS256 auth with rotating refresh tokens, RBAC and row-level policy, rate limiting, idempotency keys, transactional outbox with idempotent consumers, scheduled jobs, RFC 9457 errors, audit log, field encryption, resilient supplier calls, metrics and structured logs.
- Feature modules (`backend/src/modules`): identity, catalogue, inventory, offers, pricing, supplier-adapters, fraud, booking, payments, notifications, invoicing, crm, partner-lite, visa, wallet, addons, reviews, support, reporting, customiser, search, analytics, comms, ai-copilot.
- Prisma schema, an initial migration and a reporting-views migration (`backend/prisma/migrations`), and an idempotent seed.
- OpenAPI export (`npm run openapi:export`, 365 paths).
- A **demo API** (`npm run demo:api`): the same application with in-memory stand-ins for Redis and the queue, a mock payment gateway and sample data. It exists so the web apps can be run and tested without Redis or Docker. It is not for production.

## Web apps

Both are Next.js 16 / Tailwind 4 / TanStack Query. Tokens live in httpOnly cookies behind route handlers; browser code only calls a same-origin proxy.

**Storefront** (`apps/customer-web`): home, search with filters, destinations, packages (itinerary, live all-in price, date picker, waitlist, reviews), experiences, stays with room pricing, flights and hotels (supplier search with a fare re-check before booking), phone-number sign-in, one-page checkout (travellers, saved travellers, add-ons such as insurance, coupons, deposit or full payment, payment, confirmation), My trips, booking detail (cancellation preview, voucher, invoices, insurance policy, review form), account (profile, saved travellers, wallet and gift cards, referral, billing details, notification and privacy choices), support tickets, live chat, visa help with secure document upload, the trip customiser, offers, callback requests, consultant quote links, partner confirmation links, CMS pages with legacy-URL redirects, sitemap and robots, consent banner with consent-gated analytics.

**Admin portal** (`apps/admin-portal`): staff sign-in with 2FA and a menu filtered by role; dashboard; bookings (timeline, staff cancellation, refunds, partner confirmations); leads with consultant assignment, activity log, the AI reply assistant (draft only) and a quote builder; WhatsApp and chat inbox; support queue with SLA and canned replies; visa applications and visa types; reviews moderation; fraud review; catalogue editor (destinations, packages with itinerary and departures, experiences, stays with rooms) with draft and publish; coupons, bank offers, flash deals; pricing rules; payments and settlements; wallet and gift cards; add-ons; partners; suppliers health; reports and GSTR-1; search tuning; message templates with preview; feature flags and experiments; AI prompt management with evaluation gate; staff and consultant shifts; 2FA setup.

## Verified

| Check | Result |
|---|---|
| Backend typecheck and `nest build` | clean |
| Backend unit tests (`npm test`) | 71 suites, 502 tests pass |
| Backend integration tests on real PostgreSQL built from the migrations | 21 suites, 163 tests: 160 pass, 2 skipped (the S3 proof runs only when `S3_PROOF_ENDPOINT` is set), 1 fails: it calls the live Duffel hotel search, which answers 503 here |
| Migrations vs `schema.prisma` | no drift; reporting views queryable; `demo:api` applies them to an empty database |
| Architecture rules (domain purity, index-only cross-module imports, common/ independence) | enforced by test; proven to catch planted violations |
| All three web apps: typecheck and production build | clean |
| Lint | admin portal clean; the storefront has 6 older errors (`react-hooks/set-state-in-effect` and similar) in files Dev 3 did not touch |

Behaviours proven against real PostgreSQL: 40 concurrent buyers for 7 seats never oversell; invoice numbers are gap-free under concurrency; webhooks are processed exactly once; replayed POSTs with the same Idempotency-Key return the first response; a payment arriving after expiry is refunded; wallet ledger rolls back atomically and detects drift; a flight and a hotel from the supplier adapters can be quoted, booked and paid.

Booking, trips, payments and finance work (the two task sheets) is proven by `backend/src/e2e/booking-trips.int-spec.ts`, `backend/src/e2e/payments-finance.int-spec.ts`, the partner and payout suites and `backend/src/modules/payments/migrations.int-spec.ts`. Contracts as built: `docs/architecture/booking-and-payments-contracts.md`. What exists:

- **Waitlist**: accepting an offer is an atomic compare-and-set (two accepts, one wins; an expired or used offer is 409); offers expire every minute; ops see the queue and send or extend an offer; the customer sees offers with a countdown and checks out on the held seats.
- **Changing a booking**: date and traveller changes are priced as a delta plus a date-change fee, behind a quote hash (a price that moved is re-quoted, never applied); only the extra seats are bought when the date stays; paying the difference applies the change. **Cancelling one traveller** has a dry-run preview that equals the final refund, and each traveller's share is fixed so a second leaver or a later whole cancel never refunds anyone twice. The admin timeline shows modifications and traveller cancels in order.
- **Partner requests**: a reason is required to decline; the answer-by timer turns red in the last 30 minutes.
- **Wallet at checkout**: one transaction for the debit and the order; full-wallet orders skip the gateway; unpaid wallet money returns on expiry; refunds go to the card first, then the wallet; ledger integrity is checked after every flow.
- **Cashfree** session, signed and idempotent webhooks, and the payment window; **Razorpay** in rupees and another currency (webhook signature with its own secret); **reconciliation** of uploaded Razorpay and Cashfree CSV reports (foreign-currency payments checked in the currency charged, every unmatched line with its reason, CSV export); **currency settings**, **tax rates**, and monthly **partner statements** as PDF with finance review.
- The migrations apply to an empty database and to one that already holds orders and refunds, with no drift.

Behaviours proven in a real browser (with a headless-Chrome suite that was run against the demo API and has since been removed from the repo): booking a package, a flight, a hotel and a customised trip through to a paid confirmation; publishing a package in the portal and seeing it live (with its itinerary and date) on the storefront; add-ons priced into the order; CMS rich text stripped of scripts, handlers and `javascript:` links; no analytics sent before consent; role-restricted menus and a 403 from the API for a consultant asking for the staff list.

Bugs found while building the web apps, and fixed in the backend (each has a regression test): quoting any flight or hotel crashed (the offers engine used a supplier offer reference as a UUID); the mock flight supplier threw for about half of all route and date combinations (signed bit shift); the realtime publisher could fail a chat request when Redis lacked `publish`; plus two gaps closed (a staff directory endpoint `GET /admin/staff`, and the visa queue now lists document ids so staff can open them).

## Dev 3: catalogue, media and content

Plan: `docs/plans/dev3-catalogue-and-content.md` (D3-1 to D3-10, plus D3-2a for partner photos, which was added later). What exists:

- **Media pipeline** (`backend/src/modules/media`, K13 and K14). Each purpose (catalogue, CMS, partner photo, KYC document) has its own rules for file types, size and public or private storage. Files go straight to storage through a signed form. On confirm, the server checks the real file type from its bytes, the size and a ClamAV scan, then queues resized WebP and AVIF versions. Admin portal: upload progress and alt text on every image field.
- **S3 proof**: `visa-upload.s3.int-spec.ts` runs the presigned POST and PUT uploads against an S3-compatible server. MinIO downloads now return 410, so SeaweedFS was used. It found two real bugs, both fixed:
  - the SDK's default checksum broke presigned PUTs (`BadDigest`);
  - Content-Type was not signed, so a client could change it.
- **Partner photos** (D3-2a, K26). Hotel partners upload photos of their property and of each room type; other partners photograph their products. A photo set waits for staff approval; approving it replaces the live photos.
  - Admin portal: Partner accounts › Photos shows the proposed set next to the live one.
- **Rooms**: room types are edited in admin with their own photos, and the storefront stay page shows them.
- **Rate calendar** (K17). Stays are priced night by night (the calendar rate, otherwise the room's base price), with closed nights and a minimum stay on arrival. Saves lock the rows and refuse stale edits with 409 `CAT_RATE_CONFLICT`. Admin: stay › Rate calendar.
- **Partner bulk rates** (K18): a date range, optionally some weekdays, with a preview first. Prices go for approval; rooms on sale, closed days and minimum nights apply at once.
- **Channel sync health**: each connection records its last outcome and error. Repeated failures back off (from 30 minutes up to 6 hours). Both portals show the health, and "Sync now" retries at once.
- **CMS block editor** (K15): all 11 block types, validated with Zod. Rich text is cleaned on the server, and links must be safe. Includes preview, SEO and a sharing image. The storefront renders hero images, images, galleries, headings and collections with alt text.
- **Cruises**: the route and cabins are checked on save, publishing needs both, and the "from" price follows the cheapest cabin.
- **Demo data** (`src/testing/demo-seed-catalogue-media.ts`):
  - a hotel partner, `hotel@anytymfly.test` / `Partner#12345`, with generated photos and a photo set waiting for approval;
  - weekend rates and a closed day on Garden Room;
  - the page `/goa-travel-guide`.
- **OpenSearch** (D3-9): the checklist in `docs/plans/dev3-opensearch-checklist.md` was run against OpenSearch 2.19.7; all 12 checks pass after three fixes recorded there.
- **Virus scanning** was proven with a real ClamAV 1.5.4 (EICAR inside a PDF): photo uploads, partner KYC documents (now scanned too) and visa documents (a rejected one now stays visible to the customer as "Rejected").
- **Local database**: `npm run db:local` now keeps its data in `%LOCALAPPDATA%\AnytymFly\pg` (Windows) or `~/.local/share/anytymfly/pg`, not the temp folder, where Windows' clean-up had deleted database files.

## Not verified / known limitations

- **Vendor adapters** (Razorpay, Cashfree, SES, FCM, WhatsApp Cloud, Google Ads, OpenSearch, ClamAV) are written to their documented APIs but were never run against live or sandbox accounts. Suppliers, insurer and the payment gateway are mock implementations. The storefront opens Razorpay's checkout when that gateway is configured (untested); The storefront opens Cashfree's payment window too (also untested against a live account). `backend/scripts/razorpay-live-check.ts` creates the rupee and foreign-currency test orders and reads a payment back; run it with your test keys before launch. Live Razorpay keys are refused at boot without their own webhook secret.
- **Visa document upload** goes straight to S3 with a signed URL. It is proven against SeaweedFS (S3-compatible), not against AWS itself.
- **AI copilot** is tested with a scripted fake model only; the Anthropic adapter (`claude-opus-5-5`, refusal fallbacks enabled via `COPILOT_FALLBACKS`) has not made a live call. Run the prompt evaluation (AI prompts page, or `POST /ops/copilot/prompts/:id/eval`) once a key is set; a prompt cannot go live without a passing score.
- **Tax values are placeholders until finance confirms them**: seeded GST rates, TCS threshold and rate, supplier GSTIN, and the DLT SMS template ids. GST rate with SAC (for example cruises at 18% under SAC 996422), TCS and the GSTIN are now entered, dated and audited in the admin portal under Finance settings (`/admin/tax/rates`); that page lists which values are still stand-ins. Confirm each with a tax adviser before launch.
- **Not in the web apps yet**: social sign-in (Google, Apple), an editor for collections (pages have one), an audit-log viewer (the API has no listing endpoint), and analytics event catalogue management. Club membership and events need a product definition before they can be built.
- **No automated tests for the web apps themselves**: they are checked by typecheck, lint and build only.
- AWS KMS key provider is an interface plus the local provider only. OpenTelemetry and Sentry are not integrated (prom-client + pino only). Booking modifications cover catalogue items only (flights and hotel bookings are cancelled and re-booked), and are refused after a traveller has been cancelled. A date-change fee is part of what the customer pays but is not on the invoice yet. Most response bodies are not described in OpenAPI (request DTOs are). Media resizing runs in a sharp worker rather than Lambda@Edge (the demo API runs the same resize step for queued uploads).
- The two web apps each carry their own copy of the small API client and format helpers; they could move into a shared package (`libs/`) once there is a third consumer.
- Two state-machine edges are inferred rather than stated in the guide (Held/Draft to Expired, and Confirmed to Cancelled for the supplier-failure saga). They are documented in `docs/architecture/booking-state-machine.md` and tested in the unit suite and the full-stack suite.
- Prisma warns that `package.json#prisma` is deprecated (moves to `prisma.config.ts` in Prisma 7).
- Jest occasionally prints "worker process failed to exit gracefully"; one cause (a long test timer) was fixed, others were not tracked down.
