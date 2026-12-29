import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { CacheService } from '../../../common/cache/cache.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { ENTITY_ROUTES, ENTITY_TYPES, EntityType, entitySchemas, gallerySchema, TITLE_FIELD } from '../domain/entities';
import { PageBlock, validateBlocks } from '../domain/page-blocks';
import { slugify, uniqueSlug } from '../domain/slug';

/** Minimal shape of a Prisma model delegate; the six content tables share these operations. */
interface Delegate {
  findUnique(args: unknown): Promise<Record<string, unknown> | null>;
  findFirst(args: unknown): Promise<Record<string, unknown> | null>;
  findMany(args: unknown): Promise<Array<Record<string, unknown>>>;
  create(args: unknown): Promise<Record<string, unknown>>;
  update(args: unknown): Promise<Record<string, unknown>>;
  count(args: unknown): Promise<number>;
}

const delegateOf = (client: PrismaService | Tx, type: EntityType): Delegate =>
  (client as unknown as Record<string, Delegate>)[type]!;

const PUBLIC_PATH: Record<EntityType, (slug: string) => string> = {
  destination: (s) => `/destinations/${s}`,
  package: (s) => `/packages/${s}`,
  experience: (s) => `/experiences/${s}`,
  event: (s) => `/events/${s}`,
  collection: (s) => `/collections/${s}`,
  page: (s) => `/${s}`,
};

export const cacheTagsFor = (type: EntityType, slug?: string): string[] => [
  `catalogue:list:${type}`,
  'catalogue:sitemap',
  ...(slug ? [`catalogue:${type}:${slug}`] : []),
];

export interface ListQuery {
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  q?: string;
  page?: number;
  pageSize?: number;
}

@Injectable()
export class CatalogueAdminService {
  private readonly logger = new Logger(CatalogueAdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly policy: PolicyService,
    private readonly cache: CacheService,
  ) {}

  parseType(segment: string): EntityType {
    const type = ENTITY_ROUTES[segment];
    if (!type) throw new AppError('NOT_FOUND', `Unknown content type "${segment}"`);
    return type;
  }

  async create(actor: AuthUser, type: EntityType, input: unknown) {
    const data = this.parse(type, input, false) as Record<string, unknown>;
    if (type === 'page') data.blocks = this.assertBlocks(data.blocks);
    const id = uuid7();
    try {
      const row = await this.prisma.inTransaction(async (tx) => {
        const created = await delegateOf(tx, type).create({ data: { ...data, id, status: 'DRAFT' } });
        await this.audit.record(
          { actorId: actor.sub, action: `catalogue.${type}.create`, entityType: type, entityId: id, after: created },
          tx,
        );
        return created;
      });
      return row;
    } catch (err) {
      throw this.mapUnique(err);
    }
  }

  /** Suggests a free slug for a title (used by the admin form). */
  async suggestSlug(type: EntityType, title: string): Promise<{ slug: string }> {
    const base = slugify(title);
    const rows = await delegateOf(this.prisma, type).findMany({
      where: { slug: { startsWith: base } },
      select: { slug: true },
      take: 200,
    });
    return { slug: uniqueSlug(base, new Set(rows.map((r) => r.slug as string))) };
  }

  /** Saves edits as a draft; the live row is untouched until publish. */
  async saveDraft(actor: AuthUser, type: EntityType, id: string, patch: unknown) {
    await this.mustExist(type, id);
    const data = this.parse(type, patch, true) as Record<string, unknown>;
    if (type === 'page' && data.blocks !== undefined) data.blocks = this.assertBlocks(data.blocks);

    const open = await this.prisma.contentDraft.findFirst({
      where: { entityType: type, entityId: id, status: { in: ['DRAFT', 'SCHEDULED'] } },
      orderBy: { createdAt: 'desc' },
    });
    const merged = { ...((open?.data as Record<string, unknown> | undefined) ?? {}), ...data };
    const draft = open
      ? await this.prisma.contentDraft.update({
          where: { id: open.id },
          // Editing cancels a pending schedule: the new content must be re-approved.
          data: { data: merged as Prisma.InputJsonValue, version: { increment: 1 }, status: 'DRAFT', publishAt: null },
        })
      : await this.prisma.contentDraft.create({
          data: { id: uuid7(), entityType: type, entityId: id, data: merged as Prisma.InputJsonValue, authorId: actor.sub },
        });
    await this.audit.record({
      actorId: actor.sub,
      action: `catalogue.${type}.draft`,
      entityType: type,
      entityId: id,
      before: open?.data,
      after: merged,
    });
    return draft;
  }

