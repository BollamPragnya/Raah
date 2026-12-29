# 02 · Implementation plan

Principle: almost every piece the brief needs already has a home in the code (gateway port, webhook inbox, payment schedule, refunds, documents, PDF renderer, notification providers and log, scheduler, feature flags). The plan **extends those**; the only genuinely new pieces are Payment Links, booking-scoped documents/notifications, two public pages and the staff screens. Each phase ends with build, lint, type-check and tests, one commit on `twofly`, and a ⛔ checkpoint.

## 1. Phase 1: Compliance and clean-up (A, B, C, G)

1. **Commerce config (one source of truth).**
   - BE `app.config.ts`: `PAYMENT_ENABLED_CATEGORIES` (default `packages`), `ENQUIRY_ONLY_CATEGORIES` (default `flights,cruises`), `INSURANCE_ENABLED` (default `false`). The advance % and balance days reuse the existing `TOKEN_PAYMENT_BPS` and `BALANCE_DUE_DAYS_BEFORE_TRIP`.
   - New public `GET /api/v1/config/commerce` returns these (no secrets).
   - CW: add a `useCommerce()` hook in `lib/commerce.ts`, plus a server helper for server components.
2. **Flights enquiry-only.**
   - `components/common/flight-search.tsx`: when flights are enquiry-only, keep the form and skip the offers request. Submit opens the existing `BookingEnquiry` modal pre-filled (route, dates, passengers, cabin) and shows "Flight and cruise bookings are currently handled by our travel consultants."
   - No results, prices, "refundable", "lowest price" or "taxes included" text.
   - Fix the en dash at line 424.
3. **Cruises enquiry-only.**
   - `app/cruises/[slug]`, `app/cruise-sailings/*`, `booking-widget.tsx`, cruise cards: hide prices and the booking widget behind the flag, and use a "Request a call back" CTA pre-filled with cruise, sailing and date.
4. **Header and cart.**
   - `navbar.tsx`: hide the cart icon when no enabled category uses the cart.
   - "Book now" goes to `/callback`, in both desktop and mobile menus.
5. **Insurance off.**
   - Remove it from the nav, services list, service enquiry types, FAQ and T&C text.
   - `/insurance` returns 404 while `INSURANCE_ENABLED=false`.
6. **Package detail page** (`package-presentation.tsx`):
   - "Starting ₹XX,XXX per person on twin sharing" (whole rupees).
   - A payment schedule line from config.
   - A link to the Cancellation & Refund Policy.
   - "Request a call back" as the primary CTA (existing modal, pre-filled with the package).
   - Remove the generated filler itinerary text and the hard-coded Bali title, so only real data shows.
   - The self-serve "Book" widget is hidden while packages are link-pay only (Q2).
7. **Policy pages (G).**
   - Redraft T&C, Privacy, Cancellation & Refund and Shipping/Delivery (the existing route plus a `/shipping-policy` redirect), and Contact Us (support hours, Grievance Officer).
   - New `app/about-us` and `app/pricing`.
   - Footer legal bar gets all 7.
   - Every unconfirmed business fact is a `{{PLACEHOLDER}}`, rendered visibly so nothing goes live by accident. A build-time check fails production builds while placeholders remain.
8. **Sweep:** grep for "coming soon", lorem, "TODO" and placeholder text on public pages, and fix or report each.
9. ⛔ Routes and screenshots (desktop and mobile) of every changed page.

## 2. Phase 2: Payments (D), Razorpay test mode

### 2.1 Data (extend, don't duplicate). Migration `razorpay_payment_links`
- `Booking`: add `category` (PACKAGE, FLIGHT…; backfilled from the items), `leadId?`, `docsSentAt?`, `panEnc?` (encrypted, international only).
- `PaymentOrder`: purposes `ADVANCE` and `BALANCE` added beside `TOKEN/BALANCE/BOOKING_FULL`. A Payment Link is stored as a `PaymentOrder` with `gatewayOrderId = plink_…`, plus `meta.shortUrl` and `meta.expiresAt`. The `payments[]` the brief asks for is `PaymentOrder` + `PaymentAttempt` (holding the `razorpayPaymentId`).
- `statusHistory[]` is the existing append-only `BookingEvent`.
- **Status mapping (Q1).** No new enum, so checkout, cancellations and reports keep working. The API exposes a derived `stage`:

  | Brief status | Where it lives |
  |---|---|
  | REQUESTED | Lead `NEW/CONTACTED` (no booking yet) |
  | QUOTED | Lead `QUOTED`, booking `PAYMENT_PENDING` |
  | ADVANCE_PAID | Booking `CONFIRMED` with 0 < `paidPaise` < `totalPaise` |
  | FULLY_PAID | Booking `CONFIRMED` with `paidPaise` ≥ `totalPaise` |
  | DOCS_SENT | `docsSentAt` set (packages reach `FULFILLED` automatically on payment, so it cannot be used) |
  | COMPLETED | `COMPLETED` |
  | CANCELLED / REFUNDED | same names |

