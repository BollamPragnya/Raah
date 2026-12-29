import { z } from 'zod';
import { blocksSchema } from './page-blocks';

export const ENTITY_TYPES = ['destination', 'package', 'experience', 'event', 'collection', 'page'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

/** URL segment -> entity type (the storefront says "stays", the table is "properties"). */
export const ENTITY_ROUTES: Record<string, EntityType> = {
  destinations: 'destination',
  packages: 'package',
  experiences: 'experience',
  events: 'event',
  collections: 'collection',
  pages: 'page',
};

const slug = z.string().min(1).max(160).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'lowercase letters, digits and hyphens');
const uuid = z.string().uuid();
const json = z.record(z.unknown()).or(z.array(z.unknown()));
const price = z.number().int().min(0).max(2_000_000_000);
/** Photos and videos shown on the detail page; each id is a Media row uploaded through the admin. */
export const gallerySchema = z.array(z.object({ mediaId: uuid, caption: z.string().max(200).optional() })).max(40);
const gallery = gallerySchema;
/** Places covered on the trip ("what you will explore"). */
const highlights = z.array(z.object({ name: z.string().min(1).max(120), description: z.string().max(600).optional(), mediaId: uuid.optional() })).max(40);
/**
 * A calendar day on an event. The admin sends YYYY-MM-DD; publishing re-validates the row as it was stored, where the
 * same field comes back from the database as a Date. Both are accepted so a saved event can be published.
 */
const eventDay = z.union([
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD'),
  // A saved draft is JSON, so the same value comes back as a full ISO timestamp.
  z.string().datetime({ offset: true }),
  z.date(),
]);

/** Editable fields per entity. `.partial()` of these validates drafts. */
export const entitySchemas = {
  destination: z.object({
    slug,
    name: z.string().min(1).max(120),
    country: z.string().min(2).max(80),
    region: z.string().max(80).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    summary: z.string().max(500).optional(),
    description: json.optional(),
    heroMediaId: uuid.optional(),
    gallery: gallery.optional(),
    highlights: highlights.optional(),
    sortOrder: z.number().int().optional(),
  }),
  package: z.object({
    slug,
    title: z.string().min(1).max(160),
    summary: z.string().max(500).optional(),
    description: json.optional(),
    destinationId: uuid,
    durationDays: z.number().int().min(1).max(120),
    durationNights: z.number().int().min(0).max(120).optional(),
    basePricePaise: price,
    originalPricePaise: price.nullable().optional(),
    currency: z.string().length(3).optional(),
    isInternational: z.boolean().optional(),
    tags: z.array(z.string().max(40)).max(30).optional(),
    inclusions: z.array(z.string().max(200)).max(50).optional(),
    exclusions: z.array(z.string().max(200)).max(50).optional(),
    heroMediaId: uuid.optional(),
    gallery: gallery.optional(),
    highlights: highlights.optional(),
    customisationGraph: z
      .object({
        slots: z
          .array(
            z.object({
              id: z.string().min(1).max(40),
              dayNumber: z.number().int().min(1),
              kind: z.enum(['STAY', 'ACTIVITY', 'TRANSFER']),
              defaultOptionId: z.string(),
              options: z
                .array(
                  z.object({
                    id: z.string().min(1).max(40),
                    label: z.string().max(120),
                    refType: z.string().optional(),
                    refId: z.string().optional(),
                    costPaise: price,
                  }),
                )
                .min(1),
            }),
          )
          .max(100),
      })
      .superRefine((g, ctx) => {
        // The customiser prices swaps against each slot's default: it must exist and ids must be unique.
        const seen = new Set<string>();
        g.slots.forEach((s, i) => {
          if (seen.has(s.id)) ctx.addIssue({ code: 'custom', path: ['slots', i, 'id'], message: `duplicate slot id ${s.id}` });
          seen.add(s.id);
          if (!s.options.some((o) => o.id === s.defaultOptionId)) ctx.addIssue({ code: 'custom', path: ['slots', i, 'defaultOptionId'], message: 'default option must be one of the options' });
          if (new Set(s.options.map((o) => o.id)).size !== s.options.length) ctx.addIssue({ code: 'custom', path: ['slots', i, 'options'], message: 'option ids must be unique' });
        });
      })
      .optional(),
  }),
  experience: z.object({
    slug,
    title: z.string().min(1).max(160),
    summary: z.string().max(500).optional(),
    description: json.optional(),
    destinationId: uuid,
    durationHours: z.number().min(0).max(240).optional(),
    basePricePaise: price,
    currency: z.string().length(3).optional(),
    tags: z.array(z.string().max(40)).max(30).optional(),
    heroMediaId: uuid.optional(),
    gallery: gallery.optional(),
    highlights: highlights.optional(),
  }),
  /** A dated trip built around a festival, concert, race or show. */
  event: z.object({
    slug,
    title: z.string().min(1).max(160),
    tagline: z.string().max(160).optional(),
    summary: z.string().max(500).optional(),
    description: json.optional(),
    destinationId: uuid,
    venue: z.string().max(160).optional(),
    startDate: eventDay,
    endDate: eventDay,
    durationDays: z.number().int().min(1).max(120),
    durationNights: z.number().int().min(0).max(120).optional(),
    basePricePaise: price,
    originalPricePaise: price.nullable().optional(),
    singleSupplementPaise: price.nullable().optional(),
    tripleSharingPaise: price.nullable().optional(),
    childPricePaise: price.nullable().optional(),
    currency: z.string().length(3).optional(),
    priceNote: z.string().max(200).optional(),
    salesOpenAt: z.union([z.string().datetime({ offset: true }), z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.date()]).nullable().optional(),
    salesCloseAt: z.union([z.string().datetime({ offset: true }), z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.date()]).nullable().optional(),
    isInternational: z.boolean().optional(),
    seatsNote: z.string().max(120).optional(),
    tags: z.array(z.string().max(40)).max(30).optional(),
    inclusions: z.array(z.string().max(200)).max(50).optional(),
    exclusions: z.array(z.string().max(200)).max(50).optional(),
    heroMediaId: uuid.optional(),
    gallery: gallery.optional(),
    highlights: highlights.optional(),
    sortOrder: z.number().int().optional(),
    featured: z.boolean().optional(),
  }),
  collection: z.object({
    slug,
    name: z.string().min(1).max(120),
    description: z.string().max(500).optional(),
    items: z
      .array(z.object({ itemType: z.enum(['package', 'experience', 'destination']), itemId: uuid, sortOrder: z.number().int().optional() }))
      .max(100),
  }),
  page: z.object({
    slug,
    title: z.string().min(1).max(160),
    blocks: blocksSchema,
    seo: z.object({ title: z.string().max(70).optional(), description: z.string().max(200).optional(), image: uuid.optional() }).optional(),
  }),
} satisfies Record<EntityType, z.ZodTypeAny>;

export type EntityInput<T extends EntityType> = z.infer<(typeof entitySchemas)[T]>;

/** Field that carries the human name of each entity (for audit/list views). */
export const TITLE_FIELD: Record<EntityType, string> = {
  destination: 'name',
  package: 'title',
  experience: 'title',
  event: 'title',
  collection: 'name',
  page: 'title',
};
