/**
 * The holiday filters the storefront offers (trip length, what is included), defined once so the index, the
 * in-memory engine, the OpenSearch query and the web all agree on what "7 – 10 days" or "Meals" means.
 */

export interface DurationBand {
  id: string;
  /** Inclusive bounds in days; the last band has no upper bound. */
  min: number;
  max?: number;
}

export const DURATION_BANDS: readonly DurationBand[] = [
  { id: 'short', min: 1, max: 3 },
  { id: 'medium', min: 4, max: 6 },
  { id: 'long', min: 7, max: 10 },
  { id: 'extended', min: 11 },
];
export const DURATION_BAND_IDS: readonly string[] = DURATION_BANDS.map((b) => b.id);

/** Inclusion lines ("Daily breakfast", "Airport transfers") are grouped into these types. */
export const INCLUSION_TYPES: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: 'Flights', pattern: /flight/i },
  { name: 'Hotels', pattern: /hotel|stay|accommodation/i },
  { name: 'Meals', pattern: /meal|breakfast|dinner|lunch/i },
  { name: 'Transfers', pattern: /transfer|transport/i },
  { name: 'Sightseeing', pattern: /sightseeing|tour/i },
];
export const INCLUSION_TYPE_NAMES: readonly string[] = INCLUSION_TYPES.map((t) => t.name);

/** The types a holiday's inclusion lines cover. */
export function inclusionTypesOf(lines: readonly string[] | undefined): string[] {
  if (!lines?.length) return [];
  return INCLUSION_TYPES.filter((t) => lines.some((line) => t.pattern.test(line))).map((t) => t.name);
}

export function inBand(days: number | undefined, id: string): boolean {
  const band = DURATION_BANDS.find((b) => b.id === id);
  return !!band && days !== undefined && days >= band.min && (band.max === undefined || days <= band.max);
}

/** The band a number of days falls in, if any. */
export function durationBandOf(days: number | undefined): string | undefined {
  return DURATION_BANDS.find((b) => inBand(days, b.id))?.id;
}

/** Tags the storefront never shows as themes: a long-break holiday's listed USD price is carried as "usd:<amount>". */
export const HIDDEN_TAG = /^usd(:\d+)?$/;
