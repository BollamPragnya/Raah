import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { AuditService } from '../../common/audit/audit.service';
import { CurrentUser, OptionalAuth, Public, Roles } from '../../common/auth/auth.decorators';
import { AuthUser, STAFF_ROLES } from '../../common/auth/auth.types';
import { AppError } from '../../common/errors/app-error';
import { DomainEvent } from '../../common/events/event-catalog';
import { uuid7 } from '../../common/ids/uuid7';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard';
import { BookingModule } from '../booking';
import { CatalogueModule, MediaService } from '../catalogue';
import { InventoryModule, InventoryService } from '../inventory';
import { PricingModule } from '../pricing';
import { ReviewsModule } from '../reviews';
import { OffersModule } from '../offers';
import { HomeService } from './application/home.service';
import { IndexerService } from './application/indexer.service';
import { ORIGINS } from './domain/geo';
import { validateWeights } from './domain/ranking';
import { DEFAULT_WEIGHTS, RankingWeights, SEARCH_DOC_TYPES, SEARCH_ENGINE, SearchDocType, SearchEngine, SearchFacet, SearchRequest, SortKey } from './domain/search.types';
import { DURATION_BAND_IDS, INCLUSION_TYPE_NAMES } from './domain/trip-facets';
import { InMemorySearchEngine, OpenSearchEngine } from './infrastructure/engines';

const csv = ({ value }: { value: unknown }): string[] | undefined => (typeof value === 'string' && value ? value.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

class SearchQueryDto {
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  @IsOptional() @Transform(csv) @IsArray() @IsIn(SEARCH_DOC_TYPES, { each: true }) type?: SearchDocType[];
  @IsOptional() @IsString() @MaxLength(80) destination?: string;
  @IsOptional() @Transform(csv) @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) minPrice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) maxPrice?: number;
  @IsOptional() @IsIn(Object.keys(ORIGINS)) origin?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.5) @Max(48) maxDriveHours?: number;
  @IsOptional() @Type(() => Boolean) @IsBoolean() hideSoldOut?: boolean;
  @IsOptional() @Transform(csv) @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(64, { each: true }) ids?: string[];
  @IsOptional() @Transform(csv) @IsArray() @IsIn(DURATION_BAND_IDS, { each: true }) durations?: string[];
  @IsOptional() @Transform(csv) @IsArray() @IsIn(INCLUSION_TYPE_NAMES, { each: true }) inclusions?: string[];
  @IsOptional() @IsIn(['relevance', 'price_asc', 'price_desc', 'rating', 'duration']) sort?: SortKey;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize?: number;
  @IsOptional() @Transform(csv) @IsArray() @IsIn(['type', 'destination', 'tags', 'price', 'drive', 'duration', 'inclusion'], { each: true }) facets?: SearchFacet[];
  @IsOptional() @Transform(({ value }) => value === true || value === 'true' || value === '1') @IsBoolean() stats?: boolean;
}

class SuggestQueryDto {
  @IsString() @MaxLength(60) q!: string;
}

class SynonymDto {
  @IsArray() @ArrayMinSize(2) @IsString({ each: true }) terms!: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}

class WeightsDto {
  @IsOptional() @IsNumber() conversion?: number;
  @IsOptional() @IsNumber() rating?: number;
  @IsOptional() @IsNumber() margin?: number;
  @IsOptional() @IsNumber() availability?: number;
}

class ZeroResultsDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) days?: number;
}

