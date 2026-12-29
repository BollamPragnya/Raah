/**
 * Synonym sets are equivalence classes: ["bali", "indonesia"] means a search
 * for either finds both. Transliterations are just more synonyms
 * (["bengaluru", "bangalore", "बेंगलुरु", "ಬೆಂಗಳೂರು"]), so Hindi/Kannada place
 * names resolve without a separate pipeline.
 */
export const normaliseTerm = (t: string): string => t.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ');

export function tokenise(q: string): string[] {
  return normaliseTerm(q)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Terms equivalent to `term` (excluding itself). Matches whole phrases and single words. */
export function expandTerm(term: string, sets: string[][]): string[] {
  const t = normaliseTerm(term);
  const out = new Set<string>();
  for (const set of sets) {
    const norm = set.map(normaliseTerm);
    if (norm.includes(t)) for (const s of norm) if (s !== t) out.add(s);
  }
  return [...out];
}

/** All variants of a query: the query itself plus each token/phrase swapped for its synonyms. */
export function expandQuery(q: string, sets: string[][]): { variants: string[]; expandedTerms: string[] } {
  const base = normaliseTerm(q);
  if (!base) return { variants: [], expandedTerms: [] };
  const variants = new Set<string>([base]);
  const expanded = new Set<string>();

  const whole = expandTerm(base, sets);
  for (const w of whole) {
    variants.add(w);
    expanded.add(w);
  }
  const tokens = tokenise(base);
  if (tokens.length > 1) {
    for (const [i, tok] of tokens.entries()) {
      for (const syn of expandTerm(tok, sets)) {
        variants.add([...tokens.slice(0, i), syn, ...tokens.slice(i + 1)].join(' '));
        expanded.add(syn);
      }
    }
  }
  return { variants: [...variants], expandedTerms: [...expanded] };
}
