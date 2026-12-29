# Razorpay payments and booking delivery

How online payments, consultant payment links, booking documents and customer messages work, and how to set them up, test them and go live.

Background: [00-codebase-map.md](00-codebase-map.md), [01-gap-analysis.md](01-gap-analysis.md) and [02-implementation-plan.md](02-implementation-plan.md).

## 1. What is switched on

| Category | Online payment | Notes |
|---|---|---|
| Packages, experiences, catalogue cruises | Yes | Website checkout, or a consultant's Razorpay Payment Link |
| Flights, hotels, cruise sailings | No (enquiry only) | No prices or "Book"; customers request a call back |
| Insurance | Not sold or mentioned | `INSURANCE_ENABLED=false` |
| Bus, cab, self-drive | Unchanged ("coming soon") | |

Categories are controlled by `PAYMENT_ENABLED_CATEGORIES`. Any category not listed is enquiry-only.

## 2. Flow of a consultant booking

1. **Confirm booking.** A consultant (own leads) or a manager confirms a booking from a lead: Admin → Leads → *Confirm booking*. Enter:
   - the price (GST included);
   - the advance, which must sit between `ADVANCE_MIN_PERCENT` and `ADVANCE_MAX_PERCENT`;
   - the PAN for international trips, which adds TCS.

   A price more than `MAX_DISCOUNT_PERCENT` below the catalogue price waits for a manager's approval before any link can be sent.
2. **Advance link.** A Razorpay Payment Link for the advance is sent. It is valid for `PAYMENT_LINK_EXPIRY_DAYS` (7). Razorpay sends it by SMS and email, and we also send it by WhatsApp. Only one link per booking is open at a time; sending a new link cancels the old one.
3. **Advance paid.** On `payment_link.paid`:
   - the booking is confirmed;
   - the confirmation and receipt PDFs are generated;
   - the customer gets them by email (attached) and WhatsApp (document).

   Stage: **ADVANCE_PAID**.
4. **Balance link.** Staff send the balance link, or the daily balance-reminder job creates it automatically before the due date (`BALANCE_DUE_DAYS_BEFORE_TRIP`).
5. **Fully paid.** Receipt, plus the GST invoice. Stage: **FULLY_PAID**.
6. **Documents.** Staff upload the vouchers and tickets. The checklist depends on category:
   - packages: hotel voucher;
   - experiences: activity voucher;
   - cruises: ticket.

   *Send documents to customer* unlocks only when the booking is fully paid and the checklist is complete. It sends the itinerary PDF and uploads by email and WhatsApp. Stage: **DOCS_SENT**.
7. **Pre-trip reminder** with the emergency number (`SUPPORT_PHONE`), the day before travel.

**Cancellation.** A cancellation note PDF is generated and sent. Refunds above `REFUND_APPROVAL_LIMIT_PAISE` (₹50,000) need a second finance/admin approver before they reach Razorpay.

**Where staff see it.** The booking page in Admin shows two panels:
- **Payments:** stage, links, history, send/cancel link.
- **Travel documents:** checklist, uploads, send button, and the full message log, which is the delivery proof for disputes.

**Where the customer sees it.** *My Bookings* shows payments, the open pay link and their documents. Final documents appear only once the booking is fully paid and sent. Customers can only open their own bookings, via short-lived signed URLs.

**Never twice.** Webhooks are stored once per Razorpay event id (`webhook_inbox`). Each message is logged once per (booking, event, channel). A redelivered webhook or a double click never charges, confirms or messages twice.

## 3. Environment variables

All are listed in [backend/.env.example](../../backend/.env.example). Secrets go in AWS Secrets Manager (`AWS_SECRETS_ID`) in staging and production, never in files.

### Razorpay