@Injectable()
export class SearchService {
  private synonymCache?: { at: number; sets: string[][] };
  private weightCache?: { at: number; weights: RankingWeights };

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly indexer: IndexerService,
    @Inject(SEARCH_ENGINE) private readonly engine: SearchEngine,
    private readonly media: MediaService,
  ) {}

  async search(dto: SearchQueryDto, userId?: string) {
    const req: SearchRequest = {
      q: dto.q?.trim() || undefined,
      types: dto.type?.length ? dto.type : [...SEARCH_DOC_TYPES],
      destination: dto.destination,
      tags: dto.tags,
      minPricePaise: dto.minPrice,
      maxPricePaise: dto.maxPrice,
      origin: dto.origin,
      maxDriveHours: dto.maxDriveHours,
      hideSoldOut: dto.hideSoldOut,
      ids: dto.ids,
      durations: dto.durations,
      inclusions: dto.inclusions,
      sort: dto.sort,
      page: dto.page,
      pageSize: dto.pageSize,
      facets: dto.facets,
      stats: dto.stats,
    };
    const result = await this.engine.search(req, { weights: await this.weights(), synonyms: await this.synonyms() });

    // Log what people search for; zero-result queries are the product team's to-do list.
    if (req.q && (req.page ?? 1) === 1) void this.log(req, result.total, userId);

    const zeroResult = !!req.q && result.total === 0;
    // Result cards show the product's cover photo (sizes and alt text included).
    const photos = await this.media.resolve(result.hits.map((h) => h.imageId));
    const hits = result.hits.map(({ imageId, ...h }) => ({ ...h, image: (imageId && photos.get(imageId)) || null }));
    return {
      ...result,
      hits,
      zeroResult,
      // Instead of a dead end, offer to have a consultant call back about exactly what they typed.
      callbackCta: zeroResult ? { endpoint: '/leads', prefill: { source: 'ZERO_RESULT', destinationInterest: req.q, notes: `Searched: "${req.q}" - no results` } } : undefined,
    };
  }

  async suggest(q: string) {
    const suggestions = await this.engine.suggest(q, 8);
    return suggestions.filter((suggestion) => SEARCH_DOC_TYPES.includes(suggestion.type));
  }

  private async log(req: SearchRequest, count: number, userId?: string): Promise<void> {
    await this.prisma.searchQueryLog
      .create({ data: { id: uuid7(), query: req.q!.slice(0, 120), type: req.types?.join(','), filters: { destination: req.destination, tags: req.tags, origin: req.origin } as never, resultCount: count, userId } })
      .catch(() => undefined);
  }

  // -- admin: synonyms, ranking, diagnostics ------------------------------------------------

  async synonyms(): Promise<string[][]> {
    if (this.synonymCache && Date.now() - this.synonymCache.at < 30_000) return this.synonymCache.sets;
    const rows = await this.prisma.searchSynonym.findMany({ where: { active: true } });
    this.synonymCache = { at: Date.now(), sets: rows.map((r) => r.terms) };
    return this.synonymCache.sets;
  }

  listSynonyms() {
    return this.prisma.searchSynonym.findMany({ orderBy: { id: 'asc' }, take: 1000 });
  }

  async saveSynonym(actor: AuthUser, id: string | undefined, dto: SynonymDto) {
    const terms = [...new Set(dto.terms.map((t) => t.trim()).filter(Boolean))];
    if (terms.length < 2) throw new AppError('VALIDATION_FAILED', 'A synonym set needs at least two different terms');
    const row = id ? await this.prisma.searchSynonym.update({ where: { id }, data: { terms, active: dto.active ?? true } }) : await this.prisma.searchSynonym.create({ data: { id: uuid7(), terms, active: dto.active ?? true } });
    this.synonymCache = undefined;
    await this.audit.record({ actorId: actor.sub, action: 'search.synonym.save', entityType: 'search_synonym', entityId: row.id, after: row });
    return row;
  }

  async deleteSynonym(actor: AuthUser, id: string) {
    await this.prisma.searchSynonym.delete({ where: { id } });
    this.synonymCache = undefined;
    await this.audit.record({ actorId: actor.sub, action: 'search.synonym.delete', entityType: 'search_synonym', entityId: id });
  }

  async weights(): Promise<RankingWeights> {
    if (this.weightCache && Date.now() - this.weightCache.at < 30_000) return this.weightCache.weights;
    const row = await this.prisma.searchRankingConfig.findUnique({ where: { id: 1 } });
    const weights = { ...DEFAULT_WEIGHTS, ...((row?.weights as Partial<RankingWeights> | undefined) ?? {}) };
    this.weightCache = { at: Date.now(), weights };
    return weights;
  }

  async setWeights(actor: AuthUser, patch: Partial<RankingWeights>) {
    const problem = validateWeights(patch);
    if (problem) throw new AppError('VALIDATION_FAILED', problem);
    const before = await this.weights();
    const weights = { ...before, ...patch };
    await this.prisma.searchRankingConfig.upsert({ where: { id: 1 }, create: { id: 1, weights, updatedBy: actor.sub }, update: { weights, updatedBy: actor.sub } });
    this.weightCache = undefined;
    await this.audit.record({ actorId: actor.sub, action: 'search.ranking.update', entityType: 'search_ranking', entityId: '1', before, after: weights });
    return weights;
  }

  /** Most frequent queries that found nothing: what customers want and we do not sell (yet). */
  async zeroResults(days = 7) {
    const rows = await this.prisma.searchQueryLog.groupBy({
      by: ['query'],
      where: { resultCount: 0, createdAt: { gte: new Date(Date.now() - days * 86_400_000) } },
      _count: { _all: true },
      orderBy: { _count: { query: 'desc' } },
      take: 50,
    });
    return rows.map((r) => ({ query: r.query, searches: r._count._all }));
  }

  /** Omnisearch across bookings, leads, offers, catalogue and users for admin operations. */
  async omniSearch(rawQuery?: string) {
    const q = (rawQuery ?? '').trim();
    if (q.length < 2) {
      return {
        bookings: [],
        leads: [],
        catalogue: [],
        offers: [],
        users: [],
      };
    }

    const [bookings, leads, offers, packages, experiences, events, users] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          OR: [
            { ref: { contains: q, mode: 'insensitive' } },
            { contactEmail: { contains: q, mode: 'insensitive' } },
            { contactPhone: { contains: q } },
            {
              travellers: {
                some: {
                  OR: [
                    { firstName: { contains: q, mode: 'insensitive' } },
                    { lastName: { contains: q, mode: 'insensitive' } },
                  ],
                },
              },
            },
          ],
        },
        select: {
          id: true,
          ref: true,
          contactEmail: true,
          contactPhone: true,
          status: true,
          totalPaise: true,
          createdAt: true,
          travellers: {
            select: { firstName: true, lastName: true },
            take: 1,
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }).catch(() => []),

      this.prisma.lead.findMany({
        where: {
          OR: [
            { reference: { contains: q, mode: 'insensitive' } },
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
            { destinationInterest: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          reference: true,
          name: true,
          email: true,
          phone: true,
          destinationInterest: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }).catch(() => []),

      this.prisma.serviceOffer.findMany({
        where: {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { couponCode: { contains: q, mode: 'insensitive' } },
            { highlight: { contains: q, mode: 'insensitive' } },
            { service: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          service: true,
          title: true,
          couponCode: true,
          highlight: true,
          status: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }).catch(() => []),

      this.prisma.package.findMany({
        where: {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { destination: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          slug: true,
          title: true,
          basePricePaise: true,
          status: true,
          destination: { select: { name: true } },
        },
        take: 3,
      }).catch(() => []),


      this.prisma.experience.findMany({
        where: {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { destination: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          slug: true,
          title: true,
          basePricePaise: true,
          status: true,
          destination: { select: { name: true } },
        },
        take: 3,
      }).catch(() => []),

      this.prisma.event.findMany({
        where: {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { destination: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          slug: true,
          title: true,
          basePricePaise: true,
          status: true,
          destination: { select: { name: true } },
        },
        take: 3,
      }).catch(() => []),

      this.prisma.user.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
          ],
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          kind: true,
          roles: true,
        },
        take: 4,
      }).catch(() => []),
    ]);

    const catalogue = [
      ...packages.map((p) => ({
        id: p.id,
        type: 'package' as const,
        title: p.title,
        destination: p.destination?.name,
        basePricePaise: p.basePricePaise,
        status: p.status,
        href: `/catalogue/packages?q=${encodeURIComponent(p.title)}`,
      })),
      ...experiences.map((e) => ({
        id: e.id,
        type: 'experience' as const,
        title: e.title,
        destination: e.destination?.name,
        basePricePaise: e.basePricePaise,
        status: e.status,
        href: `/catalogue/experiences?q=${encodeURIComponent(e.title)}`,
      })),
      ...events.map((ev) => ({
        id: ev.id,
        type: 'event' as const,
        title: ev.title,
        destination: ev.destination?.name,
        basePricePaise: ev.basePricePaise,
        status: ev.status,
        href: `/catalogue/events?q=${encodeURIComponent(ev.title)}`,
      })),
    ];

    return {
      bookings: bookings.map((b) => ({
        id: b.id,
        ref: b.ref,
        contactName: b.travellers?.[0] ? `${b.travellers[0].firstName} ${b.travellers[0].lastName}`.trim() : null,
        contactEmail: b.contactEmail,
        contactPhone: b.contactPhone,
        status: b.status,
        totalPaise: b.totalPaise,
        createdAt: b.createdAt,
      })),
      leads,
      offers,
      catalogue,
      users,
    };
  }
}

