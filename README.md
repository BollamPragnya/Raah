# AnytymFly V1

Travel, holidays, events and club membership booking platform.

**Domains:** Flight · Hotel · Cruise · Holidays · Events · Club Membership

## Architecture

- 3-tier, API-first
- NestJS modular monolith (no microservices in V1)
- PostgreSQL is the source of truth; Redis for cache, holds and queues (optional in local development)
- External suppliers, payment gateways and notification providers sit behind adapter interfaces

## Tech Stack

| Layer | Technology |
|---|---|
| Customer web | Next.js, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form, Zod |
| Admin + operations portal | Next.js, TypeScript, Tailwind CSS, shadcn/ui |
| Backend | Node.js, NestJS, TypeScript, Prisma |
| Database | PostgreSQL |
| Cache / queues | Redis, BullMQ |
| Storage | Amazon S3 (signed URLs for private files) |
| Secrets | AWS Secrets Manager |

## Project Structure

```text
anytymfly/
├── apps/
│   ├── customer-web/     Next.js storefront (browse, book, pay, trips, account, visa, chat)
│   ├── admin-portal/     Next.js admin + operations portal (one app, menu filtered by role)
├── backend/              NestJS API + workers + Prisma
├── docs/                 SRS, architecture notes, diagrams, implementation status
└── scripts/              dev, setup, seed helpers
```

### Backend (`backend/src`)

A NestJS modular monolith. Each module has `presentation/ application/ domain/ infrastructure/` and an `index.ts`
that is the only file other modules may import (enforced by `src/architecture.spec.ts`).

```text
common/     cross-cutting: auth, rate-limit, idempotency, outbox + events, queue, cache, crypto, audit,
            errors (RFC 9457), observability, resilience (timeout/retry/breaker/bulkhead), storage, money
modules/    identity  catalogue  inventory  offers  pricing  supplier-adapters  fraud  booking  payments
            notifications  invoicing  crm  partner-lite  visa  wallet  addons  reviews  support
            reporting  customiser  search  analytics  comms  ai-copilot
```

### Web apps (`apps/customer-web`, `apps/admin-portal`)

Next.js 16 (App Router), Tailwind CSS 4, TanStack Query. Browser code never talks to the API directly and never sees a token:
sign-in goes through route handlers that keep the access and refresh tokens in httpOnly cookies, and a same-origin proxy
(`/api/bff/*`) adds the bearer token and refreshes it once on a 401. Public catalogue pages are server-rendered and refreshed
the moment content is published (the API calls `/api/revalidate`).

```text
customer-web/src/app      pages: search, packages, stays, flights, hotels, checkout, trips, account, visa, offers,
                          CMS pages and redirects (catch-all), quote and partner links
admin-portal/src/app      (portal)/ dashboard, bookings, leads (+ AI reply assistant, quote builder), inbox, support, visa,
                          catalogue editor, offers, pricing, payments, wallet, reports, staff, flags ... (see the menu)
```

Status, assumptions and what is not live-tested: [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md).

## Booking Lifecycle

Search → Availability → Selection → Traveler details → Price revalidation → Temporary hold → Payment order → Payment → Payment webhook → Supplier confirmation → Booking confirmation → Ticket/Voucher → Notification

## Development Rules

- APIs live under `/api/v1/`; controllers stay thin, business logic in application/domain services
- Use DTOs for request/response; never expose Prisma models directly
- Use Prisma transactions for booking and payment flows
- Idempotency keys on booking and payment endpoints
- Verify payments server-side via gateway webhooks, never trust the frontend
- Never hard-code or commit secrets; never store card details
- No Kafka and no microservices in V1


## Getting Started

### 1. Environment files

Copy each `.env.example` to `.env` (already done in this repo):

```bash
cp backend/.env.example backend/.env
cp apps/customer-web/.env.example apps/customer-web/.env
cp apps/admin-portal/.env.example apps/admin-portal/.env
```

### 2. Install dependencies (once)

```bash
cd backend && npm install
cd apps/customer-web && npm install
cd apps/admin-portal && npm install
```

### 3. Try everything locally with no Redis and no Docker (demo mode)

The demo API is the real application with in-memory stand-ins for Redis and the queue, a mock payment gateway, and sample
data (3 destinations, packages, a stay, add-ons, a customisable package, a CMS page, offers, a visa type). One terminal each:

| Terminal | Command | URL |
|---|---|---|
| Database | `cd backend` then `npm run db:local` (leave running) | PostgreSQL on :54329 |
| API | `cd backend` then `npm run demo:api` (applies migrations, seeds, serves) | http://localhost:8000/api/v1 |
| Storefront | `cd apps/customer-web` then `npm run dev` | http://localhost:3000 |
| Admin portal | `cd apps/admin-portal` then `npm run dev` | http://localhost:3001 |

- Customers sign in with any mobile number; the one-time code is shown on screen in this mode. Payments are simulated.
- Staff: `admin@anytymfly.test` / `Admin#12345678` (admin) and `consultant@anytymfly.test` / `Consult#12345678`.
- The AI reply assistant answers 503 until `ANTHROPIC_API_KEY` is set in `backend/.env`.

### 4. Run the real stack

| Terminal | Command | URL |
|---|---|---|
| Backend | `cd backend` then `npm run dev` | http://localhost:8000/api/v1/health |
| Worker | `cd backend` then `npm run dev:worker` (only with Redis) | - |
| Customer web | `cd apps/customer-web` then `npm run dev` | http://localhost:3000 |
| Admin portal | `cd apps/admin-portal` then `npm run dev` | http://localhost:3001 |

The backend restarts automatically on file changes (`nest start --watch`). There is no route at `http://localhost:8000/`; use the `/api/v1/` prefix.

**Redis is optional locally.** With `REDIS_URL` unset in `backend/.env` (the default for development) the backend runs in local mode: the cache,
rate limits, queues and scheduled jobs live inside the API process, so there is no worker to start and nothing to install. Customers sign in with
any mobile number and the one-time code is shown on screen (and logged). It all resets when the API restarts, and live chat push (the realtime service)
is off. This is a real PostgreSQL database with your own data, unlike demo mode. Set `REDIS_URL=redis://localhost:6379` to use Redis, the worker
and the realtime service; staging and production refuse to start without it.

### Demo sign-in accounts

Local development and demo data only. Never reuse these credentials outside a local machine.

| Who | Where | Email | Password |
|---|---|---|---|
| Admin | Admin portal, http://localhost:3001/login | `admin@anytymfly.test` | `Admin#12345678` |
| Consultant | Admin portal, http://localhost:3001/login | `consultant@anytymfly.test` | `Consult#12345678` |
| Customer | Storefront, http://localhost:3000/login | any mobile number | one-time code shown on screen |

These staff accounts come from the demo seed (`npm run demo:api`). A database filled only by `npm run db:seed` may not have them.

### Other commands

```bash
# in each of apps/customer-web and apps/admin-portal
npm run build    # production build
npm run lint     # lint
```

### Backend database and tests

```bash
cd backend
npm run db:local                      # throw-away PostgreSQL on :54329 (no Docker), keep it running
npm run db:create                     # on your own PostgreSQL: creates the database named in DATABASE_URL if it is missing
npm run migrate                       # apply all migrations (local and production)
npm run seed                          # migrations + ALL seed data, safe to run again (npm run seed -- --list for steps)
npm run migrate:new                   # developers: create a new migration after editing schema.prisma
npm test                              # unit tests
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:54329/anytymfly?schema=public npm run test:int
npm run openapi:export                # writes backend/openapi/openapi.json
```

Redis is needed in staging and production, and for the separate worker and realtime processes. Local development, tests and demo mode use in-memory stand-ins.

### Seeding the first admin on a deployed database (Render)

Run from your own machine (Git Bash) against the database's **External** URL. Never commit real credentials.

```bash
cd backend
export DATABASE_URL='<External Database URL>?schema=public&sslmode=require'
npm run migrate

export SEED_ADMIN_EMAIL='admin@anytymfly.com'
export SEED_ADMIN_PASSWORD='<choose a strong password, 12+ characters>'
npm run db:seed   # admin only; use "npm run seed" for the full catalogue

unset DATABASE_URL SEED_ADMIN_EMAIL SEED_ADMIN_PASSWORD
```




# TASK: Implement a Centralized Automatic Pricing Engine for AnytymFly

Act as a senior full-stack engineer and travel-tech architect. Analyze my existing AnytymFly codebase and implement a production-ready, centralized pricing engine that automatically calculates customer-facing prices for all travel services.

## 1. Project Context

AnytymFly is a multi-service travel booking platform supporting:

