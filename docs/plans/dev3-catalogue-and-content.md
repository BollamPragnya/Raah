# Dev 3 - Catalogue and Content (revised plan)

Revision of "AnytymFly: Dev 3 - Catalogue and Content". Changes from the original sheet are marked **(new)**.

Owner: Dev 3. Backend: catalogue, search, channel-manager, cruise, the new `media` module and CMS blocks. Screens: customer CMS
pages and stays, admin catalogue, CMS page editor, stay rate calendar and partner photo review, partner listings, photos, rates
and channels. The Flutter app is excluded.

## Why the revision

Hotels are partners (`partners.type = HOTEL`). A hotel's listing becomes a catalogue stay (`properties`) with room types once our
team approves it, but until now a partner could not upload a single photo: the listing form said "photos are added by our content
team". A hotel cannot sell rooms nobody can see, so partners now upload photos of their property and of every room type, and our
team approves them before they go live, exactly as listings and rates are approved.

The ownership rule is relaxed for this service (agreed): Dev 3 may change the `inventory` rate calendar and the `partner` module
where its tasks need it.

## Tasks

| ID | Task | Layers | Acceptance |
|---|---|---|---|
| D3-1 | Media pipeline: one upload service for every purpose (catalogue, CMS, partner photo, KYC). Presign, confirm, size cap, the file's real type checked from its bytes, ClamAV scan, sharp renditions, width and height. Local development uploads work without S3 **(new)**. Prove the visa upload end to end on MinIO. (K13, K14) | backend | Bad, oversized, mislabelled and infected files rejected; visa upload proven on MinIO |
| D3-2 | Reusable uploader with progress, reorder, delete and alt text, used in the admin catalogue (including cruises and room types) and in the partner portal | admin + partner | Progress, reorder, delete, alt text |
| D3-2a **(new)** | Partner photos: a partner uploads photos for its property, each room type and its other products; photos on a new listing go live with the listing; photo changes to a live product wait in a "Photos" review queue in the admin portal; room types get their own photos and the storefront shows them | backend + partner + admin + customer | A hotel partner adds room photos; they appear on the stay page only after approval; a partner cannot use another partner's photos |
| D3-3 | CMS block model: add heading, image and collection blocks; rich text cleaned on the server before it is saved; image references resolved for the storefront (K15, K16) | backend | Script, handler and `javascript:` stripping tests kept and extended |
| D3-4 | CMS page editor (heading, rich text, image, CTA, FAQ, collection, plus the existing hero, gallery, grids and testimonial) with live preview, draft and publish | admin | Blocks render on the storefront |
| D3-5 | Render CMS image blocks (hero, image, gallery) with next/image | customer | No layout shift; alt text present |
| D3-6 | Stay rate calendar: month grid per room type, bulk edit by range and weekday, closed days, minimum nights, atomic saves, conflicts surfaced. Prices are worked out night by night (a missing night uses the room's base price) and closed nights and minimum stays are enforced when quoting **(new)** (K17) | backend + admin | Atomic saves; conflicts surfaced |
| D3-7 | Partner bulk rates and availability by date range and weekdays with a preview. Price changes still go to our team for approval; rooms available and closed days apply at once (like blocked dates) **(decision)** (K18) | backend + partner | One request updates the range |
| D3-8 | Channel sync status: last result, last error and its time, consecutive failures, retry | backend + partner + admin | Failure shows its cause |
| D3-9 | OpenSearch sandbox run and search tuning fixes, with a recorded checklist | backend | Checklist recorded |
| D3-10 | Cruise follow-ups: route and cabin checks on the server, a cruise needs a route and a cabin to be published, the "from" price follows the cheapest cabin. Club membership and events wait for a product definition | backend + admin + customer | Product sign-off first for membership and events |

## Contracts

Money is integer paise. All additive.

| ID | Method and path | Request | Response |
|---|---|---|---|
| K13 | `POST /media/presign` | `purpose` (`CATALOGUE`, `CMS`, `PARTNER_PHOTO`, `KYC_DOCUMENT`), `fileName`, `contentType`, `sizeBytes`, `alt?` | `assetId`, `uploadUrl`, `method` (`POST`), `fields`, `publicUrl` (null for private files), `maxBytes`, `expiresAt` |
| K14 | `POST /media/:assetId/confirm` | none | `assetId`, `status`, `publicUrl`, `width`, `height`, `mime`; **422** `MEDIA_REJECTED` with the reason |
| K14a **(new)** | `PUT /media/:assetId/alt`, `GET /media/:assetId`, `GET /media/:assetId/download` | `{ alt }` | the asset; a short-lived link for private files (owner or staff) |
| K15 | `GET` and `PUT /admin/cms/pages/:id/blocks`, `POST /admin/cms/preview` | `{ blocks, title?, seo? }` | the saved page (draft over live) with a `media` map |
| K16 | `GET /cms/pages/:slug` (and `GET /pages/:slug`) | n/a | the page with a `media` map (url, alt, width, height, renditions) for every image it uses |
| K17 | `GET` and `PUT /admin/stays/:id/rate-calendar` | GET `?month=YYYY-MM`; PUT `{ changes: [{ roomTypeId, date, ratePaise?, minNights?, closed? }], expected: [{ roomTypeId, date, updatedAt }] }` | the month per room type; **409** `CAT_RATE_CONFLICT` with the days someone else changed |
| K18 | `PUT /partner/rates/bulk` | `productType`, `productId`, `from`, `to`, `weekdays`, `ratePaise?`, `inventory?`, `closed?`, `minNights?`, `preview?` | `updatedDays` (before and after per day), `rateRequestId` when a price went for review |
| K26 **(new)** | `GET /partner/photos`, `GET /partner/photos/:productType/:productId`, `POST /partner/photos`, `DELETE /partner/photos/:id`; admin `GET /admin/partner-accounts/queue/photos`, `POST .../queue/photos/:id/approve` and `/reject` | `{ productType, productId, heroMediaId?, items: [{ mediaId, caption? }] }` | the photo set and its status |
| K27 **(new)** | `GET /admin/stays/:id/room-types`, `PUT /admin/stays/:id/room-types/:roomId` | name, occupancy, base price, amenities, `heroMediaId`, `gallery` | the room types, published or not |

## Schedule

| Week | Dev 3 Catalogue |
|---|---|
| 1 | media pipeline, uploader, partner photos |
| 2 | CMS blocks and editor, image rendering |
| 3 | rate calendar, partner bulk rates |
| 4 | channel sync, OpenSearch, cruise follow-ups |