  async publish(actor: AuthUser, type: EntityType, id: string, publishAt?: Date) {
    this.policy.assert(actor, 'catalogue:publish');
    await this.mustExist(type, id);
    const draft = await this.prisma.contentDraft.findFirst({
      where: { entityType: type, entityId: id, status: { in: ['DRAFT', 'SCHEDULED'] } },
      orderBy: { createdAt: 'desc' },
    });

    if (publishAt && publishAt.getTime() > Date.now() + 5_000) {
      const target =
        draft ??
        (await this.prisma.contentDraft.create({
          data: { id: uuid7(), entityType: type, entityId: id, data: {}, authorId: actor.sub },
        }));
      // Validate now so a scheduled publish cannot fail later on invalid content.
      await this.previewPublish(type, id, target.data as Record<string, unknown>);
      await this.prisma.contentDraft.update({ where: { id: target.id }, data: { status: 'SCHEDULED', publishAt } });
      await this.audit.record({
        actorId: actor.sub,
        action: `catalogue.${type}.schedule`,
        entityType: type,
        entityId: id,
        after: { publishAt },
      });
      return { status: 'SCHEDULED' as const, publishAt };
    }

    const row = await this.applyPublish(type, id, draft ? { id: draft.id, data: draft.data as Record<string, unknown> } : undefined, actor.sub);
    return { status: 'PUBLISHED' as const, entity: row };
  }

  /** Called every minute by the worker: publishes drafts whose time has come. */
  async publishDue(now = new Date()): Promise<number> {
    const due = await this.prisma.contentDraft.findMany({
      where: { entityType: { in: [...ENTITY_TYPES] }, status: 'SCHEDULED', publishAt: { lte: now } },
      orderBy: { publishAt: 'asc' },
      take: 50,
    });
    let published = 0;
    for (const draft of due) {
      try {
        await this.applyPublish(draft.entityType as EntityType, draft.entityId!, { id: draft.id, data: draft.data as Record<string, unknown> }, draft.authorId);
        published++;
      } catch (err) {
        this.logger.error(`scheduled publish failed for ${draft.entityType}#${draft.entityId}: ${(err as Error).message}`);
        await this.prisma.contentDraft.update({ where: { id: draft.id }, data: { status: 'DRAFT', publishAt: null } });
      }
    }
    return published;
  }

  async unpublish(actor: AuthUser, type: EntityType, id: string) {
    this.policy.assert(actor, 'catalogue:publish');
    const before = await this.mustExist(type, id);
    await this.prisma.inTransaction(async (tx) => {
      await delegateOf(tx, type).update({ where: { id }, data: { status: 'DRAFT', publishedAt: null } });
      await this.outbox.publish(tx, {
        name: 'catalogue.unpublished',
        payload: { entityType: type, entityId: id, slug: before.slug as string },
        aggregateType: type,
        aggregateId: id,
      });
      await this.audit.record({ actorId: actor.sub, action: `catalogue.${type}.unpublish`, entityType: type, entityId: id, before }, tx);
    });
    await this.cache.invalidateTags(...cacheTagsFor(type, before.slug as string));
  }

