import { z } from 'zod';
import { cleanRichText } from './rich-text';

/**
 * CMS page blocks are stored as JSON and validated against these schemas on every write, so a broken block can never
 * reach the storefront. Rich text is cleaned here too (scripts, event handlers and javascript: links removed) before it
 * is saved: the storefront cleans it again when it renders, so neither side has to trust the other.
 */

/** Same-site paths, http(s), mailto: and tel: only. javascript:, data: and protocol-relative links are refused. */
export const isSafeHref = (href: string): boolean => {
  const h = href.trim();
  if (h.startsWith('/')) return !h.startsWith('//') && !h.startsWith('/\\');
  if (h.startsWith('#')) return true;
  return /^(https?:\/\/[^\s]+|mailto:[^\s]+|tel:\+?[\d\s()-]+)$/i.test(h);
};

const media = z.object({ mediaId: z.string().uuid(), alt: z.string().max(200).optional() });
const link = z.object({
  label: z.string().min(1).max(60),
  href: z.string().max(300).refine(isSafeHref, 'Links must start with /, https://, mailto: or tel:'),
});

export const blockSchemas = {
  hero: z.object({
    type: z.literal('hero'),
    heading: z.string().min(1).max(120),
    subheading: z.string().max(240).optional(),
    image: media.optional(),
    cta: link.optional(),
  }),
  heading: z.object({
    type: z.literal('heading'),
    text: z.string().min(1).max(160),
    /** h2 (section) or h3 (sub-section); the page title is the only h1. */
    level: z.union([z.literal(2), z.literal(3)]).optional(),
  }),
  richText: z.object({
    type: z.literal('richText'),
    html: z.string().max(20_000), // cleaned on save (see cleanBlocks) and again by the web renderer
  }),
  image: z.object({
    type: z.literal('image'),
    image: media,
    caption: z.string().max(200).optional(),
    /** normal: the text column; wide: the full content width. */
    size: z.enum(['normal', 'wide']).optional(),
  }),
  gallery: z.object({
    type: z.literal('gallery'),
    images: z.array(media).min(1).max(30),
  }),
  cta: z.object({
    type: z.literal('cta'),
    heading: z.string().min(1).max(120),
    body: z.string().max(400).optional(),
    button: link,
  }),
  packageGrid: z.object({
    type: z.literal('packageGrid'),
    heading: z.string().max(120).optional(),
    packageIds: z.array(z.string().uuid()).min(1).max(24),
  }),
  destinationGrid: z.object({
    type: z.literal('destinationGrid'),
    heading: z.string().max(120).optional(),
    destinationIds: z.array(z.string().uuid()).min(1).max(24),
  }),
  /** A curated collection (packages, experiences, cruises, stays) managed under Content > Collections. */
  collection: z.object({
    type: z.literal('collection'),
    heading: z.string().max(120).optional(),
    collectionId: z.string().uuid(),
    limit: z.number().int().min(1).max(24).optional(),
  }),
  faq: z.object({
    type: z.literal('faq'),
    items: z.array(z.object({ question: z.string().min(1).max(200), answer: z.string().min(1).max(2000) })).min(1).max(30),
  }),
  testimonial: z.object({
    type: z.literal('testimonial'),
    quote: z.string().min(1).max(500),
    author: z.string().min(1).max(80),
  }),
} as const;

export const blockSchema = z.discriminatedUnion('type', [
  blockSchemas.hero,
  blockSchemas.heading,
  blockSchemas.richText,
  blockSchemas.image,
  blockSchemas.gallery,
  blockSchemas.cta,
  blockSchemas.packageGrid,
  blockSchemas.destinationGrid,
  blockSchemas.collection,
  blockSchemas.faq,
  blockSchemas.testimonial,
]);

export const blocksSchema = z.array(blockSchema).max(60);

export type PageBlock = z.infer<typeof blockSchema>;
export const BLOCK_TYPES = blockSchema.options.map((o) => o.shape.type.value);

export interface BlockIssue {
  path: string;
  message: string;
}

/** Validates the blocks and returns them cleaned (rich text sanitised), ready to store. */
export function validateBlocks(input: unknown): { ok: true; blocks: PageBlock[] } | { ok: false; issues: BlockIssue[] } {
  const parsed = blocksSchema.safeParse(input);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
  return { ok: true, blocks: cleanBlocks(parsed.data) };
}

export function cleanBlocks(blocks: PageBlock[]): PageBlock[] {
  return blocks.map((b) => (b.type === 'richText' ? { ...b, html: cleanRichText(b.html) } : b));
}

/** Every media id the blocks show, so the storefront gets their URLs and sizes in one go. */
export function blockMediaIds(blocks: PageBlock[]): string[] {
  const ids: string[] = [];
  for (const b of blocks) {
    if (b.type === 'hero' && b.image) ids.push(b.image.mediaId);
    if (b.type === 'image') ids.push(b.image.mediaId);
    if (b.type === 'gallery') ids.push(...b.images.map((i) => i.mediaId));
  }
  return [...new Set(ids)];
}

export function blockCollectionIds(blocks: PageBlock[]): string[] {
  return [...new Set(blocks.flatMap((b) => (b.type === 'collection' ? [b.collectionId] : [])))];
}
