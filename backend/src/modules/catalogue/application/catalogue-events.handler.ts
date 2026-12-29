import { Injectable, OnModuleInit } from '@nestjs/common';
import { CacheService } from '../../../common/cache/cache.service';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { ENTITY_ROUTES, EntityType } from '../domain/entities';
import { WebRevalidator } from '../infrastructure/web-revalidator';
import { CatalogueAdminService, cacheTagsFor } from './catalogue-admin.service';

const SEGMENT: Record<EntityType, string> = Object.fromEntries(
  Object.entries(ENTITY_ROUTES).map(([segment, type]) => [type, segment]),
) as Record<EntityType, string>;

/**
 * Reacts to catalogue.published / unpublished: purge caches, rebuild the
 * sitemap, revalidate the storefront. (Search reindexing is the search
 * module's own consumer of the same event.)
 */
@Injectable()
export class CatalogueEventsHandler implements OnModuleInit {
  constructor(
    private readonly cache: CacheService,
    private readonly revalidator: WebRevalidator,
    private readonly scheduled: ScheduledJobs,
    private readonly admin: CatalogueAdminService,
  ) {}

  /** Scheduled publishing: the worker ticks every minute. */
  onModuleInit(): void {
    this.scheduled.register('catalogue.publish-due', '* * * * *', () => this.admin.publishDue());
  }

  @OnDomainEvent('catalogue.published', 'catalogue.unpublished')
  async onChanged(event: DomainEvent<'catalogue.published' | 'catalogue.unpublished'>): Promise<void> {
    const { entityType, slug } = event.payload;
    const type = entityType as EntityType;
    await this.cache.invalidateTags(...cacheTagsFor(type, slug));
    const segment = SEGMENT[type];
    if (!segment) return;
    const paths = type === 'page' && slug ? [`/${slug}`] : slug ? [`/${segment}/${slug}`, `/${segment}`] : [`/${segment}`];
    await this.revalidator.revalidate(['/', '/sitemap.xml', ...paths]);
  }
}