### 2.2 Gateway
- `payments/domain/gateway.ts`: add `createPaymentLink({amountPaise, referenceId, description, customer{name, phone, email}, notify{sms, email}, expireBy, notes})`, which returns `{linkId, shortUrl}`, and `cancelPaymentLink(linkId)`.
- Implement it in `razorpay.gateway.ts` (`POST /v1/payment_links`, `reference_id = <bookingRef>-ADV|BAL-n`) and in `mock.gateway.ts`, so local runs and tests work without keys.
- Webhook parsing gains `payment_link.paid`, which yields the payment plus the link id and reference, and `payment_link.cancelled/expired`.

### 2.3 Services
- New `payments/application/payment-link.service.ts`:
  - `sendAdvanceLink(bookingId, actor)` and `sendBalanceLink(bookingId, actor)`;
  - each checks the category against `PAYMENT_ENABLED_CATEGORIES`, the amounts against the `PaymentSchedule`, and that no link is already open;
  - each writes a `BookingEvent` and an audit log entry.
- The webhook dispatch for `payment_link.paid`:
  - finds the `PaymentOrder` by link id and calls the existing `PaymentService.capture()`, which updates `paidPaise` and status, emits `booking.confirmed`, and is idempotent through the inbox and attempt uniqueness;
  - then moves the stage on.
- Refunds use the existing `RefundService`, so payment-link payments are refundable like orders.

### 2.4 Booking from a lead
- Today no staff screen creates a booking, and quotes can only use catalogue prices. So this step adds both, with a **custom final price** (audited).
- Link-pay bookings are exempt from the 15-minute hold expiry; they wait for the link (or a staff-set date).
- In the staff portal, the lead page gets **"Confirm booking"**: package, travel date, travellers, final quote (whole rupees), advance (default from config, editable within limits, Q5), tax lines, and PAN for international.
- This creates the customer user by phone if missing, the `Booking` (`PAYMENT_PENDING`, category PACKAGE) and the `PaymentSchedule`, and marks the lead as QUOTED.
- The staff portal booking page gets a payments panel:
  - schedule;
  - links with status and copy-link;
  - **Send advance link** / **Send balance link** / **Cancel link**;
  - refund (existing) with a reason.

### 2.5 Taxes
GST and TCS lines come from the existing tax-rates service (finance-editable). TCS applies only to international bookings, with the rates `{{TCS_RULES}}` set in finance settings rather than code. The lines show on the booking, the links' descriptions, receipts and invoices.

### 2.6 Checkpoint
⛔ An end-to-end run in Razorpay **test mode**:
- lead → booking → advance link → pay with test card/UPI → webhook → ADVANCE_PAID;
- balance link → FULLY_PAID;
- a partial refund → `refund.processed`.

Shown with webhook inbox rows and booking events.

## 3. Phase 3: Delivery (E, F)

1. **Documents.**
   - Extend `Document` with new kinds, `uploadedBy` and `title`.
   - Booking documents endpoints: list, staff upload (presigned PUT, ClamAV scan as for other uploads), customer download (signed GET, 5 minutes).
   - New HTML templates rendered to PDF: confirmation, receipt, itinerary (from `PackageDay`), cancellation note.
2. **Chromium in the backend image** (Q9) so production PDFs are real PDFs.
3. **`BookingNotifier.notify(bookingId, event, data)`.**
   - One entry point: renders the per-channel templates, attaches documents and fans out to EMAIL, SMS and WHATSAPP.
   - An unconfigured provider is logged as `SKIPPED`.
   - Idempotent per (booking, event, channel), using a unique key on `NotificationLog`.
   - Retries come from the existing processor.
   - If every channel fails, an `OpsTask` alerts staff.
4. **Channel work.**
   - Email: SES raw MIME with attachments.
   - SMS: DLT text stored per template with `{#var#}` placeholders, filled in registration order.
   - WhatsApp: template message with a document header.
   - Delivery receipts update the log (SES/SNS already; SMS/WhatsApp webhooks if the providers support them).
5. **Triggers**, as in the brief's table:
   - the webhook on advance and on full payment;
   - staff "Send documents to customer", enabled only when the checklist for the package is complete;
   - the refund webhook and cancellation.
