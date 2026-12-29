/**
 * Rules behind the storefront home page. Pure functions: every section is built from catalogue data, live bookings and
 * real search queries, so nothing on the page is invented.
 */

export interface Mood {
  key: string;
  label: string;
  /** A product belongs to the mood when one of its tags contains one of these words. */
  words: string[];
}

export const MOODS: Mood[] = [
  { key: 'adventure', label: 'Adventure', words: ['adventure', 'trek', 'hiking', 'bike', 'rafting', 'mountain', 'camping', 'safari', 'dive', 'diving'] },
  { key: 'relaxing', label: 'Relaxing', words: ['beach', 'relax', 'wellness', 'spa', 'island', 'nature', 'backwater', 'slow'] },
  { key: 'romantic', label: 'Romantic', words: ['honeymoon', 'romantic', 'couple'] },
  { key: 'cultural', label: 'Cultural', words: ['culture', 'heritage', 'food', 'history', 'temple', 'city', 'art'] },
];

export const matchesMood = (tags: readonly string[], mood: Mood): boolean => tags.some((t) => mood.words.some((w) => t.toLowerCase().includes(w)));

/** Trip length buckets for "Pick what fits your plan". */
export const SHORT_BREAK_MAX_NIGHTS = 4;
export const LONG_HOLIDAY_MIN_NIGHTS = 7;

const clean = (q: string): string => q.trim().replace(/\s+/g, ' ');

/**
 * What people search for: the most frequent real queries that found something (at least `minCount` times),
 * topped up with phrases made from what we actually sell, so a new site still shows useful suggestions.
 */
export function popularSearches(
  logged: Array<{ query: string; count: number }>,
  catalogue: Array<{ destinationName: string; tags: readonly string[] }>,
  limit = 10,
  minCount = 2,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (q: string) => {
    const c = clean(q);
    const key = c.toLowerCase();
    if (c.length < 3 || c.length > 60 || seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push(c.charAt(0).toUpperCase() + c.slice(1));
  };
  for (const r of [...logged].sort((a, b) => b.count - a.count)) if (r.count >= minCount) add(r.query);
  for (const p of catalogue) {
    const phrase = PHRASES.find(([word]) => p.tags.some((t) => t.toLowerCase().includes(word)));
    add(phrase ? `${p.destinationName} ${phrase[1]}` : `${p.destinationName} holiday`);
  }
  return out;
}

const PHRASES: Array<[string, string]> = [
  ['honeymoon', 'honeymoon'],
  ['family', 'family trip'],
  ['beach', 'beach holiday'],
  ['adventure', 'adventure trip'],
  ['trek', 'trek'],
  ['heritage', 'heritage tour'],
  ['culture', 'culture trip'],
  ['food', 'food trail'],
  ['luxury', 'luxury escape'],
  ['nature', 'nature trip'],
  ['city', 'city break'],
];

/** Short counts for the trust strip: 1234 -> "1,200+", 12 -> "12". */
export function roundedCount(n: number): string {
  if (n < 20) return String(n);
  const step = n < 100 ? 10 : n < 1000 ? 50 : n < 10_000 ? 100 : 1000;
  return `${(Math.floor(n / step) * step).toLocaleString('en-IN')}+`;
}
