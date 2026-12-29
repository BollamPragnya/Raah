import { RankingWeights, SearchDoc } from './search.types';

/**
 * Final score = text relevance x (1 + weighted business signals). Text
 * relevance stays the base so an irrelevant but popular product can never
 * outrank a relevant one; the business signals only break ties between
 * results that match about equally well.
 */
export function businessBoost(doc: Pick<SearchDoc, 'conversion' | 'margin' | 'rating' | 'soldOut'>, w: RankingWeights): number {
  const rating = doc.rating ? Math.min(doc.rating, 5) / 5 : 0;
  const availability = doc.soldOut ? 0 : 1;
  return 1 + w.conversion * clamp01(doc.conversion) + w.rating * rating + w.margin * clamp01(doc.margin) + w.availability * availability;
}

export const finalScore = (textScore: number, doc: Pick<SearchDoc, 'conversion' | 'margin' | 'rating' | 'soldOut'>, w: RankingWeights): number => textScore * businessBoost(doc, w);

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

export function validateWeights(w: Partial<RankingWeights>): string | undefined {
  for (const [k, v] of Object.entries(w)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 5) return `${k} must be a number between 0 and 5`;
  }
  return undefined;
}

/** Price bucket labels for the price facet. */
export function priceBucket(paise: number): string {
  const inr = paise / 100;
  if (inr < 5_000) return 'under 5k';
  if (inr < 15_000) return '5k-15k';
  if (inr < 40_000) return '15k-40k';
  return 'over 40k';
}
