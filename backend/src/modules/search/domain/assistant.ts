/**
 * The Trip Finder's reading of a typed sentence ("beach trip in Dec under 30k for 2"). Plain rules, no AI: it picks out
 * a destination, a month, a budget, the number of travellers, the trip length and moods, and leaves the rest unanswered
 * so the finder can ask about it next.
 */

export interface FinderFilters {
  destination?: string; // slug
  month?: string; // YYYY-MM
  minPaise?: number;
  maxPaise?: number;
  travellers?: number;
  nights?: { min?: number; max?: number };
  moods: string[];
}

export interface FinderPlace {
  slug: string;
  name: string;
  /** Other names people type for it (a country, a region, well-known towns). */
  aliases?: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Words that mean a mood (the keys match the home page moods). */
export const MOOD_WORDS: Record<string, string[]> = {
  adventure: ['adventure', 'trek', 'trekking', 'hike', 'bike', 'snow', 'mountain', 'mountains', 'rafting', 'paragliding', 'thrill'],
  relaxing: ['beach', 'beaches', 'relax', 'relaxing', 'chill', 'island', 'islands', 'spa', 'calm', 'peaceful', 'backwaters'],
  romantic: ['honeymoon', 'romantic', 'couple', 'anniversary', 'partner', 'wife', 'husband'],
  cultural: ['culture', 'cultural', 'heritage', 'history', 'temple', 'temples', 'food', 'palace', 'palaces', 'old town'],
};

/** Edit distance, for typos such as "kerla" or "ladak". */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** "30k", "1.5 lakh", "₹20,000", "20000" -> paise. */
function amount(raw: string): number | undefined {
  const m = raw.replace(/[₹,\s]/g, '').toLowerCase().match(/^(\d+(?:\.\d+)?)(k|l|lakh|lakhs|lac|lacs)?$/);
  if (!m) return undefined;
  const n = Number(m[1]) * (m[2] === 'k' ? 1_000 : m[2] ? 100_000 : 1);
  return n >= 500 ? Math.round(n * 100) : undefined; // a bare small number is not a budget
}

export function readSentence(text: string, places: FinderPlace[], today = new Date()): FinderFilters {
  const s = ` ${text.toLowerCase().replace(/[^a-z0-9₹.,\s-]/g, ' ').replace(/\s+/g, ' ')} `;
  const out: FinderFilters = { moods: [] };

  // Place: exact words first, then a close spelling of a single word.
  const words = s.trim().split(' ');
  const byName = places.flatMap((p) => [p.name, ...(p.aliases ?? [])].map((n) => ({ slug: p.slug, n: n.toLowerCase() })));
  const exact = byName.filter((x) => s.includes(` ${x.n} `)).sort((a, b) => b.n.length - a.n.length)[0];
  if (exact) out.destination = exact.slug;
  else {
    let best: { slug: string; d: number } | undefined;
    // a word that already means something else ("beach", "snow", a month) is not a misspelt place
    const taken = new Set([...Object.values(MOOD_WORDS).flat(), 'trip', 'trips', 'holiday', 'family', 'weekend', 'under', 'below', 'above', 'days', 'nights', 'people']);
    for (const w of words.filter((w) => w.length >= 4 && !taken.has(w) && !MONTHS.some((m) => w.startsWith(m))))
      for (const x of byName.filter((x) => !x.n.includes(' '))) {
        const d = distance(w, x.n);
        if (d <= (x.n.length >= 7 ? 2 : 1) && (!best || d < best.d)) best = { slug: x.slug, d };
      }
    if (best) out.destination = best.slug;
  }

  // Month: a month name, "next month" or "this month"; a month that has passed this year means next year.
  const y = today.getUTCFullYear();
  const mo = today.getUTCMonth();
  const named = MONTHS.findIndex((m) => new RegExp(` ${m}[a-z]* `).test(s));
  const monthKey = (year: number, m: number) => `${year + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
  if (named >= 0) out.month = monthKey(named < mo ? y + 1 : y, named);
  else if (/ next month /.test(s)) out.month = monthKey(y, mo + 1);
  else if (/ this month | this weekend | next week /.test(s)) out.month = monthKey(y, mo);

  // Budget: "under/below/within/max X", "above/over X", "between X and Y", or a bare amount with k/lakh/₹.
  const num = '(₹?\\s?\\d[\\d,]*(?:\\.\\d+)?\\s?(?:k|lakhs?|lacs?|l)?)';
  const between = s.match(new RegExp(`between ${num} (?:and|to|-) ${num}`)) ?? s.match(new RegExp(` ${num}\\s?(?:-|to) ${num} `));
  const under = s.match(new RegExp(`(?:under|below|within|less than|upto|up to|max|budget|around) ${num}`));
  const over = s.match(new RegExp(`(?:above|over|more than|min|at least) ${num}`));
  if (between) {
    const [a, b] = [amount(between[1]!), amount(between[2]!)];
    if (a && b) [out.minPaise, out.maxPaise] = [Math.min(a, b), Math.max(a, b)];
  } else {
    if (under) out.maxPaise = amount(under[1]!);
    if (over) out.minPaise = amount(over[1]!);
    if (!under && !over) {
      const bare = s.match(/ (₹\s?\d[\d,]*|\d+(?:\.\d+)?\s?(?:k|lakhs?|lacs?)) /);
      if (bare) out.maxPaise = amount(bare[1]!);
    }
  }

  // Travellers.
  const people = s.match(/ (?:for |of )?(\d{1,2}) (?:people|persons|pax|adults|travellers|travelers|of us|friends)/) ?? s.match(/ for (\d{1,2}) /);
  if (people) out.travellers = Number(people[1]);
  else if (/ (couple|honeymoon|two of us|me and my (wife|husband|partner)) /.test(s)) out.travellers = 2;
  else if (/ (solo|alone|myself|just me) /.test(s)) out.travellers = 1;
  else if (/ family /.test(s)) out.travellers = 4;

  // Trip length.
  const days = s.match(/ (\d{1,2}) ?(?:days?|d) /);
  const nights = s.match(/ (\d{1,2}) ?(?:nights?|n) /);
  if (nights) out.nights = { min: Number(nights[1]) - 1, max: Number(nights[1]) + 1 };
  else if (days) out.nights = { min: Number(days[1]) - 2, max: Number(days[1]) };
  else if (/ (weekend|short trip|quick trip|short break) /.test(s)) out.nights = { max: 4 };
  else if (/ (a week|one week|1 week|week long|long trip|long holiday) /.test(s)) out.nights = { min: 6 };

  // Moods.
  for (const [mood, list] of Object.entries(MOOD_WORDS)) if (list.some((w) => s.includes(` ${w} `))) out.moods.push(mood);
  if (/ family /.test(s) && !out.moods.length) out.moods.push('relaxing');
  return out;
}