- Flights
- Hotels
- Cruises
- Trains
- Buses
- Holiday packages
- Experiences and activities
- Cabs
- Self-drive car rentals
- Travel insurance

My application integrates third-party supplier APIs. These APIs return supplier prices, but AnytymFly needs to display its own calculated selling prices.

**Core requirement:** I must never manually modify the price of each individual flight, hotel, cruise, or other product. Pricing must be calculated automatically using configurable rules.

First inspect the existing repository, API integrations, database schema, backend architecture, authentication, payment workflow, and frontend. Reuse the current architecture and dependencies wherever possible. Do not create a separate application or unnecessarily rewrite working modules.

## 2. Centralized Pricing Architecture

Create a reusable backend Pricing Module.

Suggested architecture:

- PricingModule
- PricingService
- PricingRulesService
- PricingController
- Pricing validation DTOs
- Database models and migrations
- Admin pricing management UI
- Shared pricing utilities for supplier integrations

Adapt the names and structure to the existing project conventions.

Every supplier integration must use the centralized pricing service rather than implementing independent markup calculations.

## 3. Configurable Pricing Rules

Support these rule scopes:

1. Global default rule
2. Service-specific rule
3. Supplier-specific rule
4. Optional supplier-and-service-specific override
5. Optional promotional or customer-segment rules, only where compatible with the existing business requirements

Support these pricing methods:

- Percentage markup
- Fixed amount markup
- Percentage plus fixed amount
- Zero markup
- Supplier-commission-aware pricing

Example initial configuration only; make every value editable by an authorized admin:

| Service | Example markup |
|---|---:|
| Flights | 3% |
| Hotels | 10% |
| Cruises | 7% |
| Trains | 3% |
| Buses | 5% |
| Holiday packages | 12% |
| Experiences | 10% |
| Cabs | 5% |
| Self-drive | 8% |
| Travel insurance | Use supplier-approved commission or pricing rules |

Do not hardcode these rates throughout the application. Store rules in the database.

Treat these rates as configurable examples, not automatically valid commercial terms. Respect supplier contracts, fare rules, commission agreements, and applicable laws.

## 4. Rule Priority and Fallback

Implement a deterministic rule resolution system.

Use this priority:

1. Applicable supplier + service override
2. Supplier-specific override
3. Service-specific default
4. Global default

If a more specific rule is missing or inactive, fall back to the next applicable rule.

Support rule activation/deactivation, effective start and end dates, and validation to prevent overlapping or ambiguous rules.

Never allow an inactive or expired rule to be applied accidentally.

Provide an explicit policy for missing rules. Do not silently apply an arbitrary markup or return misleading prices. If no applicable rule exists, use a clearly defined safe fallback, such as zero markup only when explicitly configured; otherwise flag the quote for configuration.

## 5. Pricing Calculation

Implement a single reusable pricing calculation function.

Conceptually:

selling_price =
supplier_base_price
+ applicable_markup
+ applicable_customer_fees
+ applicable_taxes_not_already_included

For percentage markup:

markup_amount = supplier_base_price × markup_percentage / 100

For percentage plus fixed markup:

markup_amount =
supplier_base_price × markup_percentage / 100
+ fixed_markup_amount

Calculate the final price using decimal-safe monetary arithmetic. Do not use JavaScript floating-point arithmetic for financial calculations.

Handle:
- Supplier currency
- Customer display currency
- Currency conversion and exchange-rate timestamps
- Decimal precision and currency-specific rounding
- Taxes included in supplier fares
- Taxes excluded from supplier fares
- Supplier fees and mandatory charges
- Customer service fees
- Supplier commissions and commission already included in the quoted fare
- Per-person, per-room, per-night, per-vehicle, or per-booking pricing units where relevant

Do not double-count taxes, supplier fees, or commissions. Clearly distinguish markup from commission, revenue, and profit.

Currency conversion must happen using a defined and consistent sequence. Apply markup to the correct monetary base according to the supplier agreement and configured pricing policy.

Store the original supplier currency and amount separately from the customer currency and amount.

## 6. Example Expected Behavior

Assume the supplier returns a hotel price of ₹5,000 and the applicable markup is 10%.

Supplier price: ₹5,000
Markup: ₹500
Customer selling price: ₹5,500

If the supplier returns a hotel price of ₹2,000 under the same rule:

Supplier price: ₹2,000
Markup: ₹200
Customer selling price: ₹2,200

