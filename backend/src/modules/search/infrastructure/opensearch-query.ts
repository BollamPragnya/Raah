import { RankingWeights, SearchRequest } from '../domain/search.types';
import { expandQuery } from '../domain/synonyms';
import { DURATION_BANDS } from '../domain/trip-facets';

export const INDEX_PREFIX = 'anytymfly';
export const indexFor = (type: string): string => `${INDEX_PREFIX}-${type === 'stay' ? 'stays' : `${type}s`}`;

/** Index settings + mappings shared by every product-type index. */
export const INDEX_BODY = {
  settings: {
    number_of_shards: 1,
    number_of_replicas: 1,
    analysis: {
      filter: {
        edge_ngram_2_15: { type: 'edge_ngram', min_gram: 2, max_gram: 15 },
      },
      analyzer: {
        // Index with edge n-grams so "scu" finds "Scuba"; search with the plain analyzer so the query isn't n-grammed too.
        autocomplete: { type: 'custom', tokenizer: 'standard', filter: ['lowercase', 'asciifolding', 'edge_ngram_2_15'] },
        folded: { type: 'custom', tokenizer: 'standard', filter: ['lowercase', 'asciifolding'] },
      },
    },
  },
  mappings: {
    dynamic: 'strict',
    properties: {
      type: { type: 'keyword' },
      slug: { type: 'keyword' },
      title: { type: 'text', analyzer: 'folded', fields: { ac: { type: 'text', analyzer: 'autocomplete', search_analyzer: 'folded' }, raw: { type: 'keyword' } } },
      summary: { type: 'text', analyzer: 'folded' },
      tags: { type: 'keyword', normalizer: undefined },
      destinationSlug: { type: 'keyword' },
      destinationName: { type: 'text', analyzer: 'folded', fields: { raw: { type: 'keyword' } } },
      priceFromPaise: { type: 'long' },
      durationDays: { type: 'integer' },
      durationHours: { type: 'float' },
      durationNights: { type: 'integer' },
      // Shown on cards and filtered in the storefront, never searched, so not indexed.
      inclusions: { type: 'keyword', index: false },
      // The types those lines cover (Flights, Hotels, Meals ...): what the inclusions filter and its counts use.
      inclusionTypes: { type: 'keyword' },
      cruiseLine: { type: 'keyword' },
      shipName: { type: 'keyword' },
      embarkPort: { type: 'keyword' },
      disembarkPort: { type: 'keyword' },
      maxCabinOccupancy: { type: 'integer' },
      rating: { type: 'float' },
      ratingCount: { type: 'integer' },
      conversion: { type: 'float' },
      margin: { type: 'float' },
      location: { type: 'geo_point' },
      driveMinutes: { type: 'object', dynamic: true },
      nextDeparture: { type: 'date', format: 'yyyy-MM-dd' },
      soldOut: { type: 'boolean' },
      lowStock: { type: 'boolean' },
      imageId: { type: 'keyword', index: false },
    },
  },
} as const;

type Json = Record<string, unknown>;

const PRICE_BUCKETS = [
  { key: 'under 5k', to: 500_000 },
  { key: '5k-15k', from: 500_000, to: 1_500_000 },
  { key: '15k-40k', from: 1_500_000, to: 4_000_000 },
  { key: 'over 40k', from: 4_000_000 },
];

/**
 * Translates a SearchRequest into an OpenSearch body. The in-memory engine
 * (domain/memory-index.ts) is the executable specification of this query.
 */
/** Where a search word may match, and how much each field counts. */
const TEXT_FIELDS = ['title^3', 'destinationName^2', 'tags^2', 'summary'];