  /** Soft delete only: catalogue rows may be referenced by past bookings. */
  async archive(actor: AuthUser, type: EntityType, id: string) {
    const before = await this.mustExist(type, id);
    await this.prisma.inTransaction(async (tx) => {
      await delegateOf(tx, type).update({ where: { id }, data: { status: 'ARCHIVED', deletedAt: new Date() } });
      await this.outbox.publish(tx, {
        name: 'catalogue.unpublished',
        payload: { entityType: type, entityId: id, slug: before.slug as string },
        aggregateType: type,
        aggregateId: id,
      });
      await this.audit.record({ actorId: actor.sub, action: `catalogue.${type}.archive`, entityType: type, entityId: id, before }, tx);
    });
    await this.cache.invalidateTags(...cacheTagsFor(type, before.slug as string));
  }

  async get(type: EntityType, id: string) {
    const entity = await this.mustExist(type, id);
    const draft = await this.prisma.contentDraft.findFirst({
      where: { entityType: type, entityId: id, status: { in: ['DRAFT', 'SCHEDULED'] } },
      orderBy: { createdAt: 'desc' },
    });
    return { entity, draft };
  }

  async list(type: EntityType, q: ListQuery) {
    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(100, q.pageSize ?? 25);
    const titleField = TITLE_FIELD[type];
    const where: Record<string, unknown> = {
      ...(q.status ? { status: q.status } : { deletedAt: null }),
      ...(q.q ? { [titleField]: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const delegate = delegateOf(this.prisma, type);
    const [items, total] = await Promise.all([
      delegate.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      delegate.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  // -- sub-resources --------------------------------------------------------

  async setPackageDays(
    actor: AuthUser,
    packageId: string,
    days: Array<{ dayNumber: number; title: string; description?: string; propertyId?: string; activities?: unknown }>,
  ) {
    await this.mustExist('package', packageId);
    const numbers = days.map((d) => d.dayNumber);
    if (new Set(numbers).size !== numbers.length) throw new AppError('VALIDATION_FAILED', 'Duplicate dayNumber');
    await this.prisma.inTransaction(async (tx) => {
      await tx.packageDay.deleteMany({ where: { packageId } });
      await tx.packageDay.createMany({
        data: days.map((d) => ({
          id: uuid7(),
          packageId,
          dayNumber: d.dayNumber,
          title: d.title,
          description: d.description,
          propertyId: d.propertyId,
          activities: (d.activities ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        })),
      });
      await this.audit.record({ actorId: actor.sub, action: 'catalogue.package.days', entityType: 'package', entityId: packageId, after: days }, tx);
    });
  }


  /** The day-by-day plan of an event. Saving replaces the whole itinerary. */
  async setEventDays(actor: AuthUser, eventId: string, days: Array<{ dayNumber: number; title: string; description?: string }>) {
    await this.mustExist('event', eventId);
    const numbers = new Set(days.map((d) => d.dayNumber));
    if (numbers.size !== days.length) throw new AppError('VALIDATION_FAILED', 'Each day number must appear once');
    await this.prisma.inTransaction(async (tx) => {
      await tx.eventDay.deleteMany({ where: { eventId } });
      await tx.eventDay.createMany({
        data: days.map((d) => ({ id: uuid7(), eventId, dayNumber: d.dayNumber, title: d.title, description: d.description })),
      });
      await this.audit.record({ actorId: actor.sub, action: 'catalogue.event.days', entityType: 'event', entityId: eventId, after: days }, tx);
    });
    const row = await this.prisma.event.findUnique({ where: { id: eventId }, select: { slug: true } });
    if (row) await this.cache.invalidateTags(...cacheTagsFor('event', row.slug));
  }

  /**
   * How many places the event has, and how many are gone. An event with no row here sells without a limit,
   * which is how every event behaved before seats existed.
   */
  async getEventSeats(eventId: string) {
    const ev = await this.prisma.event.findUnique({ where: { id: eventId }, select: { startDate: true } });
    if (!ev) throw new AppError('NOT_FOUND', 'Event not found');
    const departure = await this.prisma.departure.findFirst({ where: { itemType: 'EVENT', itemId: eventId }, include: { capacity: true } });
    if (!departure?.capacity) return { total: null, sold: 0, held: 0, available: null, status: departure?.status ?? null };
    const c = departure.capacity;
    return { total: c.total, sold: c.sold, held: c.held, available: Math.max(0, c.total - c.sold - c.held), status: departure.status };
  }

  /** Sets the number of places. The event's own departure is created the first time, then resized. */
  async setEventSeats(actor: AuthUser, eventId: string, total: number) {
    const ev = await this.prisma.event.findUnique({ where: { id: eventId }, select: { startDate: true, endDate: true } });
    if (!ev) throw new AppError('NOT_FOUND', 'Event not found');
    if (!Number.isInteger(total) || total < 0 || total > 100_000) throw new AppError('VALIDATION_FAILED', 'Places must be a whole number up to 1,00,000');
    const existing = await this.prisma.departure.findFirst({ where: { itemType: 'EVENT', itemId: eventId }, include: { capacity: true } });
    if (existing) {
      const taken = (existing.capacity?.sold ?? 0) + (existing.capacity?.held ?? 0);
      if (total < taken) throw new AppError('VALIDATION_FAILED', `${taken} place(s) are already taken, so the total cannot go below that`);
      await this.prisma.batchCapacity.upsert({
        where: { departureId: existing.id },
        create: { departureId: existing.id, total },
        update: { total },
      });
    } else {
      const id = uuid7();
      await this.prisma.departure.create({ data: { id, itemType: 'EVENT', itemId: eventId, date: ev.startDate, endDate: ev.endDate, capacity: { create: { total } } } });
    }
    await this.audit.record({ actorId: actor.sub, action: 'catalogue.event.seats', entityType: 'event', entityId: eventId, after: { total } });
    const row = await this.prisma.event.findUnique({ where: { id: eventId }, select: { slug: true } });
    if (row) await this.cache.invalidateTags(...cacheTagsFor('event', row.slug));
    return this.getEventSeats(eventId);
  }

  /** The event's itinerary for the admin editor, in day order. */
  async getEventDays(eventId: string) {
    const days = await this.prisma.eventDay.findMany({ where: { eventId }, orderBy: { dayNumber: 'asc' } });
    return days.map((d) => ({ dayNumber: d.dayNumber, title: d.title, description: d.description }));
  }

  async createBatch(
    actor: AuthUser,
    input: { packageId?: string; experienceId?: string; label?: string; startDate: string; endDate?: string },
  ) {
    if ([input.packageId, input.experienceId].filter(Boolean).length !== 1) {
      throw new AppError('VALIDATION_FAILED', 'Provide exactly one of packageId or experienceId');
    }
    if (input.packageId) await this.mustExist('package', input.packageId);
    if (input.experienceId) await this.mustExist('experience', input.experienceId);
    const batch = await this.prisma.batch.create({
      data: {
        id: uuid7(),
        packageId: input.packageId,
        experienceId: input.experienceId,
        label: input.label,
        startDate: new Date(input.startDate),
        endDate: input.endDate ? new Date(input.endDate) : undefined,
      },
    });
    await this.audit.record({ actorId: actor.sub, action: 'catalogue.batch.create', entityType: 'batch', entityId: batch.id, after: batch });
    return batch;
  }

  async publishBatch(actor: AuthUser, batchId: string, published: boolean) {
    this.policy.assert(actor, 'catalogue:publish');
    const batch = await this.prisma.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    if (!batch) throw new AppError('NOT_FOUND', 'Batch not found');
    const parentType: EntityType = batch.packageId ? 'package' : 'experience';
    const parentId = (batch.packageId ?? batch.experienceId)!;
    await this.prisma.inTransaction(async (tx) => {
      await tx.batch.update({ where: { id: batchId }, data: { status: published ? 'PUBLISHED' : 'DRAFT' } });
      await this.outbox.publish(tx, {
        name: 'catalogue.published',
        payload: { entityType: parentType, entityId: parentId },
        aggregateType: parentType,
        aggregateId: parentId,
      });
    });
    const parent = await delegateOf(this.prisma, parentType).findUnique({ where: { id: parentId } });
    await this.cache.invalidateTags(...cacheTagsFor(parentType, parent?.slug as string | undefined));
  }

  async addPickupPoint(
    actor: AuthUser,
    batchId: string,
    input: { name: string; address?: string; lat?: number; lng?: number; pickupTime?: string },
  ) {
    const batch = await this.prisma.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    if (!batch) throw new AppError('NOT_FOUND', 'Batch not found');
    const point = await this.prisma.pickupPoint.create({ data: { id: uuid7(), batchId, ...input } });
    await this.audit.record({ actorId: actor.sub, action: 'catalogue.pickup.create', entityType: 'pickup_point', entityId: point.id, after: point });
    return point;
  }

  async setPhotos(
    actor: AuthUser,
    productType: 'PACKAGE' | 'EXPERIENCE',
    productId: string,
    input: { heroMediaId?: string | null; gallery: Array<{ mediaId: string; caption?: string }> },
  ): Promise<void> {
    const photos = this.parsePhotos(input);
    const data = { gallery: (photos.gallery ?? []) as Prisma.InputJsonValue, heroMediaId: photos.heroMediaId ?? null };
    const type = productType === 'PACKAGE' ? 'package' : 'experience';
    const before = await this.mustExist(type, productId);
    await this.prisma.inTransaction(async (tx) => {
      await delegateOf(tx, type).update({ where: { id: productId }, data });
      await this.audit.record({ actorId: actor.sub, action: `catalogue.${type}.photos`, entityType: type, entityId: productId, before: { gallery: before.gallery, heroMediaId: before.heroMediaId }, after: data }, tx);
      if (before.status === 'PUBLISHED') {
        await this.outbox.publish(tx, { name: 'catalogue.published', payload: { entityType: type, entityId: productId, slug: before.slug as string }, aggregateType: type, aggregateId: productId });
      }
    });
    await this.cache.invalidateTags(...cacheTagsFor(type, before.slug as string));
  }

  // -- internals ------------------------------------------------------------

  private parsePhotos(input: { heroMediaId?: string | null; gallery?: unknown }): { heroMediaId?: string | null; gallery?: Array<{ mediaId: string; caption?: string }> } {
    const gallery = input.gallery === undefined ? undefined : gallerySchema.safeParse(input.gallery);
    if (gallery && !gallery.success) throw new AppError('VALIDATION_FAILED', 'Invalid photos', { errors: gallery.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    if (input.heroMediaId && !/^[0-9a-f-]{36}$/i.test(input.heroMediaId)) throw new AppError('VALIDATION_FAILED', 'Invalid cover photo');
    return { heroMediaId: input.heroMediaId, gallery: gallery?.data };
  }

  /** Applies a draft (or the current row) and flips the entity to PUBLISHED. */
  private async applyPublish(
    type: EntityType,
    id: string,
    draft: { id: string; data: Record<string, unknown> } | undefined,
    actorId: string,
  ) {
    const { data, before } = await this.previewPublish(type, id, draft?.data ?? {});
    const newSlug = data.slug as string;

    const row = await this.prisma.inTransaction(async (tx) => {
      const updated = await delegateOf(tx, type).update({
        where: { id },
        data: { ...data, status: 'PUBLISHED', publishedAt: new Date() },
      });
      if (draft) {
        await tx.contentDraft.update({ where: { id: draft.id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
      }
      // A renamed slug of a live page keeps old links and SEO alive.
      const oldSlug = before.slug as string;
      if (before.status === 'PUBLISHED' && oldSlug !== newSlug) {
        const fromPath = PUBLIC_PATH[type](oldSlug);
        await tx.redirect.upsert({
          where: { fromPath },
          create: { id: uuid7(), fromPath, toPath: PUBLIC_PATH[type](newSlug) },
          update: { toPath: PUBLIC_PATH[type](newSlug) },
        });
      }
      await this.outbox.publish(tx, {
        name: 'catalogue.published',
        payload: { entityType: type, entityId: id, slug: newSlug },
        aggregateType: type,
        aggregateId: id,
      });
      await this.audit.record(
        { actorId, action: `catalogue.${type}.publish`, entityType: type, entityId: id, before, after: updated },
        tx,
      );
      return updated;
    });
    await this.cache.invalidateTags(...cacheTagsFor(type, before.slug as string), ...cacheTagsFor(type, newSlug));
    return row;
  }

  /** Merges draft over the live row and validates the result as a complete entity. */
  private async previewPublish(type: EntityType, id: string, patch: Record<string, unknown>) {
    const before = await this.mustExist(type, id);
    const schema = entitySchemas[type] as z.ZodObject<z.ZodRawShape>;
    const current: Record<string, unknown> = {};
    for (const key of Object.keys(schema.shape)) {
      const v = before[key];
      if (v !== null && v !== undefined) current[key] = v;
    }
    const parsed = schema.safeParse({ ...current, ...patch });
    if (!parsed.success) {
      throw new AppError('VALIDATION_FAILED', 'Content is incomplete or invalid; fix before publishing', {
        errors: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    const data = parsed.data as Record<string, unknown>;
    if (type === 'page') data.blocks = this.assertBlocks(data.blocks);
    return { data, before };
  }

  private parse(type: EntityType, input: unknown, partial: boolean): unknown {
    const base = entitySchemas[type] as z.ZodObject<z.ZodRawShape>;
    const result = (partial ? base.partial().strict() : base.strict()).safeParse(input);
    if (!result.success) {
      throw new AppError('VALIDATION_FAILED', 'Invalid content', {
        errors: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (type === 'event') return this.eventDates(result.data as Record<string, unknown>);
    return result.data;
  }

  /**
   * An event's dates arrive as YYYY-MM-DD; the column is a date, so they are stored at midnight UTC. Doing it here
   * covers creating, drafting and publishing alike. An event that ends before it starts is refused.
   */
  private eventDates(data: Record<string, unknown>): Record<string, unknown> {
    const out = { ...data };
    for (const key of ['startDate', 'endDate']) {
      if (typeof out[key] === 'string') out[key] = new Date(`${out[key] as string}T00:00:00.000Z`);
    }
    // The booking window is a moment, not a day: a bare date means the start of that day.
    for (const key of ['salesOpenAt', 'salesCloseAt']) {
      const v = out[key];
      if (typeof v === 'string') out[key] = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00.000Z` : v);
    }
    const from = out.startDate instanceof Date ? out.startDate : undefined;
    const to = out.endDate instanceof Date ? out.endDate : undefined;
    if (from && to && to < from) throw new AppError('VALIDATION_FAILED', 'The event cannot end before it starts');
    return out;
  }

  /** Validates page blocks and returns them cleaned (rich text sanitised), ready to store. */
  assertBlocks(blocks: unknown): PageBlock[] {
    const r = validateBlocks(blocks);
    if (!r.ok) throw new AppError('CAT_BLOCK_INVALID', undefined, { errors: r.issues });
    return r.blocks;
  }

  private async mustExist(type: EntityType, id: string): Promise<Record<string, unknown>> {
    const row = await delegateOf(this.prisma, type).findFirst({ where: { id, deletedAt: null } });
    if (!row) throw new AppError('NOT_FOUND', `${type} not found`);
    return row;
  }

  private mapUnique(err: unknown): unknown {
    if ((err as { code?: string }).code === 'P2002') return new AppError('CAT_SLUG_TAKEN');
    return err;
  }
}

export { ENTITY_TYPES };
