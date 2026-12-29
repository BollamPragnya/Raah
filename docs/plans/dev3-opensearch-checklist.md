# D3-9: OpenSearch sandbox checklist

**Status: all 12 checks pass (23 Oct 2026), see Results.** There is no OpenSearch server on the development machine where Dev 3 was built. The app falls back to
the in-memory search engine when `OPENSEARCH_URL` is not set. Search works with that fallback, but the real engine has not
been tested. Run this checklist once against a sandbox domain and record the results in the table at the end.

## Setup

1. Start a sandbox. The quickest option is a local container:
   `docker run -p 9200:9200 -e discovery.type=single-node -e DISABLE_SECURITY_PLUGIN=true opensearchproject/opensearch:2`.
   An AWS OpenSearch Service dev domain also works.
2. Set `OPENSEARCH_URL=http://localhost:9200` in `backend/.env` and restart the API.
3. Reindex as an admin: `POST /api/v1/admin/search/reindex`. The response gives the number of documents indexed. It must
   match the number of published packages, experiences, cruises and stays.

## Checks

| # | Check | How | Expected |
|---|---|---|---|
| 1 | Indexes created with the strict mapping | `GET /anytymfly-*/_mapping` | One index per type (`packages`, `experiences`, `cruises`, `stays`) with `title.ac`, `title.raw` and `destinationName.raw` |
| 2 | Autocomplete on partial words | `GET /search/suggest?q=scu` | "Scuba ..." experiences come first (the edge n-gram analyzer) |
| 3 | Typos | `GET /search?q=kerla` | Kerala results (fuzziness `AUTO`, `prefix_length` 1) |
| 4 | Accents and case | `GET /search?q=GOA` and `q=goá` | Same results as `q=goa` (the `folded` analyzer) |
| 5 | Field weighting | Search a word that appears in one title and in another product's summary | The title match ranks first (`title^3`, `destinationName^2`, `tags^2`, `summary`) |
| 6 | Several words | `GET /search?q=goa beach` | Only products matching both words (`cross_fields`, operator `and`) |
| 7 | Filters and facets | Type, destination, price range and duration filters | Counts match the in-memory engine for the same data (`domain/memory-index.ts` is the reference) |
| 8 | Sorting | Price ascending and descending, rating | The same order as the in-memory engine |
| 9 | Publish and unpublish | Publish a package in admin, then unpublish it | It appears in search within seconds, then disappears (the outbox events trigger the reindex) |
| 10 | Photos in results | Search for Palm Grove Resort | The hit shows its cover photo (set by staff, or approved from the hotel partner) |
| 11 | Errors | Stop OpenSearch while searching | The API returns a clear 503 and recovers when OpenSearch is back. Nothing hangs. |
| 12 | Speed | 20 runs of a typical search | p95 under 150 ms on the sandbox |

## Results

| Date | Who | Environment | Checks passed | Changes made |
|---|---|---|---|---|
| 23 Oct 2026 | Claude (local test run) | OpenSearch 2.19.7, single node, Windows, security plugin off; in-memory engine on the same data for 7 and 8 | All 12. p95 146 ms; unpublish leaves search in 1.7 s | **Fixed:** (1) every text search failed on a real OpenSearch ("Fuzziness not allowed for type [cross_fields]"); each word is now matched in any field with typo tolerance. (2) An OpenSearch outage answered 500; it now answers 503 "Search is temporarily unavailable" and recovers by itself. (3) Results carried no photo; they now carry the cover photo (`imageId` in the index, resolved to URL, sizes and alt text), and new mapping fields are added to existing indexes on start. |
