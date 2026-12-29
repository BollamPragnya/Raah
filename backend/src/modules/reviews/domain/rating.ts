export interface Aggregate {
  count: number;
  sum: number;
}

export const average = (a: Aggregate): number | null => (a.count === 0 ? null : Math.round((a.sum / a.count) * 10) / 10);

/** Incremental maintenance: adding/removing one rating never needs a full recount. */
export const addRating = (a: Aggregate, rating: number): Aggregate => ({ count: a.count + 1, sum: a.sum + rating });
export const removeRating = (a: Aggregate, rating: number): Aggregate => ({ count: Math.max(0, a.count - 1), sum: Math.max(0, a.sum - rating) });

export const isValidRating = (r: number): boolean => Number.isInteger(r) && r >= 1 && r <= 5;

/** schema.org AggregateRating (the web app embeds this JSON-LD on product pages). */
export function aggregateRatingJsonLd(a: Aggregate): Record<string, unknown> | undefined {
  const avg = average(a);
  if (avg === null) return undefined;
  return { '@type': 'AggregateRating', ratingValue: avg, reviewCount: a.count, bestRating: 5, worstRating: 1 };
}