export function buildSearchBody(req: SearchRequest, ctx: { weights: RankingWeights; synonyms: string[][] }): Json {
  const filter: Json[] = [];
  if (req.types?.length) filter.push({ terms: { type: req.types } });
  if (req.destination) filter.push({ term: { destinationSlug: req.destination } });
  for (const t of req.tags ?? []) filter.push({ term: { tags: t.toLowerCase() } });
  if (req.minPricePaise !== undefined || req.maxPricePaise !== undefined) {
    filter.push({ range: { priceFromPaise: { ...(req.minPricePaise !== undefined ? { gte: req.minPricePaise } : {}), ...(req.maxPricePaise !== undefined ? { lte: req.maxPricePaise } : {}) } } });
  }
  if (req.origin && req.maxDriveHours !== undefined) filter.push({ range: { [`driveMinutes.${req.origin.toUpperCase()}`]: { lte: req.maxDriveHours * 60 } } });
  if (req.hideSoldOut) filter.push({ term: { soldOut: false } });
  if (req.ids?.length) filter.push({ ids: { values: req.ids } });
  if (req.durations?.length) filter.push({ bool: { minimum_should_match: 1, should: DURATION_BANDS.filter((b) => req.durations!.includes(b.id)).map((b) => ({ range: { durationDays: { gte: b.min, ...(b.max !== undefined ? { lte: b.max } : {}) } } })) } });
  for (const type of req.inclusions ?? []) filter.push({ term: { inclusionTypes: type } });

  const { variants, expandedTerms } = expandQuery(req.q ?? '', ctx.synonyms);
  const must: Json[] =
    variants.length === 0
      ? [{ match_all: {} }]
      : [
          {
            bool: {
              minimum_should_match: 1,
              // Each variant (original + synonym swaps) must match ALL its words; any variant may match. Every word may
              // be in any field ("goa beach": Goa in the destination, beach in the title) and may have a typo.
              // (OpenSearch refuses fuzziness on cross_fields, so the words are matched one by one.)
              should: variants.map((v) => ({
                bool: {
                  must: v
                    .split(/\s+/)
                    .filter(Boolean)
                    .map((word) => ({ multi_match: { query: word, fields: TEXT_FIELDS, type: 'best_fields', fuzziness: 'AUTO', prefix_length: 1 } })),
                },
              })),
            },
          },
        ];

  const w = ctx.weights;
  const query: Json = {
    function_score: {
      query: { bool: { must, filter } },
      score_mode: 'sum',
      boost_mode: 'multiply',
      functions: [
        { weight: 1 }, // the 1 in (1 + signals)
        ...(w.conversion ? [{ field_value_factor: { field: 'conversion', missing: 0, factor: w.conversion } }] : []),
        ...(w.rating ? [{ field_value_factor: { field: 'rating', missing: 0, factor: w.rating / 5 } }] : []),
        ...(w.margin ? [{ field_value_factor: { field: 'margin', missing: 0, factor: w.margin } }] : []),
        ...(w.availability ? [{ filter: { term: { soldOut: false } }, weight: w.availability }] : []),
      ],
    },
  };

  const sort = ((): Json[] => {
    switch (req.sort ?? 'relevance') {
      case 'price_asc':
        return [{ priceFromPaise: { order: 'asc', missing: '_last' } }, '_score' as unknown as Json];
      case 'price_desc':
        return [{ priceFromPaise: { order: 'desc', missing: '_last' } }, '_score' as unknown as Json];
      case 'rating':
        return [{ rating: { order: 'desc', missing: '_last' } }, { ratingCount: 'desc' }, '_score' as unknown as Json];
      case 'duration':
        return [{ durationDays: { order: 'asc', missing: '_last' } }, '_score' as unknown as Json];
      default:
        return ['_score' as unknown as Json, { 'title.raw': 'asc' }];
    }
  })();

  const aggs: Json = {};
  for (const f of req.facets ?? []) {
    if (f === 'type') aggs.type = { terms: { field: 'type' } };
    if (f === 'destination') aggs.destination = { terms: { field: 'destinationSlug', size: 30 } };
    if (f === 'tags') aggs.tags = { terms: { field: 'tags', size: 30, exclude: 'usd(:[0-9]+)?' } };
    if (f === 'duration') aggs.duration = { range: { field: 'durationDays', ranges: DURATION_BANDS.map((b) => ({ key: b.id, from: b.min, ...(b.max !== undefined ? { to: b.max + 1 } : {}) })) } };
    if (f === 'inclusion') aggs.inclusion = { terms: { field: 'inclusionTypes', size: 10 } };
    if (f === 'price') aggs.price = { range: { field: 'priceFromPaise', ranges: PRICE_BUCKETS.map((b) => ({ key: b.key, ...('from' in b ? { from: b.from } : {}), ...('to' in b ? { to: b.to } : {}) })) } };
    if (f === 'drive' && req.origin) {
      const field = `driveMinutes.${req.origin.toUpperCase()}`;
      aggs.drive = { range: { field, ranges: [{ key: 'up to 3h', to: 181 }, { key: '3-6h', from: 181, to: 361 }, { key: '6-10h', from: 361, to: 601 }, { key: 'over 10h', from: 601 }] } };
    }
  }

  if (req.stats) {
    aggs.priceMax = { max: { field: 'priceFromPaise' } };
    aggs.rated = { filter: { range: { ratingCount: { gt: 0 } } } };
  }

  const size = Math.min(50, req.pageSize ?? 20);
  return { _meta: { expandedTerms }, query, sort, from: (Math.max(1, req.page ?? 1) - 1) * size, size, track_total_hits: true, aggs };
}

/** Autocomplete: prefix match on the n-grammed title, forgiving a typo. */
export function buildSuggestBody(prefix: string, limit: number): Json {
  return {
    size: limit,
    _source: ['title', 'type', 'slug'],
    query: {
      bool: {
        should: [
          { match: { 'title.ac': { query: prefix, operator: 'and', boost: 3 } } },
          { match: { 'destinationName': { query: prefix, operator: 'and', boost: 1.5, fuzziness: 'AUTO' } } },
          { match: { 'title': { query: prefix, operator: 'and', fuzziness: 'AUTO', prefix_length: 1 } } },
        ],
        minimum_should_match: 1,
      },
    },
  };
}
