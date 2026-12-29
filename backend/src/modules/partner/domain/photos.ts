/** Pure rules for the photos a partner proposes for one of its products. */

export const PHOTO_PRODUCT_TYPES = ['PACKAGE', 'EXPERIENCE'] as const;
export type PhotoProductType = (typeof PHOTO_PRODUCT_TYPES)[number];

/** The product a listing of each kind becomes (for photo ownership checks on listing edits). */
export const PRODUCT_TYPE_FOR_LISTING: Record<string, PhotoProductType> = { experience: 'EXPERIENCE', package: 'PACKAGE' };

export interface PhotoItem {
  mediaId: string;
  caption?: string;
}

export const MAX_PHOTOS = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What is wrong with a proposed photo set, in words a partner understands. Empty when it is fine. */
export function photoSetIssues(input: { heroMediaId?: string | null; items: PhotoItem[] }): string[] {
  const issues: string[] = [];
  if (!Array.isArray(input.items) || input.items.length === 0) return ['Add at least one photo'];
  if (input.items.length > MAX_PHOTOS) issues.push(`Use at most ${MAX_PHOTOS} photos`);
  const ids = input.items.map((i) => i.mediaId);
  if (ids.some((id) => typeof id !== 'string' || !UUID.test(id))) issues.push('A photo is missing its upload');
  if (new Set(ids).size !== ids.length) issues.push('The same photo is used twice');
  if (input.items.some((i) => i.caption !== undefined && (typeof i.caption !== 'string' || i.caption.length > 200))) issues.push('Captions can be at most 200 characters');
  if (input.heroMediaId && !ids.includes(input.heroMediaId)) issues.push('The cover photo must be one of the photos');
  return issues;
}
