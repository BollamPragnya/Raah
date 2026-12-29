# AnytymFly: website design brief

## What it is

AnytymFly is an online travel booking platform for the Indian market. Customers can search, compare, customise, book and pay for trips in one place. They manage those trips afterwards, with a human travel consultant available throughout. Payments are in INR, taxes are shown up front, and sign-in is by mobile number with a one-time code.

## What it sells

Flights, hotels, cruises, holiday packages, experiences and events, and club membership. Holiday packages and stays are the core of the storefront. Flights and hotels come from live supplier search, with the fare re-checked before booking.

## Positioning

The current tagline is "Your next trip, priced honestly." The brand promises:

- all-in prices with taxes shown up front
- real seat availability
- a consultant a call away

The tone is trustworthy, clear and warm. It should not read as a cheap deals site or as a cold airline portal.

## Who uses it

- **Customers:** Indian leisure travellers, mostly on mobile. They are often booking for a family, and they like to speak to someone before paying.
- **Staff:** admins, sales consultants and support agents use a separate portal.

## Website (customer storefront)

| Area | What the UI needs to do |
|---|---|
| **Home** | A hero with one big search box ("Try Goa, Kerala backwaters, Rajasthan..."), popular destinations, top-rated holidays, and a "Request a callback" call to action. |
| **Search and destinations** | Filters, sorting, destination pages, and cards for packages, stays and experiences. |
| **Package page** | Day-by-day itinerary, a live all-in price, a date picker with seat availability, a waitlist, reviews, and a sticky mobile "Book" bar. |
| **Trip customiser** | The customer builds their own version of a package and sees the price update. |
| **Stay page** | Room types with pricing. |
| **Flights and hotels** | Supplier search results with a price re-check before booking. |
| **Checkout** | One page: travellers (saved travellers are offered), add-ons such as insurance, coupons, a choice of deposit or full payment, then payment and confirmation. |
| **My trips** | Booking list and booking detail with a status timeline, cancellation preview, voucher, invoices, insurance policy and a review form. |
| **Account** | Profile, saved travellers, wallet and gift cards, referral, billing details, and notification and privacy choices. |
| **Help** | Support tickets, live chat widget, visa help with secure document upload, and callback requests. |
| **Extras** | Offers and deals, a shareable consultant quote link, partner confirmation links, and editable content pages. |
| **Trust and compliance** | Reviews, a cookie and consent banner, and consent-gated analytics. |

## Staff portal (separate app, role-based menu)

It has a login with two-factor authentication and a dashboard. Menu items depend on the user's role. Sections are:

- bookings
- leads, with an AI reply assistant and a quote builder
- WhatsApp and chat inbox
- support queue with SLA timers
- visa applications
- catalogue editor, with draft and publish
- offers, pricing, payments and wallet
- reports
- staff management

This portal should look dense and efficient: tables, filters, status chips and side panels.

## Design direction

- **Look and feel:** modern, calm and premium-but-friendly. Large destination photography, generous white space, rounded cards, and clear price typography.
- **Starting palette** (already in the code, so it can be kept or replaced):
  - Primary teal `#0b6e86`
  - Accent coral-orange `#e4572e`, used for main actions
  - Warm off-white background `#fbfaf7`
  - Dark text `#14202b`
  - Status colours: green for success, amber for warning, red for error
  - A dark theme is also defined.
- **Mobile first.** Most traffic will be phones, so touch-friendly forms and a sticky booking bar are needed.
- **Price clarity.** Always show the total, the taxes, the deposit amount, and what is refundable.
- **Trust.** Show ratings, "seats left", secure-payment cues, and an easy route to talk to a consultant (callback, chat, WhatsApp).
- **Accessibility.** Labelled form fields, visible focus states, and good contrast.
- **Tech.** The site is built in Next.js with Tailwind CSS, so designs should map to reusable components: cards, buttons, form fields, filters, a stepper and badges.

## Build status

- The web storefront and the admin portal are built and working against a demo API.
- The mobile app (Flutter) is only a placeholder. Ignore it for now.
- Flights, hotels and payments run on mock suppliers and a mock gateway. Real vendor connections are not tested yet.
- Cruise and club membership are listed as business domains, but there are no dedicated storefront pages for them yet. They need new designs.
