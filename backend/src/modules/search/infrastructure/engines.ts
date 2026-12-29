import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { driveBand } from '../domain/geo';
import { searchDocs, suggestDocs } from '../domain/memory-index';
import { FacetBucket, RankingWeights, SEARCH_DOC_TYPES, SearchDoc, SearchDocType, SearchEngine, SearchHit, SearchRequest, SearchResult, Suggestion } from '../domain/search.types';
import { buildSearchBody, buildSuggestBody, indexFor, INDEX_BODY, INDEX_PREFIX } from './opensearch-query';

/** Process-local engine: development, tests, and a safe fallback when OpenSearch is not configured. */
@Injectable()
export class InMemorySearchEngine implements SearchEngine {
  readonly name = 'memory';
  private readonly docs = new Map<string, SearchDoc>();

  async ensureIndices(): Promise<void> {}

  async upsert(docs: SearchDoc[]): Promise<void> {
    for (const d of docs) this.docs.set(`${d.type}:${d.id}`, d);
  }

  async remove(type: SearchDocType, id: string): Promise<void> {
    this.docs.delete(`${type}:${id}`);
  }

  async search(req: SearchRequest, ctx: { weights: RankingWeights; synonyms: string[][] }): Promise<SearchResult> {
    return searchDocs([...this.docs.values()], req, ctx);
  }

  async suggest(prefix: string, limit: number): Promise<Suggestion[]> {
    return suggestDocs([...this.docs.values()], prefix, limit);
  }

  async count(): Promise<number> {
    return this.docs.size;
  }
}

interface OsHit {
  _id: string;
  _score: number | null;
  _source: SearchDoc;
}

interface OsResponse {
  hits: { total: { value: number }; hits: OsHit[] };
  aggregations?: Record<string, { buckets?: Array<{ key: string | number; doc_count: number }>; value?: number | null; doc_count?: number }>;
}

/** OpenSearch over its REST API (no client dependency: five calls cover everything we need). */
const SEARCH_DOWN = 'Search is temporarily unavailable; please try again shortly';