6. **Scheduled jobs:**
   - `payments.balance-reminders` sends or reissues the balance link `{{BALANCE_DUE_DAYS}}` before travel;
   - `bookings.docs-alert` raises an OpsTask `{{DOCS_ALERT_DAYS}}` before travel if documents are not sent;
   - `bookings.pre-trip-reminder` runs 1–2 days before travel, with the emergency contact.
7. **My Bookings** (`booking-detail.tsx`):
   - stage, quoted / paid / due, and payment history;
   - "Pay advance/balance" with the live link while unpaid;
   - the document list with signed downloads;
   - own bookings only (already enforced).
8. ⛔ The notification log of one test booking through every stage.

## 4. Phase 4: Hardening

- Tests:
  - webhook signature (valid, invalid, tampered body);
  - duplicate delivery (no double capture or double notification);
  - `payment_link.paid` mapping;
  - stage transitions;
  - category gating;
  - notifier idempotency;
  - document access (another customer → 404).
- `.env.example` entries: `RAZORPAY_*`, `PAYMENT_ENABLED_CATEGORIES`, `ENQUIRY_ONLY_CATEGORIES`, `INSURANCE_ENABLED`, provider keys, `CHROMIUM_EXECUTABLE_PATH`.
- `docs/razorpay/README.md` covering:
  - setup and test keys;
  - the webhook URL and events to tick in the Razorpay dashboard;
  - switching to live keys (the config already refuses live keys without a webhook secret);
  - enabling flights/cruises payments later (flip the env, connect production supplier APIs).

## 5. Decisions (answered 2026-10-29)

| # | Topic | Decision |
|---|---|---|
| 1 | Package payment | **Both**: keep website self-checkout and add consultant Razorpay Payment Links |
| 2 | Experiences and catalogue cruises | **Same as packages** (self-checkout + links). Note: this differs from the brief, which made cruises enquiry-only. Cruise **sailings** from the dummy feed stay enquiry-only |
| 3 | Hotels | **All hotels enquiry-only** (Duffel test hotels and our own stays): no hotel prices; search/pages go to call-back |
| 4 | Custom price | Consultant types a **free final price**; more than `{{MAX_DISCOUNT_PERCENT}}`% below the catalogue price needs **manager approval**; every change audited |
| 5 | Advance | Default `{{ADVANCE_PERCENT}}`%, consultant can adjust within `{{ADVANCE_MIN_PERCENT}}`–`{{ADVANCE_MAX_PERCENT}}`%; trips inside the balance window are paid in full in one link |
| 6 | Link validity | **7 days**; staff can resend a fresh link |
| 7 | Link messages | **Both**: Razorpay notify (SMS + email) and our branded message |
| 8 | Who sends links | Consultant on **own leads**; OPS_MANAGER and ADMIN on any |
| 9 | Refunds | FINANCE/ADMIN; above `{{REFUND_APPROVAL_LIMIT}}` a **second** FINANCE/ADMIN must approve |
| 10 | Booking visibility | Consultants see **only their own** bookings; managers, admin, finance, support see all |
| 11 | PDFs | **Add Chromium** to the backend image |
| 12 | Providers | **None ready yet**: build all channels behind the provider interface; each is skipped and logged until configured |
| 13 | Legal entity | **Truerize IQ Strategic Solutions Private Limited** everywhere, incl. invoices (`SUPPLIER_LEGAL_NAME`); real GSTIN and CIN still needed |
| 14 | PAN | **Consultant enters it** at "Confirm booking" for international packages (stored encrypted); self-checkout asks the customer |
| 15 | Content | **Clean all**: remove insurance wording from all packages (data migration) and the FAQ, hide `/insurance`, show itineraries as stored with no filler |

### Phase 1 checkpoint decisions

| Topic | Decision |
|---|---|
| Placeholders | I propose typical values; you approve each before go-live (CIN, GSTIN, founded year, support hours must come from you) |
| Legal wording added (48 h / 30 days grievance, 18+, hotel substitution, liability limit) | Keep; lawyer/CA reviews all policy pages before launch |
| Bus, cab, self-drive | Keep as they are (a module still being built; noted as a Razorpay-review risk) |
| Delivery channels | **Email (Amazon SES) + WhatsApp (Meta Cloud API)** in Phase 3; SMS later. Delivery policy now promises email and WhatsApp only. WhatsApp business-initiated (utility) messages are charged per message by Meta; needs a verified Meta Business account, a number and approved templates |

## 5b. Original questions (kept for reference)

