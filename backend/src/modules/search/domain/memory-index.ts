import { driveBand } from './geo';
import { finalScore, priceBucket } from './ranking';
import { expandQuery, normaliseTerm, tokenise } from './synonyms';
import { FacetBucket, RankingWeights, SearchDoc, SearchHit, SearchRequest, SearchResult, Suggestion } from './search.types';
import { durationBandOf, HIDDEN_TAG, inBand } from './trip-facets';

/** Levenshtein distance with an early exit once it exceeds `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]!);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Typo tolerance grows with word length (like OpenSearch fuzziness AUTO). */
const allowedEdits = (len: number): number => (len >= 8 ? 2 : len >= 5 ? 1 : 0);

const FIELD_WEIGHT = { title: 3, destination: 2, tags: 2, summary: 1 } as const;

function termScore(token: string, words: string[], weight: number): number {
  let best = 0;
  for (const w of words) {
    if (w === token) return weight;
    if (token.length >= 2 && w.startsWith(token)) best = Math.max(best, weight * 0.6);
    else if (editDistance(token, w, allowedEdits(token.length)) <= allowedEdits(token.length) && allowedEdits(token.length) > 0) best = Math.max(best, weight * 0.4);
  }
  return best;
}

/** Text relevance of a document for one query variant; 0 unless EVERY token matched somewhere. */
export function textScore(doc: SearchDoc, variant: string): number {
  const tokens = tokenise(variant);
  if (tokens.length === 0) return 1;
  const fields: Array<[string[], number]> = [
    [tokenise(doc.title), FIELD_WEIGHT.title],
    [tokenise(doc.destinationName ?? ''), FIELD_WEIGHT.destination],
    [doc.tags.flatMap(tokenise), FIELD_WEIGHT.tags],
    [tokenise(doc.summary ?? ''), FIELD_WEIGHT.summary],
  ];
  let total = 0;
  for (const tok of tokens) {
    const best = Math.max(...fields.map(([words, w]) => termScore(tok, words, w)));
    if (best === 0) return 0;
    total += best;
  }
  // Exact phrase in the title is a strong signal.
  if (tokens.length > 1 && normaliseTerm(doc.title).includes(normaliseTerm(variant))) total *= 1.5;
  return total;
}

export function passesFilters(doc: SearchDoc, req: SearchRequest): boolean {
  if (req.types?.length && !req.types.includes(doc.type)) return false;
  if (req.destination && doc.destinationSlug !== req.destination) return false;
  if (req.tags?.length && !req.tags.every((t) => doc.tags.map(normaliseTerm).includes(normaliseTerm(t)))) return false;
  if (req.minPricePaise !== undefined && (doc.priceFromPaise ?? 0) < req.minPricePaise) return false;
  if (req.maxPricePaise !== undefined && (doc.priceFromPaise ?? Infinity) > req.maxPricePaise) return false;
  if (req.origin && req.maxDriveHours !== undefined) {
    const mins = doc.driveMinutes[req.origin.toUpperCase()];
    if (mins === undefined || mins > req.maxDriveHours * 60) return false;
  }
  if (req.hideSoldOut && doc.soldOut) return false;
  if (req.ids?.length && !req.ids.includes(doc.id)) return false;
  if (req.durations?.length && !req.durations.some((band) => inBand(doc.durationDays, band))) return false;
  if (req.inclusions?.length && !req.inclusions.every((type) => doc.inclusionTypes?.includes(type))) return false;
  return true;
}