@Injectable()
export class OpenSearchEngine implements SearchEngine {
  readonly name = 'opensearch';
  private readonly logger = new Logger(OpenSearchEngine.name);

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  private async call<T>(method: string, path: string, body?: unknown, contentType = 'application/json'): Promise<{ status: number; json: T }> {
    const headers: Record<string, string> = { 'content-type': contentType };
    if (this.cfg.OPENSEARCH_USER) headers.authorization = `Basic ${Buffer.from(`${this.cfg.OPENSEARCH_USER}:${this.cfg.OPENSEARCH_PASSWORD ?? ''}`).toString('base64')}`;
    let res: Response;
    try {
      res = await fetch(`${this.cfg.OPENSEARCH_URL!.replace(/\/$/, '')}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      // Down, unreachable or too slow: a clear "try again", not an internal error.
      this.logger.error(`OpenSearch ${method} ${path} failed: ${(err as Error).message}`);
      throw new AppError('SERVICE_UNAVAILABLE', SEARCH_DOWN);
    }
    const text = await res.text();
    if (res.status >= 500) {
      this.logger.error(`OpenSearch ${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
      throw new AppError('SERVICE_UNAVAILABLE', SEARCH_DOWN);
    }
    const json = (text ? JSON.parse(text) : {}) as T;
    // A 4xx is a query we built wrongly: that stays an internal error so it is noticed and fixed.
    if (!res.ok && res.status !== 404) throw new Error(`OpenSearch ${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
    return { status: res.status, json };
  }

  async ensureIndices(): Promise<void> {
    for (const type of SEARCH_DOC_TYPES) {
      const index = indexFor(type);
      const head = await this.call('HEAD', `/${index}`).catch(() => ({ status: 0, json: {} }));
      if (head.status === 404) {
        await this.call('PUT', `/${index}`, INDEX_BODY);
        this.logger.log(`created index ${index}`);
      } else {
        // New fields are added to existing indexes (additive only; changed fields need a new index).
        await this.call('PUT', `/${index}/_mapping`, { properties: INDEX_BODY.mappings.properties });
      }
    }
  }

  async upsert(docs: SearchDoc[]): Promise<void> {
    if (docs.length === 0) return;
    const lines = docs.flatMap((d) => [JSON.stringify({ index: { _index: indexFor(d.type), _id: d.id } }), JSON.stringify(toSource(d))]);
    const res = await this.call<{ errors: boolean; items: Array<Record<string, { error?: unknown }>> }>('POST', '/_bulk?refresh=false', `${lines.join('\n')}\n`, 'application/x-ndjson');
    if (res.json.errors) throw new Error(`bulk index reported errors: ${JSON.stringify(res.json.items.filter((i) => Object.values(i)[0]?.error).slice(0, 2))}`);
  }

  async remove(type: SearchDocType, id: string): Promise<void> {
    await this.call('DELETE', `/${indexFor(type)}/_doc/${encodeURIComponent(id)}`);
  }

  async search(req: SearchRequest, ctx: { weights: RankingWeights; synonyms: string[][] }): Promise<SearchResult> {
    const { _meta, ...body } = buildSearchBody(req, ctx) as { _meta: { expandedTerms: string[] } } & Record<string, unknown>;
    const res = await this.call<OsResponse>('POST', `/${INDEX_PREFIX}-*/_search`, body);
    const origin = req.origin?.toUpperCase();
    const hits: SearchHit[] = res.json.hits.hits.map((h) => ({
      id: h._id,
      type: h._source.type,
      slug: h._source.slug,
      title: h._source.title,
      summary: h._source.summary,
      tags: h._source.tags ?? [],
      destinationName: h._source.destinationName,
      priceFromPaise: h._source.priceFromPaise,
      durationDays: h._source.durationDays,
      durationHours: h._source.durationHours,
      durationNights: h._source.durationNights,
      inclusions: h._source.inclusions,
      cruiseLine: h._source.cruiseLine,
      shipName: h._source.shipName,
      embarkPort: h._source.embarkPort,
      disembarkPort: h._source.disembarkPort,
      maxCabinOccupancy: h._source.maxCabinOccupancy,
      rating: h._source.rating,
      ratingCount: h._source.ratingCount ?? 0,
      driveMinutes: origin ? h._source.driveMinutes?.[origin] : undefined,
      soldOut: !!h._source.soldOut,
      lowStock: !!h._source.lowStock,
      imageId: h._source.imageId,
      score: Math.round((h._score ?? 0) * 1000) / 1000,
    }));
    const facets: SearchResult['facets'] = {};
    for (const [name, agg] of Object.entries(res.json.aggregations ?? {})) {
      // priceMax and rated are the stats below, not facets.
      if (agg.buckets) (facets as Record<string, FacetBucket[]>)[name] = agg.buckets.filter((b) => b.doc_count > 0).map((b) => ({ key: String(b.key), count: b.doc_count }));
    }
    // Drive buckets keep a stable label even if the cluster rounds the bounds.
    if (facets.drive) facets.drive = facets.drive.map((b) => ({ ...b, key: b.key.includes('h') ? b.key : driveBand(Number(b.key)) }));
    const aggs = res.json.aggregations;
    const stats = req.stats ? { priceMaxPaise: aggs?.priceMax?.value ?? undefined, rated: aggs?.rated?.doc_count ?? 0 } : undefined;
    return { total: res.json.hits.total.value, hits, facets, ...(stats ? { stats } : {}), expandedTerms: _meta.expandedTerms };
  }

  async suggest(prefix: string, limit: number): Promise<Suggestion[]> {
    const res = await this.call<OsResponse>('POST', `/${INDEX_PREFIX}-*/_search`, buildSuggestBody(prefix, limit));
    return res.json.hits.hits.map((h) => ({ text: h._source.title, type: h._source.type, slug: h._source.slug }));
  }

  async count(): Promise<number> {
    const res = await this.call<{ count: number }>('GET', `/${INDEX_PREFIX}-*/_count`);
    return res.json.count ?? 0;
  }
}

/** Only the fields the strict mapping knows (an unknown field would be rejected). */
function toSource(d: SearchDoc): Record<string, unknown> {
  return {
    type: d.type,
    slug: d.slug,
    title: d.title,
    summary: d.summary,
    tags: d.tags.map((t) => t.toLowerCase()),
    destinationSlug: d.destinationSlug,
    destinationName: d.destinationName,
    priceFromPaise: d.priceFromPaise,
    durationDays: d.durationDays,
    durationHours: d.durationHours,
    durationNights: d.durationNights,
    inclusions: d.inclusions,
    inclusionTypes: d.inclusionTypes,
    cruiseLine: d.cruiseLine,
    shipName: d.shipName,
    embarkPort: d.embarkPort,
    disembarkPort: d.disembarkPort,
    maxCabinOccupancy: d.maxCabinOccupancy,
    rating: d.rating,
    ratingCount: d.ratingCount,
    conversion: d.conversion,
    margin: d.margin,
    location: d.location,
    driveMinutes: d.driveMinutes,
    nextDeparture: d.nextDeparture,
    imageId: d.imageId,
    soldOut: d.soldOut,
    lowStock: d.lowStock,
  };
}