@ApiTags('search')
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @OptionalAuth()
  @Get()
  @RateLimit({ name: 'search', limit: 120, windowSeconds: 60, by: ['ip'] })
  query(@Query() q: SearchQueryDto, @CurrentUser() user?: AuthUser) {
    return this.search.search(q, user?.sub);
  }

  @OptionalAuth()
  @Get('suggest')
  @RateLimit({ name: 'suggest', limit: 240, windowSeconds: 60, by: ['ip'] })
  suggest(@Query() q: SuggestQueryDto) {
    return this.search.suggest(q.q);
  }
}

/** The storefront home page and the header's destinations menu, built from the database. */
class FinderMatchDto {
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsString() @MaxLength(80) destination?: string;
  @IsOptional() @IsString() @MaxLength(7) month?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) minPaise?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) maxPaise?: number;
  @IsOptional() @IsString() @MaxLength(20) mood?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) nightsMin?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) nightsMax?: number;
}

@ApiTags('home')
@Public()
@Controller('home')
export class HomeController {
  constructor(private readonly home: HomeService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300')
  @RateLimit({ name: 'home', limit: 240, windowSeconds: 60, by: ['ip'] })
  feed() {
    return this.home.feed();
  }

  @Get('finder')
  @Header('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300')
  @RateLimit({ name: 'home-finder', limit: 240, windowSeconds: 60, by: ['ip'] })
  finder() {
    return this.home.finderOptions();
  }

  @Get('finder/match')
  @RateLimit({ name: 'home-finder-match', limit: 120, windowSeconds: 60, by: ['ip'] })
  finderMatch(@Query() q: FinderMatchDto) {
    return this.home.finderMatch(q);
  }

  @Get('menu')
  @Header('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300')
  @RateLimit({ name: 'home-menu', limit: 240, windowSeconds: 60, by: ['ip'] })
  menu() {
    return this.home.menu();
  }
}

@ApiTags('admin-search')
@ApiBearerAuth()
@Roles('ADMIN', 'CONTENT_EDITOR')
@Controller('admin/search')
export class SearchAdminController {
  constructor(
    private readonly search: SearchService,
    private readonly indexer: IndexerService,
    @Inject(SEARCH_ENGINE) private readonly engine: SearchEngine,
  ) {}

