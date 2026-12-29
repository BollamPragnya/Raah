/**
 * Each search looks at different data, so each has its own characters. An edit that breaks them is refused whole rather
 * than cleaned up: removing symbols from "admin+ops@x.com" would make a different, valid address.
 */
export type SearchKind = "booking" | "lead" | "payment" | "content" | "blog" | "page" | "templateKey" | "inbox" | "cruise";

/** Symbols each search may hold, and the ones that may start it ("+" for a phone, "_" for part of a payment id). */
const SEARCH_RULES: Record<SearchKind, { symbols: RegExp; leading: string; characters: string }> = {
  booking: { symbols: /[+@.\-_'’%&()]/u, leading: "+@(-", characters: "Use letters, numbers and + @ . _ - ' % & ( ) only." },
  lead: { symbols: /[+@.\-_'’%&(),/]/u, leading: "+@(", characters: "Use letters, numbers and + @ . , / _ - ' % & ( ) only." },
  payment: { symbols: /[\-_]/u, leading: "_-", characters: "Use letters, numbers, _ and - only." },
  // Real titles need more than & - ' , . : "Ladakh: Peaks & Passes · 12 Days", "Bali Bliss – Beaches & Culture", "(Round Trip)".
  content: { symbols: /[&\-'’,.:()·–]/u, leading: "&-(", characters: "Use letters, numbers and & - ' , . : ( ) · – only." },
  // Blog and page titles are searched with the same characters as catalogue titles.
  blog: { symbols: /[&\-'’,.:()·–]/u, leading: "&-(", characters: "Use letters, numbers and & - ' , . : ( ) · – only." },
  page: { symbols: /[&\-'’,.:()·–]/u, leading: "&-(", characters: "Use letters, numbers and & - ' , . : ( ) · – only." },
  // Keys look like booking.confirmed or payment.balance_due: lower-case words joined by dots and underscores.
  templateKey: { symbols: /[._]/u, leading: "", characters: "Use letters, numbers, dots and underscores only." },
  // The Inbox looks through a customer's name, phone number and their latest message, so a search can be any of: a name, a
  // number, or words from the message (which may hold an email, a booking reference or an amount).
  inbox: { symbols: /[+@.\-_'’,;:?!&()/#%$₹]/u, leading: "+@#(", characters: "Use letters, numbers and common punctuation only." },
  // Cruise titles: "10 Night Italy, Greece & Croatia Cruise", "Mediterranean (Round Trip)", "Italy: Rome to Venice".
  cruise: { symbols: /[&\-'’,.:()]/u, leading: "&-(", characters: "Use letters, numbers and & - ' , . : ( ) only." },
};
/** The API takes 100 characters of search, and no cruise title has a long run of digits, so neither is typed. */
const CRUISE_SEARCH_MAX = 100;
const CRUISE_SEARCH_DIGITS = 6;
const LETTER_DIGIT_OR_SPACE = /[\p{L}\p{M}\p{N}\s]/u;
/** Longer runs of different symbols appear in no reference, address or rule name. */
const MAX_SYMBOL_RUN = 3;

/** Why text may not be in the field, walking it as typed: not a symbol this field uses, a repeat of the one before, a long run, or nothing but symbols. */
export function blockedText(text: string, symbols: RegExp, leading: string, characters: string, symbolsOnly: string): string | undefined {
  let lastSolid = "";
  let hasText = false;
  let run = 0;
  for (const c of text) {
    if (LETTER_DIGIT_OR_SPACE.test(c)) {
      run = 0;
      if (!/\s/u.test(c)) {
        hasText = true;
        lastSolid = c;
      }
      continue;
    }
    if (!symbols.test(c)) return hasText ? characters : symbolsOnly;
    if (!hasText && (lastSolid || !leading.includes(c))) return symbolsOnly;
    if (c === lastSolid || ++run > MAX_SYMBOL_RUN) return REPEATED;
    lastSolid = c;
  }
  return undefined;
}

export function blockedSearchInput(text: string, kind: SearchKind): string | undefined {
  const rules = SEARCH_RULES[kind];
  if (kind === "cruise" && text.length > CRUISE_SEARCH_MAX) return `Use ${CRUISE_SEARCH_MAX} characters or fewer.`;
  if (kind === "cruise" && new RegExp(`\\d{${CRUISE_SEARCH_DIGITS + 1}}`, "u").test(text)) return "Too many digits in a row for a title.";
  const blocked = blockedText(text, rules.symbols, rules.leading, rules.characters, SYMBOLS_ONLY[kind]);
  if (blocked) return blocked;
  // A dot or underscore must lead into a letter or number: booking._ and booking.. are not keys. A trailing one is a partial search.
  if (kind === "templateKey" && /\s/u.test(text)) return SEARCH_RULES.templateKey.characters;
  if (kind === "templateKey" && /[._]{2}/u.test(text)) return REPEATED;
  // One address, one phone number: only the searches that look for a single identifier. Message text may hold several.
  if (kind !== "booking" && kind !== "lead") return undefined;
  if (text.split("@").length > 2) return "An email can only have one @.";
  return /^\s*\+.*\+/u.test(text) ? "A phone number can only have one + at the start." : undefined;
}

const SYMBOLS_ONLY: Record<SearchKind, string> = {
  booking: "Enter a booking reference, phone number or email.",
  lead: "Enter a name, email, destination or phone number.",
  payment: "Enter a payment ID, purpose or gateway.",
  content: "Enter a title or destination.",
  blog: "Enter a title.",
  page: "Enter a title.",
  templateKey: "Enter a template key, like booking.confirmed.",
  inbox: "Enter a name, phone number or message text.",
  cruise: "Enter a cruise title.",
};
/** Titles are words that may hold numbers, so a number on its own names nothing. */
const NUMBERS_ONLY: Partial<Record<SearchKind, string>> = {
  content: "Add words to the number, such as 10 Night Italy.",
  blog: "Add words to the number, such as Top 10 Travel Destinations.",
  page: "Add words to the number, such as Travel Guide 2026.",
  cruise: "Add words to the number, such as 10 Night Italy.",
};
const REPEATED = "Remove the repeated symbols.";
const LEAD_NUMBERS = "Enter a name or destination, or a full phone number.";

/** Three or more of the same symbol, together or spaced out, or a run of four symbols that no reference or address has. */
const MEANINGLESS = /([^\p{L}\p{M}\p{N}\s])(?:\s*\1){2,}|[^\p{L}\p{M}\p{N}\s]{4,}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** Only digits and the separators phone numbers are written with. References always contain a letter (AF-26-ABC123). */
const PHONE_SHAPED = /^\+?[\d\s().-]*\d[\d\s().-]*$/u;
/** Long enough to be a whole number; the API matches digits on the last ten. */
const FULL_PHONE_DIGITS = 10;

export const normaliseSearch = (value: string): string => value.trim().replace(/\s+/gu, " ");

export function searchError(value: string, kind: SearchKind): string | undefined {
  const query = normaliseSearch(value);
  if (!query) return undefined;
  if (!LETTER_OR_DIGIT.test(query)) return SYMBOLS_ONLY[kind];
  if (MEANINGLESS.test(query)) return REPEATED;
  const blocked = blockedSearchInput(query, kind);
  if (blocked) return blocked;
  if (kind === "lead" && !/\p{L}/u.test(query)) return PHONE_SHAPED.test(query) && (query.startsWith("+") || query.replace(/\D/gu, "").length >= FULL_PHONE_DIGITS) ? undefined : LEAD_NUMBERS;
  if (NUMBERS_ONLY[kind] && !/\p{L}/u.test(query)) return NUMBERS_ONLY[kind];
  return undefined;
}

/** What the search sends. Bookings match stored phone numbers as they are, so "+91 98765 43210" must lose its spaces to find one. */
export function searchQuery(value: string, kind: SearchKind): string {
  const query = normaliseSearch(value);
  return kind === "booking" && PHONE_SHAPED.test(query) ? query.replace(/[\s().-]/gu, "") : query;
}

/**
 * Whether to report an error while the person is still typing. Two or more symbols cannot become anything, but one might
 * ("+" starts a phone number, "@" a domain), and digits might become "123 Main Street", so those wait.
 */
export function isUnrecoverable(value: string): boolean {
  const query = normaliseSearch(value);
  return (query.length >= 2 && !LETTER_OR_DIGIT.test(query)) || MEANINGLESS.test(query);
}

// -- Pricing rules ----------------------------------------------------------------------------------------------------

export const PRICING_SCOPES = ["GLOBAL", "PRODUCT_TYPE"] as const;
export const PRICING_PRODUCT_TYPES = [
  "PACKAGE",
  "EXPERIENCE",
  "ROOM_TYPE",
  "FLIGHT",
  "HOTEL",
  "CRUISE",
  "EVENT",
  "BUS",
  "CAB",
  "SELF_DRIVE",
] as const;
export const PRICING_KINDS = ["PERCENT", "FLAT"] as const;

/** The API's limit for a percentage rule (valueBps 0 to 10000). Flat amounts have no upper limit. */
const MAX_PERCENT = 100;
const NAME_SYMBOLS = /[-%&()/.,'’+:_#]/u;
const NAME_CHARACTERS = "Use letters, numbers and - % & ( ) / . , ' + : _ # only.";
const NAME_SYMBOLS_ONLY = "Use words or numbers in the rule name, not just symbols.";

const blockedName = (name: string) => blockedText(name, NAME_SYMBOLS, "(#", NAME_CHARACTERS, NAME_SYMBOLS_ONLY);

/** Live name entry: an edit that breaks the rules is refused, keeping what was there. Deleting always works. */
export function readPricingName(input: string, current: string, deleting = false): { value: string; error?: string } {
  const error = deleting ? undefined : blockedName(input);
  return error ? { value: current, error } : { value: input };
}

export function pricingNameError(value: string): string | undefined {
  const name = normaliseSearch(value);
  if (!name) return "Enter a rule name.";
  if (!LETTER_OR_DIGIT.test(name)) return NAME_SYMBOLS_ONLY;
  const blocked = blockedName(name);
  if (blocked) return blocked;
  return MEANINGLESS.test(name) ? REPEATED : undefined;
}

/** Live value entry: anything that could not become a number with two decimals is refused, keeping what was there. */
export function readPricingValue(input: string, current: string): { value: string; error?: string } {
  return /^\d*(?:\.\d{0,2})?$/u.test(input) ? { value: input } : { value: current, error: "Use numbers only, with up to 2 decimals." };
}

export function pricingValueError(value: string, kind: string): string | undefined {
  const percent = kind === "PERCENT";
  if (!value.trim()) return percent ? "Enter a percent." : "Enter an amount.";
  if (!/^\d+(?:\.\d{1,2})?$/u.test(value.trim())) return "Use numbers only, with up to 2 decimals.";
  const amount = Number(value);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(Math.round(amount * 100))) return "Enter a smaller number.";
  return percent && amount > MAX_PERCENT ? `Percent cannot be more than ${MAX_PERCENT}.` : undefined;
}

export type PricingForm = { name: string; scope: string; productType: string; kind: string; value: string };
export type PricingErrors = Partial<Record<keyof PricingForm, string>>;

export function pricingFormErrors(form: PricingForm): PricingErrors {
  const needsProduct = form.scope === "PRODUCT_TYPE";
  return {
    name: pricingNameError(form.name),
    scope: (PRICING_SCOPES as readonly string[]).includes(form.scope) ? undefined : "Choose what this rule applies to.",
    productType: needsProduct && !(PRICING_PRODUCT_TYPES as readonly string[]).includes(form.productType) ? "Choose a product type." : undefined,
    kind: (PRICING_KINDS as readonly string[]).includes(form.kind) ? undefined : "Choose a rule type.",
    value: pricingValueError(form.value, form.kind),
  };
}