If the admin changes the hotel markup from 10% to 12%, the next eligible quote should use 12% automatically. Existing confirmed bookings must not be repriced.

Apply the same process to all products, regardless of how many products the APIs return.

## 7. Supplier API Integration

Trace every existing supplier API integration and identify where prices enter the system.

For every integration:

1. Preserve the original supplier price and currency.
2. Normalize the supplier response into the existing internal product or quote model.
3. Identify the supplier, service type, pricing unit, taxes, fees, and commission information.
4. Resolve the applicable pricing rule.
5. Calculate the selling price through the shared PricingService.
6. Return a consistent price breakdown to the frontend.
7. Preserve supplier identifiers and quote references required for booking.

Do not modify supplier-owned values or send the marked-up price back to the supplier as though it were the supplier's own fare.

Where a supplier requires a separate booking-price validation, follow its documented API workflow.

If an API does not expose enough information to calculate a reliable final price, handle that limitation explicitly rather than inventing missing charges.

## 8. Admin Pricing Management UI

Implement a professional Pricing Management page that matches the existing AnytymFly design system.

Include:

- Pricing rules dashboard
- Global default markup
- Service-specific pricing settings
- Supplier-specific overrides
- Percentage, fixed, and combined pricing methods
- Active/inactive status
- Effective dates
- Search, filtering, and pagination if appropriate
- Create, edit, activate, deactivate, and view-rule actions
- Audit history showing who changed a rule, when, and what changed
- Preview calculator
- Validation and confirmation messages
- Permission checks for pricing administration

The admin must be able to change the markup for all hotels or all cruises through one rule instead of updating each product.

Show an illustrative preview such as:

Supplier price: ₹10,000
Markup: 5%
Service fee: ₹100
Customer price before additional taxes: ₹10,600

Make it clear that preview values are examples and are not guaranteed live quotes.

Do not expose internal supplier costs, commissions, or confidential margins to ordinary customers.

## 9. Customer-Facing Price Breakdown

Return structured price information from the backend, including appropriate fields such as:

- Supplier price
- Supplier currency
- Customer currency
- Exchange rate and timestamp, when applicable
- Markup amount
- Customer service fees
- Taxes and mandatory charges
- Total payable price
- Price validity or quote expiry, when supported
- Pricing rule identifier/version for auditing
- Supplier quote/reference identifier

Expose only fields appropriate to the customer. Keep internal cost and margin information restricted to authorized admin endpoints.

Display a transparent total price on the frontend. Clearly explain applicable fees and taxes. Do not hide mandatory charges until the final payment step.

## 10. Checkout and Price Revalidation

Implement a secure quote lifecycle.

1. Customer searches for a product.
2. Supplier API returns a price.
3. Backend calculates the customer selling price.
4. Backend creates a quote snapshot with the pricing rule version and expiry.
5. Customer selects a product.
6. Immediately before payment, revalidate availability and price with the supplier when supported.
7. Recalculate the selling price according to the applicable pricing policy.
8. If the total changes, show the new total and require customer acceptance.
9. Charge only the accepted amount.
10. Complete the booking and payment workflow using the supplier's required sequence.
11. Persist the final confirmed supplier price, customer price, fees, taxes, currency, and booking reference.

Never trust a price, markup, total, or currency submitted by the frontend. The backend must calculate and validate the amount independently.

Prevent expired-quote usage, duplicate payment attempts, unauthorized quote modification, and inconsistent booking/payment states.

Use idempotency where supported. Follow the existing payment gateway's verified-payment and booking-confirmation requirements.

Do not assume every supplier supports a fare hold or instant booking. Use the capabilities of the actual integration.

## 11. Database Design

Inspect the existing ORM and database first. Reuse existing models where appropriate.

Create or adapt models for:

- PricingRule
- PricingRuleVersion or equivalent audit snapshot
- PriceQuote
- PriceBreakdown
- PricingAuditLog

Use the project's existing ORM, such as Prisma if already configured.

Store monetary values using appropriate decimal types. Include timestamps, currency codes, rule status, supplier identifiers, service type, effective dates, and necessary indexes.

Persist immutable pricing snapshots for quotes and confirmed bookings. Updating a rule must not change a completed booking or an already issued invoice.

Create safe database migrations and appropriate seed data for the illustrative default rules. Do not overwrite production configuration during seeding.

## 12. Security and Authorization