  @Get('omni')
  @Roles(...STAFF_ROLES)
  omni(@Query('q') q?: string) {
    return this.search.omniSearch(q);
  }

  @Get('synonyms')
  synonyms() {
    return this.search.listSynonyms();
  }

  @Post('synonyms')
  create(@CurrentUser() user: AuthUser, @Body() dto: SynonymDto) {
    return this.search.saveSynonym(user, undefined, dto);
  }

  @Put('synonyms/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SynonymDto) {
    return this.search.saveSynonym(user, id, dto);
  }

  @Delete('synonyms/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.search.deleteSynonym(user, id);
  }

  @Get('ranking')
  ranking() {
    return this.search.weights();
  }

  @Put('ranking')
  setRanking(@CurrentUser() user: AuthUser, @Body() dto: WeightsDto) {
    return this.search.setWeights(user, dto);
  }

  @Get('zero-results')
  zero(@Query() q: ZeroResultsDto) {
    return this.search.zeroResults(q.days);
  }

  @Post('reindex')
  @HttpCode(200)
  reindex() {
    return this.indexer.reindexAll();
  }

  @Get('health')
  async health() {
    return { engine: this.engine.name, documents: await this.engine.count().catch(() => -1) };
  }
}

@Injectable()
class SearchEventsHandler {
  constructor(
    private readonly indexer: IndexerService,
    private readonly inventory: InventoryService,
  ) {}

  @OnDomainEvent('catalogue.published')
  async onPublished(e: DomainEvent<'catalogue.published'>): Promise<void> {
    const type = toDocType(e.payload.entityType);
    if (type) await this.indexer.reindexOne(type, e.payload.entityId);
  }

  @OnDomainEvent('catalogue.unpublished')
  async onUnpublished(e: DomainEvent<'catalogue.unpublished'>): Promise<void> {
    const type = toDocType(e.payload.entityType);
    if (type) await this.indexer.removeOne(type, e.payload.entityId);
  }

  /** Seat counts changed: sold-out / low-stock badges must follow. */
  @OnDomainEvent('inventory.low', 'inventory.soldout', 'inventory.released')
  async onStock(e: DomainEvent<'inventory.low' | 'inventory.soldout' | 'inventory.released'>): Promise<void> {
    const dep = await this.inventory.getDeparture(e.payload.departureId);
    if (dep) await this.indexer.refreshStock(dep.itemType, dep.itemId);
  }
}

const toDocType = (entityType: string): SearchDocType | undefined => (entityType === 'property' ? 'stay' : (SEARCH_DOC_TYPES as readonly string[]).includes(entityType) ? (entityType as SearchDocType) : undefined);

@Module({
  imports: [CatalogueModule, InventoryModule, BookingModule, PricingModule, ReviewsModule, OffersModule],
  controllers: [SearchController, HomeController, SearchAdminController],
  providers: [
    SearchService,
    HomeService,
    IndexerService,
    SearchEventsHandler,
    InMemorySearchEngine,
    OpenSearchEngine,
    {
      provide: SEARCH_ENGINE,
      inject: [APP_CONFIG, InMemorySearchEngine, OpenSearchEngine],
      useFactory: (cfg: AppConfig, memory: InMemorySearchEngine, os: OpenSearchEngine): SearchEngine => (cfg.OPENSEARCH_URL ? os : memory),
    },
  ],
  exports: [SearchService, IndexerService],
})
export class SearchModule {}