function bucketise(values: string[]): FacetBucket[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function computeFacets(docs: SearchDoc[], req: SearchRequest): SearchResult['facets'] {
  const out: SearchResult['facets'] = {};
  for (const f of req.facets ?? []) {
    if (f === 'type') out.type = bucketise(docs.map((d) => d.type));
    if (f === 'destination') out.destination = bucketise(docs.map((d) => d.destinationSlug).filter((x): x is string => !!x));
    if (f === 'tags') out.tags = bucketise(docs.flatMap((d) => d.tags.map(normaliseTerm)).filter((t) => !HIDDEN_TAG.test(t)));
    if (f === 'duration') out.duration = bucketise(docs.map((d) => durationBandOf(d.durationDays)).filter((b): b is string => !!b));
    if (f === 'inclusion') out.inclusion = bucketise(docs.flatMap((d) => d.inclusionTypes ?? []));
    if (f === 'price') out.price = bucketise(docs.filter((d) => d.priceFromPaise !== undefined).map((d) => priceBucket(d.priceFromPaise!)));
    if (f === 'drive' && req.origin) out.drive = bucketise(docs.map((d) => d.driveMinutes[req.origin!.toUpperCase()]).filter((m): m is number => m !== undefined).map(driveBand));
  }
  return out;
}

export function computeStats(docs: SearchDoc[]): NonNullable<SearchResult['stats']> {
  const prices = docs.map((d) => d.priceFromPaise).filter((p): p is number => p !== undefined);
  return { priceMaxPaise: prices.length ? Math.max(...prices) : undefined, rated: docs.filter((d) => d.ratingCount > 0).length };
}

/** Reference implementation of the whole search behaviour (used by the in-memory engine and as the spec for the OpenSearch query). */
export function searchDocs(all: SearchDoc[], req: SearchRequest, ctx: { weights: RankingWeights; synonyms: string[][] }): SearchResult {
  const { variants, expandedTerms } = expandQuery(req.q ?? '', ctx.synonyms);
  const filtered = all.filter((d) => passesFilters(d, req));

  const scored: Array<{ doc: SearchDoc; text: number }> = [];
  for (const doc of filtered) {
    const text = variants.length === 0 ? 1 : Math.max(...variants.map((v) => textScore(doc, v)));
    if (text > 0) scored.push({ doc, text });
  }

  const sort = req.sort ?? 'relevance';
  const origin = req.origin?.toUpperCase();
  const ranked = scored
    .map(({ doc, text }) => ({ doc, score: finalScore(text, doc, ctx.weights) }))
    .sort((a, b) => {
      switch (sort) {
        case 'price_asc':
          return (a.doc.priceFromPaise ?? Infinity) - (b.doc.priceFromPaise ?? Infinity) || b.score - a.score;
        case 'price_desc':
          return (b.doc.priceFromPaise ?? 0) - (a.doc.priceFromPaise ?? 0) || b.score - a.score;
        case 'rating':
          return (b.doc.rating ?? 0) - (a.doc.rating ?? 0) || b.doc.ratingCount - a.doc.ratingCount || b.score - a.score;
        case 'duration':
          return (a.doc.durationDays ?? Infinity) - (b.doc.durationDays ?? Infinity) || b.score - a.score;
        default:
          return b.score - a.score || a.doc.title.localeCompare(b.doc.title);
      }
    });

  const pageSize = Math.min(50, req.pageSize ?? 20);
  const page = Math.max(1, req.page ?? 1);
  const hits: SearchHit[] = ranked.slice((page - 1) * pageSize, page * pageSize).map(({ doc, score }) => ({
    id: doc.id,
    type: doc.type,
    slug: doc.slug,
    title: doc.title,
    summary: doc.summary,
    tags: doc.tags,
    destinationName: doc.destinationName,
    priceFromPaise: doc.priceFromPaise,
    durationDays: doc.durationDays,
    durationHours: doc.durationHours,
    durationNights: doc.durationNights,
    inclusions: doc.inclusions,
    cruiseLine: doc.cruiseLine,
    shipName: doc.shipName,
    embarkPort: doc.embarkPort,
    disembarkPort: doc.disembarkPort,
    maxCabinOccupancy: doc.maxCabinOccupancy,
    rating: doc.rating,
    ratingCount: doc.ratingCount,
    driveMinutes: origin ? doc.driveMinutes[origin] : undefined,
    soldOut: doc.soldOut,
    lowStock: doc.lowStock,
    imageId: doc.imageId,
    score: Math.round(score * 1000) / 1000,
  }));
  const matched = ranked.map((r) => r.doc);
  return { total: ranked.length, hits, facets: computeFacets(matched, req), ...(req.stats ? { stats: computeStats(matched) } : {}), expandedTerms };
}

/** Autocomplete: prefix on any word of the title/destination, with typo tolerance on longer prefixes. */
export function suggestDocs(all: SearchDoc[], prefix: string, limit: number): Suggestion[] {
  const p = normaliseTerm(prefix);
  if (p.length < 2) return [];
  const scored: Array<{ s: Suggestion; score: number }> = [];
  for (const d of all) {
    const words = tokenise(d.title);
    const dest = tokenise(d.destinationName ?? '');
    let score = 0;
    if (normaliseTerm(d.title).startsWith(p)) score = 3;
    else if (words.some((w) => w.startsWith(p))) score = 2;
    else if (dest.some((w) => w.startsWith(p))) score = 1.5;
    else if (p.length >= 5 && words.some((w) => editDistance(p, w.slice(0, p.length), 1) <= 1)) score = 1;
    if (score > 0) scored.push({ s: { text: d.title, type: d.type, slug: d.slug }, score: score + Math.min(d.ratingCount, 100) / 1000 + d.conversion / 10 });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.s);
}