- Only authorized administrators can modify pricing rules.
- Validate all inputs on the backend.
- Prevent customers from overriding markup or selling prices.
- Do not expose supplier API credentials or confidential margins.
- Keep an audit trail for all pricing changes.
- Avoid logging sensitive passenger and payment information.
- Follow the application's existing authentication and role-based authorization model.

## 13. Testing

Add automated tests for:

- Percentage markup
- Fixed markup
- Combined markup
- Zero markup
- Rule priority and fallback
- Missing or expired rules
- Different currencies and rounding
- Included and excluded taxes
- Supplier commissions
- Supplier-specific overrides
- Quote expiry
- Supplier price changes
- Customer acceptance of revised prices
- Unauthorized pricing modifications
- Concurrent requests
- Existing bookings remaining unchanged after rule updates

Include unit tests, integration tests, and API tests using the project's existing test framework.

## 14. Implementation Instructions

Work directly in the existing codebase.

Follow this order:

1. Inspect the repository and report the current architecture.
2. Locate every supplier integration and existing price calculation.
3. Identify the required database and API changes.
4. Implement the centralized pricing service.
5. Add the database models and migrations.
6. Integrate pricing with all supported services.
7. Implement the admin pricing UI.
8. Integrate quote snapshots and checkout revalidation.
9. Add automated tests.
10. Run relevant tests, type checks, and build commands.
11. Fix regressions introduced by your changes.
12. Provide a summary of modified files, migrations, API endpoints, configuration, test results, and any remaining integration limitations.

Do not stop after providing a plan or sample code. Implement the changes in the existing repository wherever the available environment permits.

Do not fabricate supplier API capabilities, test results, successful bookings, or payment confirmations. If credentials, sandbox access, or supplier documentation are unavailable, complete the supported implementation and clearly identify what remains to be verified.

## Final Acceptance Criteria

The implementation is complete when:

- Every supported travel service uses the same centralized pricing engine.
- Pricing rules are configurable without code changes.
- New supplier products receive prices automatically.
- Admins never need to update individual product prices.
- Supplier and customer amounts are tracked separately.
- Currency conversion, taxes, fees, and commissions are handled without double-counting.
- Checkout validates the current supplier price.
- Customers explicitly accept price increases.
- Confirmed bookings preserve their original financial records.
- Pricing changes are authorized and audited.
- Relevant tests and builds pass.

Prioritize correctness, financial accuracy, security, maintainability, and compatibility with the existing AnytymFly application.



# Implement Admin-Controlled Automatic Pricing Configuration in AnytymFly

Modify my existing AnytymFly application to implement a centralized, admin-controlled pricing configuration system.

## 1. Admin Panel — Pricing Configuration

Add a new menu item in the existing Admin Dashboard:

**Settings → Pricing Configuration**

The Super Admin must be able to configure the markup percentage for each travel service.

Create a professional UI consistent with the existing AnytymFly Admin Panel.

Display the following configuration options:

| Travel Service | Pricing Configuration |
|---|---|
| Flights | Enable/disable markup and configure percentage |
| Hotels | Enable/disable markup and configure percentage |
| Cruises | Enable/disable markup and configure percentage |
| Trains | Enable/disable markup and configure percentage |
| Buses | Enable/disable markup and configure percentage |
| Holiday Packages | Enable/disable markup and configure percentage |
| Experiences | Enable/disable markup and configure percentage |
| Cabs | Enable/disable markup and configure percentage |
| Self-Drive | Enable/disable markup and configure percentage |
| Travel Insurance | Configure supplier-approved pricing or commission rules |

These services must be configurable independently. Do not hardcode the percentages.

For each service, provide:

- Service name and icon
- Markup enabled/disabled toggle
- Pricing method: Percentage or Fixed Amount
- Markup percentage input, such as 3%, 5%, 10%, or a custom percentage
- Fixed markup amount when the fixed pricing method is selected
- Save Configuration button
- Current configuration status
- Last updated timestamp
- Admin who last updated the configuration

Allow the Super Admin to configure different markup percentages for different services.

Example configuration:

- Flights: 3%
- Hotels: 10%
- Cruises: 7%
- Buses: 5%

These are examples only. The admin must decide the actual values.

## 2. Automatic Price Calculation

Whenever a supplier API returns a product price, the backend must automatically retrieve the applicable pricing configuration and calculate the customer-facing price.

Formula for percentage markup:

Markup Amount = Supplier Base Price × Markup Percentage / 100

Customer Price = Supplier Base Price + Markup Amount + Applicable Additional Fees and Taxes

