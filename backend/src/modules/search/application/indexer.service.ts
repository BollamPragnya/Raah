import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { BookingFacade } from '../../booking';
import { CatalogueFacade, SearchSource } from '../../catalogue';
import { InventoryService } from '../../inventory';
import { PricingRulesService } from '../../pricing';
import { driveMinutesFromOrigins } from '../domain/geo';
import { inclusionTypesOf } from '../domain/trip-facets';
import { SEARCH_DOC_TYPES, SEARCH_ENGINE, SearchDoc, SearchDocType, SearchEngine } from '../domain/search.types';

const MAX_MARKUP_BPS = 3000; // 30% markup = full margin score

/**
 * Builds search documents and keeps the index fresh: reindex on
 * catalogue.published, refresh stock flags on inventory.*, and recompute the
 * popularity (conversion) signal nightly.
 */
@Injectable()
export class IndexerService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(IndexerService.name);
  private popularity = new Map<string, Map<string, number>>(); // productType -> id -> count
  private popularityAt = 0;

  constructor(
    private readonly catalogue: CatalogueFacade,
    private readonly inventory: InventoryService,
    private readonly bookings: BookingFacade,
    private readonly pricing: PricingRulesService,
    private readonly scheduled: ScheduledJobs,
    @Inject(SEARCH_ENGINE) private readonly engine: SearchEngine,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('search.nightly-stats', '15 2 * * *', () => this.reindexAll());
  }

  async onApplicationBootstrap(): Promise<void> {
    if (this.cfg.SKIP_DB_CONNECT) return;
    try {
      await this.engine.ensureIndices();
      // An in-memory index starts empty on every boot; a real cluster keeps its data.
      if (this.engine.name === 'memory') {
        // Do not accept customer searches while the process-local index is still
        // empty: that looks like a missing catalogue and offers only callbacks.
        await this.reindexAll();
        // The in-memory index lives in this process only, so a worker (or a stalled event queue) can never update it:
        // rebuild periodically so price and content edits reach the search cards without a restart.
        const timer = setInterval(() => void this.reindexAll().catch((e) => this.logger.warn(`index refresh failed: ${e.message}`)), 60_000);
        timer.unref();
      }
    } catch (err) {
      this.logger.warn(`search engine "${this.engine.name}" not ready: ${(err as Error).message}`);
      // A memory index has no persisted documents to serve after a failed build.
      // Fail startup visibly rather than advertising a healthy empty catalogue.
      if (this.engine.name === 'memory') throw err;
    }
  }

  /** (Re)index one entity; removes it if it is no longer published. */
  async reindexOne(type: SearchDocType, id: string): Promise<void> {
    const src = await this.catalogue.getSearchDocument(type, id);
    if (!src) return this.engine.remove(type, id);
    await this.engine.upsert([await this.toDoc(src)]);
  }

  async removeOne(type: SearchDocType, id: string): Promise<void> {
    await this.engine.remove(type, id);
  }

  /** Full rebuild. Also refreshes the popularity signal. */
  async reindexAll(): Promise<{ indexed: number }> {
    await this.engine.ensureIndices();
    await this.loadPopularity(true);
    let indexed = 0;
    for (const type of SEARCH_DOC_TYPES) {
      const ids = await this.catalogue.listPublishedIds(type);
      for (let i = 0; i < ids.length; i += 100) {
        const docs: SearchDoc[] = [];
        for (const id of ids.slice(i, i + 100)) {
          const src = await this.catalogue.getSearchDocument(type, id);
          if (src) docs.push(await this.toDoc(src));
        }
        await this.engine.upsert(docs);
        indexed += docs.length;
      }
    }
    this.logger.log(`reindexed ${indexed} documents into ${this.engine.name}`);
    return { indexed };
  }

  /** Stock changed on a departure: refresh the sold-out / low-stock flags of its product. */
  async refreshStock(itemType: string, itemId: string): Promise<void> {
    const type = itemType === 'PACKAGE' ? 'package' : itemType === 'EXPERIENCE' ? 'experience' : itemType === 'CRUISE' ? 'cruise' : undefined;
    if (type) await this.reindexOne(type, itemId);
  }

  // -- internals -------------------------------------------------------------------

  async toDoc(src: SearchSource): Promise<SearchDoc> {
    const stock = src.type === 'package' || src.type === 'experience' || src.type === 'cruise' ? await this.inventory.availabilitySummary(src.productType, src.id) : undefined;
    const pop = await this.loadPopularity();
    const byType = pop.get(src.productType);
    const max = byType ? Math.max(1, ...byType.values()) : 1;
    const markupBps = src.type === 'package' || src.type === 'experience' || src.type === 'cruise' ? await this.pricing.markupBpsFor(src.productType, src.id, src.destinationId) : 0;
    const location = src.lat !== undefined && src.lon !== undefined ? { lat: src.lat, lon: src.lon } : undefined;

    return {
      id: src.id,
      type: src.type,
      slug: src.slug,
      title: src.title,
      summary: src.summary,
      tags: src.tags,
      destinationSlug: src.destinationSlug,
      destinationName: src.destinationName,
      priceFromPaise: src.priceFromPaise,
      durationDays: src.durationDays,
      durationHours: src.durationHours,
      durationNights: src.durationNights,
      inclusions: src.inclusions,
      inclusionTypes: inclusionTypesOf(src.inclusions),
      cruiseLine: src.cruiseLine,
      shipName: src.shipName,
      embarkPort: src.embarkPort,
      disembarkPort: src.disembarkPort,
      maxCabinOccupancy: src.maxCabinOccupancy,
      rating: src.rating,
      ratingCount: src.ratingCount,
      imageId: src.imageId,
      conversion: Math.min(1, (byType?.get(src.id) ?? 0) / max),
      margin: Math.min(1, markupBps / MAX_MARKUP_BPS),
      location: location && { lat: location.lat, lon: location.lon },
      driveMinutes: location ? driveMinutesFromOrigins(location) : {},
      nextDeparture: stock?.nextDate,
      // Products without scheduled departures are sold on request, not "sold out".
      soldOut: stock?.hasDepartures ? stock.soldOut : false,
      lowStock: stock?.lowStock ?? false,
    };
  }

  private async loadPopularity(force = false): Promise<Map<string, Map<string, number>>> {
    if (!force && Date.now() - this.popularityAt < 3600_000 && this.popularity.size) return this.popularity;
    const next = new Map<string, Map<string, number>>();
    for (const t of ['PACKAGE', 'EXPERIENCE', 'CRUISE', 'ROOM_TYPE']) next.set(t, await this.bookings.popularity(t, 90));
    this.popularity = next;
    this.popularityAt = Date.now();
    return next;
  }
}