| Variable | Value |
|---|---|
| `PAYMENT_PRIMARY_GATEWAY` | `razorpay` (`mock` for local development) |
| `RAZORPAY_KEY_ID` | `rzp_test_...` for testing, `rzp_live_...` for live |
| `RAZORPAY_KEY_SECRET` | the key secret shown once when the key is generated |
| `RAZORPAY_WEBHOOK_SECRET` | the secret you type into the webhook form; it must differ from the key secret |
| `PAYMENT_ENABLED_CATEGORIES` | `packages,experiences,cruises` |
| `PAYMENT_LINK_EXPIRY_DAYS` | `7` |
| `ADVANCE_MIN_PERCENT` / `ADVANCE_MAX_PERCENT` | `10` / `50` |
| `MAX_DISCOUNT_PERCENT` | `10` |
| `REFUND_APPROVAL_LIMIT_PAISE` | `5000000` (₹50,000) |
| `TCS_LOW_BPS` / `TCS_HIGH_BPS` / `TCS_THRESHOLD_PAISE` | `200` / `2000` / `100000000` (2%, 20% above ₹10 lakh). Finance can override these in Admin → Finance settings. |
| `GST_PACKAGE_BPS` | `500`; used only when finance has set no GST rate for the product |

### Company details (printed on PDFs and invoices)

| Variable | Value |
|---|---|
| `SUPPLIER_LEGAL_NAME` | `Truerize IQ Strategic Solutions Private Limited`; must match the Razorpay KYC |
| `SUPPLIER_ADDRESS` | `No. 40, 6th Sector, 12th Main, Near BDA Complex, HSR Layout, Bengaluru, Karnataka 560102` |
| `SUPPLIER_GSTIN` | `29AAMCT0994K1ZJ` (also the default) |
| `SUPPLIER_STATE_CODE` | `29` (Karnataka) |
| `SUPPORT_PHONE` | `+91 9742810053` |
| `DOCS_ALERT_DAYS` | `5`: staff get a task when a trip this close has no documents sent |

> Existing `.env` files override these defaults. If your PDFs still show "AnytymFly Travels Private Limited", update `SUPPLIER_LEGAL_NAME`, `SUPPLIER_ADDRESS` and `SUPPLIER_GSTIN` in that environment.

### Messages

| Variable | Value |
|---|---|
| `EMAIL_PROVIDER` | `ses` (`log` = write to the log only) |
| `EMAIL_FROM` | a verified SES sender, e.g. `bookings@<your domain>` |
| `SES_CONFIGURATION_SET` | the configuration set that publishes delivery/bounce events to SNS (`SNS_TOPIC_ARNS`) |
| `WHATSAPP_PROVIDER` | `cloud` (`log` = log only) |
| `WHATSAPP_PHONE_NUMBER_ID` | from Meta → WhatsApp → API setup |
| `WHATSAPP_API_TOKEN` | a permanent System User token with `whatsapp_business_messaging` |
| `WHATSAPP_APP_SECRET` | Meta app secret, used to check delivery-status webhooks |
| `WHATSAPP_VERIFY_TOKEN` | any random string; enter the same one in Meta's webhook form |
| `SMS_PROVIDER` | `log` for now (SMS comes later and needs DLT templates) |

A channel whose provider is not configured is **not** silently dropped. The message is logged as *Not sent (channel not set up)* on the booking, so you can see exactly what would have gone out.

### PDFs

| Variable | Value |
|---|---|
| `CHROMIUM_EXECUTABLE_PATH` | Set by the Docker image (`/usr/bin/chromium`). For local runs, point it at Chrome, e.g. `C:/Program Files/Google/Chrome/Application/chrome.exe`. Do not set it to an empty value: that turns PDFs off. |

## 4. Setting up Razorpay (test mode)

1. Razorpay Dashboard → switch to **Test Mode**.
2. **Account & Settings → API Keys → Generate Test Key.** Put the key id and secret in `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
3. **Account & Settings → Webhooks → Add New Webhook.**
   - URL: `https://<api host>/api/v1/webhooks/razorpay`
   - Secret: a new random string. Put it in `RAZORPAY_WEBHOOK_SECRET`.
   - Active events: `payment.captured`, `payment.failed`, `payment_link.paid`, `refund.processed`, `refund.failed`.