Example:

Supplier flight price: ₹10,000

Admin-configured flight markup: 5%

Automatically calculated markup: ₹500

Customer-facing price before any additional applicable charges: ₹10,500

If the supplier returns a flight priced at ₹20,000, the system must automatically calculate ₹21,000 under the same rule.

The same rule must apply to every eligible flight returned by the supplier API.

Repeat this process for all supported services using their own configurations.

## 3. Global and Service-Specific Configuration

Support:

1. Global default markup percentage.
2. Service-specific markup percentages.
3. Optional supplier-specific overrides.

Rule priority:

Supplier + Service Override → Supplier Override → Service Configuration → Global Default.

When an admin updates a service percentage, the new configuration must automatically apply to subsequent eligible quotes for that service.

Do not require the admin to update individual flights, hotels, cruises, rooms, or packages.

## 4. Backend Implementation

Inspect the existing backend and implement a centralized PricingService using the existing framework, ORM, and database.

If the application already uses NestJS and Prisma with PostgreSQL, use those technologies rather than introducing a new stack.

Create or update the necessary database models to persist:

- Service type
- Markup method
- Markup percentage
- Fixed markup amount
- Enable/disable status
- Effective dates if needed
- Updated by
- Created and updated timestamps
- Supplier-specific overrides if supported

Create authenticated admin APIs to:

- Retrieve all pricing configurations
- Retrieve configuration for one service
- Create or update a configuration
- Enable or disable markup
- Validate markup values
- Retrieve configuration change history

Only authorized administrators may change pricing configuration.

The backend must calculate prices independently. Never trust a selling price or markup submitted by the frontend.

Use decimal-safe calculations for all financial values.

## 5. Supplier API Integration

Integrate the centralized PricingService into the existing supplier API response-processing flows.

Every eligible product must be priced automatically before its final customer-facing price is returned.

Preserve the original supplier price and currency separately.

Handle supplier commissions, taxes already included in the fare, additional fees, and currency conversion correctly. Avoid applying markup twice when the supplier price already includes an agreed commission or when a supplier contract prohibits additional markup.

For APIs that do not permit markups, use their permitted commission or fee model instead.

## 6. Frontend Price Display

Display the calculated selling price consistently across:

- Search results
- Flight details
- Hotel details and room selections
- Cruise listings and sailing details
- Other supported service pages
- Checkout and booking review

Ordinary customers must see the applicable final price and required price breakdown, but must not see confidential supplier costs or internal margins.

## 7. Checkout Price Validation

Before payment:

1. Revalidate supplier price and availability where supported.
2. Recalculate the customer price according to the applicable pricing policy.
3. If the price has changed, display the updated total.
4. Require customer acceptance of the new price.
5. Charge only the accepted amount.
6. Preserve the financial snapshot for the confirmed booking.

Changing the admin configuration must never modify previously confirmed bookings or issued invoices.

## 8. Admin Experience and Validation

The pricing page must be responsive and easy to use.

Include a preview calculator that lets the admin enter a sample supplier price and immediately see the markup amount and final selling price.

Validate percentages and fixed amounts. Prevent invalid, negative, or unintended configurations.

Record an audit log of pricing configuration changes.

Use the existing authentication, authorization, UI components, and styling conventions.

## 9. Deliverables

Implement the functionality in the existing codebase rather than creating a standalone demo.

Inspect the current architecture first, then implement the database migrations, backend services, API endpoints, admin UI, supplier integration, checkout validation, and tests.

Finally, report all changed files, migration instructions, endpoints, and test results.

The main acceptance criterion is that the Super Admin configures each service's markup once, and AnytymFly automatically calculates the selling price for every applicable product returned by the supplier APIs. No manual product-by-product price updates should be required.





These are the demo API logins (they only exist in the demo database, set by npm run demo:api):

Admin	admin@anytymfly.test	Admin#12345678
Finance	finance@anytymfly.test	Finance#12345678
Consultant	consultant@anytymfly.test	Consult#12345678


## B2B: franchise and white-label businesses

AnytymFly also runs as a multi-tenant platform: **franchise** businesses (AnytymFly brand) and **white-label** businesses (own brand, subdomain or custom domain) sell through the shared booking engine, with their own CRM, team, branches, wallet, commissions and subscription, managed from the unified admin portal (`/business/*` for them, the "Partners" group for AnytymFly staff).