1. **Status mapping (2.1):** OK to map the brief's statuses onto the existing booking statuses plus a derived `stage`, instead of a second status field?
2. **Self-serve checkout for packages:** the code already lets a customer pick a departure and pay online through cart/checkout. For the first release, should packages be **consultant + Payment Link only**, with the cart, checkout and package "Book" widget hidden behind the flag? Recommended: yes.
3. **Quote link vs Payment Link:** today a consultant's quote goes out as a `/q/` link that leads to checkout. Should Payment Links replace that for packages, with the quote page kept for viewing only?
4. **Other categories:**
   - Hotels show **Duffel Stays test** prices too. Make hotels enquiry-only as well?
   - Our own stays (`/stays`) and bus, cab and self-drive: enquiry-only too?
5. **Advance rule:**
   - Is `{{ADVANCE_PERCENT}}` fixed, or can a consultant change it per booking (within a min/max)?
   - For trips starting within `{{BALANCE_DUE_DAYS}}` days, is full payment taken in one link?
6. **Inclusions:** keep the simple lists, or group them by type (hotels, meals, transfers, sightseeing)? Grouping needs a small schema change and re-entry of content.
7. **Link details:**
   - How long should a payment link stay valid?
   - Allow partial payment on a link? (Recommended: no.)
   - Should Razorpay's own SMS/email for the link stay on alongside ours?
8. **Roles:**
   - Who may confirm a booking and send links? (Proposed: CONSULTANT on their own leads, plus OPS_MANAGER and ADMIN.)
   - Who may refund? (Proposed: FINANCE and ADMIN, as today.)
   - Any refund amount that needs a second approver?
9. **PDFs:** add Chromium to the backend Docker image (about 300 MB, uses the existing renderer)? The alternative is a lighter PDF library, which means rewriting the templates.
10. **Providers:**
    - Confirm email = Amazon SES.
    - Which SMS gateway, with its DLT entity ID and approved template IDs?
    - Is a WhatsApp Business (Cloud API) number with approved templates available?
11. **Business facts already on the site:** confirm these match the Razorpay KYC exactly, or replace them:
    - legal name "Truerize IQ Strategic Solutions Private Limited";
    - registered address "No. 40, 6th Sector, 12th Main, Near BDA Complex, HSR Layout, Bengaluru 560102";
    - corporate address (Electronic City);
    - phone +91 9742810053;
    - email anytymfly@gmail.com.
12. **PAN:** required for every international booking, entered by the consultant at "Confirm booking", or by the customer later?
13. **Commits:** one commit per phase on `twofly` after each ⛔ approval. Should this Phase 0 docs commit be made now?

## 6. Placeholders needed

| Placeholder | Used in |
|---|---|
| `{{LEGAL_ENTITY_NAME}}` | footer, About, T&C, Contact, invoices (prefilled from `lib/site.ts` if confirmed) |
| `{{REGISTERED_ADDRESS}}`, `{{CIN}}`, `{{GSTIN}}` | Contact, About, T&C, invoices |
| `{{SUPPORT_HOURS}}`, `{{SUPPORT_PHONE}}`, `{{SUPPORT_EMAIL}}` | Contact, Shipping policy |
| `{{GRIEVANCE_OFFICER_NAME}}`, `{{GRIEVANCE_OFFICER_EMAIL}}`, `{{GRIEVANCE_OFFICER_PHONE}}` | Contact, T&C, Privacy |
| `{{FOUNDED_YEAR}}` | About |
| `{{ADVANCE_PERCENT}}`, `{{BALANCE_DUE_DAYS}}` | package pages, Pricing, Refund policy (config) |
| `{{ADVANCE_MIN_PERCENT}}`, `{{ADVANCE_MAX_PERCENT}}` | consultant advance range |
| `{{MAX_DISCOUNT_PERCENT}}` | custom price below catalogue that needs manager approval |
| `{{REFUND_APPROVAL_LIMIT}}` | refunds above this need a second approver |
| `{{TCS_RULES}}` | Pricing, international bookings (finance settings) |
| `{{CANCELLATION_SLABS}}`, `{{REFUND_DAYS}}` | Cancellation & Refund |
| `{{CONFIRMATION_SLA_HOURS}}`, `{{DOCS_SLA_DAYS}}`, `{{RESEND_SLA_HOURS}}` | Shipping / Delivery |
| `{{DOCS_ALERT_DAYS}}` | staff alert job |
| `{{JURISDICTION}}` | T&C |
| `{{DATA_RETENTION_PERIOD}}` | Privacy |
| `{{EMAIL_PROVIDER}}`, `{{SMS_PROVIDER}}`, `{{WHATSAPP_PROVIDER}}` | notifications config |
| `{{EMERGENCY_CONTACT}}` | pre-trip reminder |
