import { getCountries } from "react-phone-number-input";

const NAME_MAX = 80;
const ISO_COUNTRIES = new Set<string>(getCountries());
const IATA = /^[A-Z]{3}$/u;
const GENDERS = new Set(["F", "M", "X"]);

export function cleanTravellerName(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

export function travellerNameError(value: string, label: string): string | undefined {
  const name = cleanTravellerName(value);
  if (!name) return `Enter ${label.toLowerCase()}.`;
  if (name.length > NAME_MAX) return `${label} must be ${NAME_MAX} characters or fewer.`;
  return /^\p{L}[\p{L}\p{M}]*(?: \p{L}[\p{L}\p{M}]*)*$/u.test(name) ? undefined : "Use letters and spaces only.";
}

export function dobError(value: string, today = new Date().toISOString().slice(0, 10)): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return "Enter a valid date of birth.";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) return "Enter a valid date of birth.";
  return value > today ? "Date of birth cannot be in the future." : undefined;
}

export function genderError(value: string | null | undefined): string | undefined {
  return value && GENDERS.has(value) ? undefined : "Select gender.";
}

/** Live nationality entry: two letters, uppercased, no digits or symbols. */
export function sanitiseNationalityInput(value: string): string {
  return value.toUpperCase().replace(/[^A-Z]/gu, "").slice(0, 2);
}

export function nationalityError(value: string): string | undefined {
  const code = value.trim().toUpperCase();
  if (!code) return "Enter nationality.";
  return ISO_COUNTRIES.has(code) ? undefined : "Enter a valid 2-letter country code.";
}

export function cleanSearchQuery(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

const WORD = /[\p{L}\p{M}\p{N}]/u;

/** Keeps a symbol only where real text can use it (St. John's, Washington, D.C., A & B, Goa (India), ₹50,000), so runs like '''''' or ,,,,,, never get in. */
function tidySearchSymbols(value: string): string {
  let out = "";
  let previous = "";
  let lastSolid = "";
  let openBrackets = 0;
  for (const c of value) {
    const afterWord = WORD.test(previous);
    const afterText = afterWord || [".", "'", "’", ")"].includes(previous);
    const atWordStart = !previous || /\s/u.test(previous);
    let keep = true;
    if (c === "'" || c === "’" || c === ".") keep = afterWord;
    else if (c === ",") keep = afterText;
    else if (c === "&") keep = !!lastSolid && !["&", ",", "("].includes(lastSolid);
    else if (c === "(") keep = atWordStart && lastSolid !== "(";
    else if (c === ")") keep = openBrackets > 0 && afterText;
    else if (c === "₹") keep = (atWordStart || previous === "(") && lastSolid !== "₹";
    else if (c === "-") keep = afterWord;
    if (!keep) continue;
    if (c === "(") openBrackets++;
    if (c === ")") openBrackets--;
    out += c;
    previous = c;
    if (!/\s/u.test(c)) lastSolid = c;
  }
  return out;
}

/** Natural-language travel text permits party sizes and prices, but not URL/control punctuation. */
export function sanitiseSearchInput(value: string): string {
  return tidySearchSymbols(Array.from(value).filter((character) => /[\p{L}\p{M}\p{N}\s₹'’&,\.()]/u.test(character)).join("")).slice(0, 200);
}

/** Location/catalogue pickers do not accept digits, plus signs, hyphens or URL-like symbols. */
export function sanitiseLocationInput(value: string): string {
  return tidySearchSymbols(Array.from(value).filter((character) => /[\p{L}\p{M}\s'’&,\.()]/u.test(character)).join("")).slice(0, 200);
}

export const REFINE_SEARCH_SYMBOLS_ERROR = "Enter a destination or trip name.";
export const REFINE_SEARCH_NUMBERS_ERROR = "Add a destination or trip name, not just numbers.";

/** The "Refine" search on /search: travel text as above, plus hyphens inside words ("5-night Dubai Package"). */
export function sanitiseRefineSearchInput(value: string): string {
  return tidySearchSymbols(Array.from(value).filter((character) => /[\p{L}\p{M}\p{N}\s₹'’&,\.()-]/u.test(character)).join("")).slice(0, 200);
}

/** What gets searched: outer and repeated spaces go, and so does a hyphen left at the end of a word. */
export function cleanRefineSearch(value: string): string {
  return cleanSearchQuery(sanitiseRefineSearchInput(value).replace(/-+(?=\s|$)/gu, ""));
}

/** The field is optional, but anything in it has to name somewhere: numbers or symbols alone find nothing. */
export function refineSearchError(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const query = cleanRefineSearch(value);
  if (!/[\p{L}\p{N}]/u.test(query)) return REFINE_SEARCH_SYMBOLS_ERROR;
  return /\p{L}/u.test(query) ? undefined : REFINE_SEARCH_NUMBERS_ERROR;
}

export function searchQueryError(value: string): string | undefined {
  const query = cleanSearchQuery(value);
  if (!query) return "Enter what you would like to find.";
  if (query.length > 200) return "Search must be 200 characters or fewer.";
  if (sanitiseSearchInput(value) !== value) return "Remove unsupported symbols from your search.";
  return /\p{L}/u.test(query) ? undefined : "Include a destination or travel word in your search.";
}

export function optionalSearchQueryError(value: string): string | undefined {
  return cleanSearchQuery(value) ? searchQueryError(value) : undefined;
}

export function locationSearchError(value: string, optional = false): string | undefined {
  const query = cleanSearchQuery(value);
  if (!query) return optional ? undefined : "Enter a destination or location.";
  if (query.length > 200) return "Location must be 200 characters or fewer.";
  if (sanitiseLocationInput(value) !== value || !/\p{L}/u.test(query)) return "Enter a valid location using letters and spaces.";
  return undefined;
}

export function wholeRupeeError(value: string, label = "Budget"): string | undefined {
  const amount = value.trim();
  if (!amount) return undefined;
  if (!/^\d+$/u.test(amount) || !Number.isSafeInteger(Number(amount))) return `${label} must be a non-negative whole number.`;
  return undefined;
}