4. Set `PAYMENT_PRIMARY_GATEWAY=razorpay` and restart the API and worker.
5. `GET /api/v1/admin/payments/gateways` (finance or admin sign-in) should list Razorpay as primary, with its own webhook secret.
6. Test:
   - confirm a booking from a lead with a real phone and email you control;
   - open the link and pay with a [Razorpay test card or UPI id](https://razorpay.com/docs/payments/payments/test-card-details/), e.g. UPI `success@razorpay`;
   - check that the stage moves to *Advance paid*, the confirmation PDF appears in Travel documents, and the message log shows the email and WhatsApp.
   - Razorpay → Webhooks → *Resend* an event: nothing changes a second time.

Locally, without Razorpay, keep `PAYMENT_PRIMARY_GATEWAY=mock`. The mock gateway creates `https://rzp.mock/...` links, and `POST /api/v1/payments/dev/pay-link {orderId}` (development only) pays one through the same webhook path.

## 5. Setting up email and WhatsApp

**Amazon SES**
1. Verify the sending domain (DKIM) in `ap-south-1`.
2. Request production access, so you can send to any address.
3. Create a configuration set with an SNS destination for Delivery, Bounce and Complaint, and subscribe `https://<api host>/api/v1/webhooks/ses`.
4. Set `EMAIL_PROVIDER=ses`, `EMAIL_FROM` and `SES_CONFIGURATION_SET`.

**WhatsApp Cloud API**
1. Create a Meta Business account with the business email, then a WhatsApp Business account and phone number.
2. Create a System User with a permanent token. Set `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_API_TOKEN`.
3. Webhook: `https://<api host>/api/v1/webhooks/whatsapp` with your `WHATSAPP_VERIFY_TOKEN`; subscribe to `messages`. Set `WHATSAPP_APP_SECRET`.
4. Submit the templates below (category **Utility**, language **English**) and wait for approval. Then set `WHATSAPP_PROVIDER=cloud`.

### WhatsApp templates to submit

The template name must be exactly as shown. The app sends the parameters in this order. Templates marked **Document** need a *Document* header; the app attaches the PDF there.

| Name | Header | Body |
|---|---|---|
| `payment_link` | none | Hi {{1}}, please pay the {{2}} of INR {{3}} for your AnytymFly booking {{4}} ({{5}}): {{6}} (valid until {{7}}). |
| `booking_advance_paid` | Document | Hi {{1}}, your AnytymFly booking {{2}} ({{3}}) is confirmed. Advance received: INR {{4}}. Balance due: INR {{5}}. Your confirmation is attached. |
| `booking_fully_paid` | Document | Hi {{1}}, booking {{2}} ({{3}}) is fully paid: thank you. Payment received: INR {{4}}. Your receipt is attached. |
| `booking_documents` | Document | Hi {{1}}, your travel documents for AnytymFly booking {{2}} ({{3}}) are ready: itinerary attached; all vouchers are in your email and in My Bookings. Trip starts {{4}}. |
| `booking_cancellation_note` | Document | Hi {{1}}, AnytymFly booking {{2}} ({{3}}) is cancelled. Refund of INR {{4}} will reach your original payment method within 10 working days. Cancellation note attached. |
| `booking_trip_reminder` | none | Hi {{1}}, your trip {{2}} (AnytymFly booking {{3}}) starts on {{4}}. Carry your photo ID and vouchers. Need help on the way? Call {{5}}. |
| `payment_balance_due` | none | Balance of INR {{1}} for booking {{2}} is due on {{3}}. |
| `booking_cancelled` | none | Booking {{1}} is cancelled. Refund: {{2}} within 10 working days. |

If you edit a template's wording in Admin → Message templates, submit the same change to Meta. The variables must stay in the same order.

> Message templates are installed once and never overwritten. On a database created before this change, edit `booking.cancelled` (email, SMS, WhatsApp) in Admin → Message templates: it still says "5-7 working days" where the policy says 10.

## 6. Switching to live keys

1. Complete Razorpay KYC for **Truerize IQ Strategic Solutions Private Limited**. The legal name, address and GSTIN in the env must match it.
2. Fill in the remaining placeholders (section 8) and get the policy pages reviewed by your lawyer. Razorpay checks these pages during activation.
3. In **Live Mode**:
   - generate a live key;
   - add the webhook again with the same URL and events and a **new** secret.
4. In production secrets set `RAZORPAY_KEY_ID=rzp_live_...`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. The API refuses to start with a live key that has no webhook secret, or whose webhook secret equals the key secret.
5. Restart the API and worker. Make a small real payment on a test booking, check the webhook, PDFs and messages, then refund it from the booking page.

## 7. Enabling flights, hotels or cruise sailings later

These stay enquiry-only until the production supplier APIs are connected and tested.
1. Connect the production supplier keys (`DUFFEL_API_KEY`, `HOTELBEDS_*`, `CRUISE_API_KEY`) and test search → book → ticket end to end in staging.
2. Add the category to `PAYMENT_ENABLED_CATEGORIES`, e.g. `packages,experiences,cruises,flights`. Possible values: `packages`, `experiences`, `cruises`, `cruise-sailings`, `flights`, `hotels`.
3. Restart the API, then redeploy the website (it reads `GET /api/v1/config/commerce`). Prices and *Book* buttons appear for that category, and the cart accepts it.

Nothing else needs to change: checkout, webhooks, refunds and invoices are shared by every category.

## 8. Placeholders and values to confirm

Shown on the website exactly as written until replaced. `cd apps/customer-web && npm run check:placeholders` lists what is left.

| Placeholder | Where | Status |
|---|---|---|
| CIN | `apps/customer-web/src/lib/legal.ts` (Contact, About, T&C) | Filled: U70200KA2025PTC205716 |
| GSTIN | `lib/legal.ts`; also `SUPPLIER_GSTIN` in the backend env | Filled: 29AAMCT0994K1ZJ |
| Founded year | `lib/legal.ts` (About) | Filled: 2025 |

Values filled from your answers that someone should confirm:

| Value | Where | Confirm with |
|---|---|---|
| Cancellation slabs (25% / 50% / 75% / 100%), refund in 10 working days | `lib/legal.ts`, templates | lawyer |
| Confirmation 24 h, documents 3 days, re-send 24 h | `lib/legal.ts` (Shipping & Delivery) | operations |
| Grievance officers, jurisdiction Bengaluru, data kept 8 years | `lib/legal.ts` | lawyer |
| TCS 2% / 20% above ₹10 lakh; GST 5% on packages | env defaults; Admin → Finance settings | CA |
| Advance 10–50%, discount limit 10%, refund approval above ₹50,000 | env | management |

## 9. Tests

| What | Where |
|---|---|
| Signature check (valid, wrong secret, tampered body), `payment_link.paid` mapping, link create/cancel | `backend/src/modules/payments/infrastructure/razorpay.gateway.spec.ts` |
| Webhook delivered twice → one capture; live payment-link flow: advance → balance → fully paid; nothing left to collect; another customer gets 404 | `backend/src/e2e/payments-finance.int-spec.ts` (*Razorpay*) |
| Stage transitions | `backend/src/modules/payments/application/booking-stage.spec.ts` |
| One message per (booking, event, channel); unconfigured channel SKIPPED | `backend/src/modules/notifications/application/booking-notifier.service.spec.ts` |
| WhatsApp parameters formatted like the text | `backend/src/modules/notifications/domain/notifications.spec.ts` |
| Category gating | `backend/src/config/commerce.spec.ts` |

Run them:

```bash
cd backend
npm test                                    # unit
npm run db:local                            # throw-away PostgreSQL on :54329, in another terminal
NODE_OPTIONS=--max-old-space-size=8192 npm run test:int   # integration
```

The integration tests write to the local database, including throw-away staff users and tax rates. Use a scratch database, not one you keep demo data in.
