/**
 * Field rules for the Blog, Page, Message template and Staff forms. Each field has its own: a short structured field
 * (a slug, a key, an IP list) refuses what can never be valid as it is typed, while prose (a summary, an article, a
 * message, a password, JSON) is never restricted by character. Nothing here rewrites what someone wrote: an edit that
 * breaks a rule is refused whole, and the text already there is kept.
 */
import { blockedText, normaliseSearch } from "@/lib/admin-input-validation";

export type Edit = { value: string; error?: string; refused?: boolean };

const LETTER = /\p{L}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const tidy = normaliseSearch;

/** Deleting is never refused, or a field could get stuck on text it would no longer accept. */
export function applyEdit(input: string, current: string, deleting: boolean, blocked: (text: string) => string | undefined): Edit {
  const error = deleting ? undefined : blocked(input);
  return error ? { value: current, error, refused: true } : { value: input };
}

// -- Titles (blog title, page title) ----------------------------------------------------------------------------------

const TITLE_SYMBOLS = /[&\-–—'’"“”,.:;!?()/%#+·…]/u;
const TITLE_CHARACTERS = "Use letters, numbers and normal title punctuation only, such as & - ' , . : ! ? ( ).";
const TITLE_SYMBOLS_ONLY = "Use words or numbers in the title, not just symbols.";

export const blockedTitle = (text: string) => blockedText(text, TITLE_SYMBOLS, "(\"“'#", TITLE_CHARACTERS, TITLE_SYMBOLS_ONLY);

export function titleError(value: string): string | undefined {
  const title = tidy(value);
  if (!title) return "Enter a title.";
  if (!LETTER_OR_DIGIT.test(title)) return TITLE_SYMBOLS_ONLY;
  if (!LETTER.test(title)) return "Add words to the number: a title cannot be just a number.";
  return blockedTitle(title);
}

// -- URL slugs and page addresses -------------------------------------------------------------------------------------

/**
 * Top-level routes of the website that a page address must not take, as the page would never be reached. The static
 * information pages (about-us, contact-us, faq and the policies) are not listed: they are valid addresses to a page editor.
 */
export const RESERVED_ADDRESSES = ["account", "admin", "api", "blogs", "bookings", "bus", "cabs", "callback", "cart", "checkout", "collections", "cruise-sailings", "cruises", "destinations", "experiences", "flights", "group", "hotels", "insurance", "login", "offers", "packages", "partner", "payment", "pricing", "q", "rewards", "robots", "search", "self-drive", "sitemap", "split", "stays", "support"];

/** Nothing here changes what was typed: an uppercase letter, a space or a symbol is refused with the reason. */
export function slugTyping(text: string): string | undefined {
  if (/\s/u.test(text)) return "Use hyphens instead of spaces.";
  if (/[A-Z]/u.test(text)) return "Use lowercase letters only.";
  if (/[^a-z0-9-]/u.test(text)) return "Use lowercase letters, numbers and hyphens only.";
  if (text.startsWith("-")) return "A hyphen cannot start the address.";
  if (text.includes("--")) return "Use one hyphen between words.";
  return undefined;
}

export function slugError(value: string, options: { noun: string; max: number; reserved?: boolean }): string | undefined {
  const { noun, max, reserved } = options;
  if (!value) return `Enter ${/^[aeiou]/u.test(noun) ? "an" : "a"} ${noun}.`;
  const typing = slugTyping(value);
  if (typing) return typing;
  if (value.endsWith("-")) return "A hyphen cannot end the address.";
  if (value.length > max) return `Use ${max} characters or fewer.`;
  return reserved && RESERVED_ADDRESSES.includes(value) ? "The website already uses this address. Choose another." : undefined;
}

// -- Names (author, staff name) ---------------------------------------------------------------------------------------

const NAME_SYMBOLS = /['’.-]/u;
const NAME_CHARACTERS = "Use letters, spaces, apostrophes, hyphens and dots only.";

export function blockedName(text: string): string | undefined {
  if (/\d/u.test(text)) return "Names cannot contain numbers.";
  return blockedText(text, NAME_SYMBOLS, "", NAME_CHARACTERS, "Use letters in the name, not just symbols.");
}

export function nameError(value: string, options: { required: boolean; label: string; min?: number; max?: number }): string | undefined {
  const name = tidy(value);
  if (!name) return options.required ? `Enter a ${options.label}.` : undefined;
  if (!LETTER.test(name)) return /\d/u.test(name) ? `A ${options.label} cannot be just numbers.` : `Use letters in the ${options.label}, not just symbols.`;
  const blocked = blockedName(name);
  if (blocked) return blocked;
  if (/[-'’]$/u.test(name)) return "A name cannot end with a hyphen or apostrophe.";
  if (options.min && name.length < options.min) return `Enter at least ${options.min} characters.`;
  return options.max && name.length > options.max ? `Use ${options.max} characters or fewer.` : undefined;
}

// -- Category, summary and tags ---------------------------------------------------------------------------------------

const CATEGORY_SYMBOLS = /[&\-'’,./()]/u;
const CATEGORY_MAX = 60;
export const blockedCategory = (text: string) => blockedText(text, CATEGORY_SYMBOLS, "", "Use letters, numbers and & - ' , . / ( ) only.", "Use words in the category, not just symbols.");

export function categoryError(value: string): string | undefined {
  const category = tidy(value);
  if (!category) return undefined;
  if (!LETTER_OR_DIGIT.test(category)) return "Use words in the category, not just symbols.";
  if (!LETTER.test(category)) return "Add words to the number: a category cannot be just a number.";
  if (category.length > CATEGORY_MAX) return `Use ${CATEGORY_MAX} characters or fewer.`;
  return blockedCategory(category);
}

export function summaryError(value: string): string | undefined {
  const summary = value.trim();
  return summary && !LETTER_OR_DIGIT.test(summary) ? "Write a few words, not just symbols." : undefined;
}

const TAG_SYMBOLS = /[&\-'’.]/u;
const MAX_TAGS = 30;
const MAX_TAG_LENGTH = 40;
const TAG_CHARACTERS = "Use letters, numbers, spaces and & - ' . in a tag, with commas between tags.";

export function blockedTags(text: string): string | undefined {
  if (/^\s*,/u.test(text) || /,\s*,/u.test(text)) return "Add a tag before each comma.";
  for (const part of text.split(",")) {
    const blocked = blockedText(part, TAG_SYMBOLS, "", TAG_CHARACTERS, "Use letters or numbers in each tag, not just symbols.");
    if (blocked) return blocked;
  }
  return undefined;
}

/** Spaces around and inside each tag are tidied. Nothing else changes: a duplicate is reported, not removed. */
export function tidyTags(value: string): string {
  const parts = value.split(",").map(tidy);
  if (parts.at(-1) === "") parts.pop();
  return parts.join(", ");
}

export function tagsError(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const blocked = blockedTags(value);
  if (blocked) return blocked;
  const tags = value.split(",").map(tidy);
  if (tags.at(-1) === "") tags.pop();
  const seen = new Set<string>();
  for (const tag of tags) {
    if (!tag) return "Remove the empty tag between commas.";
    if (!LETTER_OR_DIGIT.test(tag)) return "Use letters or numbers in each tag, not just symbols.";
    if (tag.length > MAX_TAG_LENGTH) return `Each tag must be ${MAX_TAG_LENGTH} characters or fewer.`;
    if (seen.has(tag.toLowerCase())) return `The tag "${tag}" is listed twice.`;
    seen.add(tag.toLowerCase());
  }
  return tags.length > MAX_TAGS ? `Use ${MAX_TAGS} tags or fewer.` : undefined;
}

// -- Blog form --------------------------------------------------------------------------------------------------------

type Values = Record<string, string | boolean>;
export type BlogField = "title" | "slug" | "category" | "author" | "summary" | "tags";
export type BlogErrors = Partial<Record<BlogField, string>>;

/** What a blog field refuses as it is typed or pasted. The article has none: Markdown, links and punctuation all belong in it. */
export const BLOG_GUARDS: Partial<Record<string, (text: string) => string | undefined>> = { title: blockedTitle, slug: slugTyping, category: blockedCategory, author: blockedName, tags: blockedTags };

const BLOG_CHECKS: Record<BlogField, (value: string) => string | undefined> = {
  title: titleError,
  slug: (value) => slugError(value, { noun: "URL slug", max: 160 }),
  category: categoryError,
  author: (value) => nameError(value, { required: false, label: "author name", max: 80 }),
  summary: summaryError,
  tags: tagsError,
};

export const blogFieldError = (key: BlogField, value: string) => BLOG_CHECKS[key](value);

/** What leaving a field tidies. The slug and article are left as written. */
export function tidyBlogField(key: string, value: string): string {
  if (key === "title" || key === "category" || key === "author") return tidy(value);
  return key === "tags" ? tidyTags(value) : value;
}

/** A saved blog is only judged on what was changed, so an old title is never what stops it being published. */
export function blogFormErrors(form: Values, saved?: Values): BlogErrors {
  const errors: BlogErrors = {};
  for (const key of Object.keys(BLOG_CHECKS) as BlogField[]) {
    const value = String(form[key] ?? "");
    if (saved && value.trim() && value === String(saved[key] ?? "")) continue;
    const error = BLOG_CHECKS[key](value);
    if (error) errors[key] = error;
  }
  return errors;
}

// -- New page ---------------------------------------------------------------------------------------------------------

export type PageErrors = Partial<Record<"title" | "slug", string>>;
export const pageAddressError = (value: string) => slugError(value, { noun: "address", max: 80, reserved: true });

export function pageFormErrors(form: { title: string; slug: string }): PageErrors {
  return { title: titleError(form.title), slug: pageAddressError(form.slug) };
}

// -- Message templates ------------------------------------------------------------------------------------------------

export const TEMPLATE_CHANNELS = ["EMAIL", "SMS", "PUSH", "WHATSAPP"] as const;
const KEY_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u;
const KEY_MAX = 100;
const KEY_SHAPE = "Write the key as area.event, like booking.confirmed. Each part starts with a letter.";

/** Keys in use are all lower-case words joined by dots and underscores, such as booking.confirmed and payment.balance_due. */
export function blockedTemplateKey(text: string): string | undefined {
  if (/\s/u.test(text)) return "A key cannot contain spaces.";
  if (/[A-Z]/u.test(text)) return "Use lowercase letters only.";
  if (/[^a-z0-9._]/u.test(text)) return "Use lowercase letters, numbers, dots and underscores only.";
  if (/^[._]/u.test(text)) return KEY_SHAPE;
  return /[._]{2}/u.test(text) ? "Remove the repeated symbols." : undefined;
}

export function templateKeyError(value: string): string | undefined {
  const key = value.trim();
  if (!key) return "Enter a key, like booking.confirmed.";
  const blocked = blockedTemplateKey(key);
  if (blocked) return blocked;
  if (key.length > KEY_MAX) return `Use ${KEY_MAX} characters or fewer.`;
  return KEY_PATTERN.test(key) ? undefined : KEY_SHAPE;
}

const LANGUAGE_HINT = "Use a language code like en, hi or en-IN.";
export const blockedLocale = (text: string) => (/[^A-Za-z0-9-]/u.test(text) || text.startsWith("-") || text.includes("--") ? LANGUAGE_HINT : undefined);

/** Any language code, not just English: the shape is checked, and the language against the browser's own list of languages. Optional, as the API then uses its default. */
export function localeError(value: string): string | undefined {
  if (!value) return undefined;
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u.test(value)) return LANGUAGE_HINT;
  try {
    Intl.getCanonicalLocales(value);
  } catch {
    return LANGUAGE_HINT;
  }
  try {
    const known = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(value.split("-")[0]!.toLowerCase());
    return known ? undefined : "That language code is not recognised.";
  } catch {
    return undefined;
  }
}

const PLACEHOLDER = /\{\{\s*[\w.]+\s*(?:\|\s*\w+\s*)?\}\}/gu;
/** The engine only fills {{name}}, {{user.name}} and {{amount | inr}}. Anything else with braces would be sent to the customer as it is. */
export function placeholderError(text: string): string | undefined {
  return /\{\{|\}\}/u.test(text.replace(PLACEHOLDER, "")) ? "A placeholder is not written correctly. Write each one like {{name}} or {{totalPaise | inr}}." : undefined;
}

export function subjectError(value: string, channel: string): string | undefined {
  if (channel !== "EMAIL") return undefined;
  const subject = value.trim();
  if (!subject) return "Enter a subject.";
  if (!LETTER_OR_DIGIT.test(subject)) return "Use words in the subject, not just symbols.";
  return placeholderError(subject);
}

export function messageError(value: string): string | undefined {
  if (!value.trim()) return "Enter a message.";
  if (!LETTER_OR_DIGIT.test(value)) return "Use words in the message, not just symbols.";
  return placeholderError(value);
}

/** The API needs the registered template id for SMS, and says so with an error: this says it first. */
export function dltError(value: string, channel: string): string | undefined {
  if (channel !== "SMS") return undefined;
  if (!value.trim()) return "Enter the DLT template id for SMS.";
  if (value !== value.trim() || /\s/u.test(value)) return "The DLT template id cannot contain spaces.";
  return value.length > 60 ? "Use 60 characters or fewer." : undefined;
}

/** Valid JSON, and an object: that is what the preview needs. The text is only ever read, never repaired. */
export function sampleJsonError(value: string): string | undefined {
  if (!value.trim()) return "Enter sample data as JSON, like { \"name\": \"Asha\" }, or {} for none.";
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (e) {
    return `This is not valid JSON: ${e instanceof Error ? e.message : "it could not be read"}.`;
  }
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? undefined : "Sample data must be a JSON object, like { \"name\": \"Asha\" }.";
}

export type TemplateDraft = { key: string; channel: string; locale: string; subject: string; body: string; dlt: string };
export type TemplateErrors = Partial<Record<keyof TemplateDraft, string>>;

export function templateFormErrors(draft: TemplateDraft): TemplateErrors {
  return {
    key: templateKeyError(draft.key),
    channel: (TEMPLATE_CHANNELS as readonly string[]).includes(draft.channel) ? undefined : "Choose a channel.",
    locale: localeError(draft.locale),
    subject: subjectError(draft.subject, draft.channel),
    body: messageError(draft.body),
    dlt: dltError(draft.dlt, draft.channel),
  };
}

// -- Staff ------------------------------------------------------------------------------------------------------------

const STAFF_NAME_MIN = 2;
const STAFF_NAME_MAX = 120;
const PASSWORD_MIN = 12;

export const staffNameError = (value: string) => nameError(value, { required: true, label: "name", min: STAFF_NAME_MIN, max: STAFF_NAME_MAX });

/** Length only, exactly as the API checks it. The password is never trimmed, and spaces and symbols are all welcome. */
export function temporaryPasswordError(value: string): string | undefined {
  if (!value) return "Enter a temporary password.";
  return value.length < PASSWORD_MIN ? `Use at least ${PASSWORD_MIN} characters.` : undefined;
}

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/u;

function canonicalIpv6(address: string): string | undefined {
  try {
    return new URL(`http://[${address}]/`).hostname.slice(1, -1);
  } catch {
    return undefined;
  }
}

/**
 * The server compares an exact address as text and matches ranges for IPv4 only, so that is what is accepted: an IPv6
 * address must be written the way the server will see it, or a person would be locked out by a valid-looking entry.
 */
export function ipEntryError(entry: string): string | undefined {
  if (entry.includes("/")) {
    const [base = "", prefix = "", ...extra] = entry.split("/");
    if (extra.length) return `${entry}: use one / and a prefix length, like 10.0.0.0/24.`;
    if (base.includes(":")) return `${entry}: ranges are supported for IPv4 addresses only.`;
    if (!IPV4.test(base)) return `${entry}: not a valid IPv4 address.`;
    return /^\d{1,2}$/u.test(prefix) && Number(prefix) <= 32 ? undefined : `${entry}: the prefix must be a whole number from 0 to 32.`;
  }
  if (entry.includes(":")) {
    const canonical = /^[0-9a-fA-F:.]+$/u.test(entry) ? canonicalIpv6(entry) : undefined;
    if (!canonical) return `${entry}: not a valid IPv6 address.`;
    if (/^::ffff:/iu.test(canonical)) return `${entry}: enter the IPv4 address instead.`;
    return canonical === entry ? undefined : `${entry}: write it in its short form, ${canonical}, as the server compares addresses exactly.`;
  }
  return IPV4.test(entry) ? undefined : `${entry}: not a valid IP address.`;
}

export function blockedIps(text: string): string | undefined {
  if (/[^0-9a-fA-F:./,\s]/u.test(text)) return "Use only digits, dots, colons, / and commas.";
  if (/^\s*,/u.test(text) || /,\s*,/u.test(text)) return "Add an address before each comma.";
  return /\.\.|\/\//u.test(text) ? "Remove the repeated symbol." : undefined;
}

export function ipAllowlistError(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const entries = value.split(",").map((entry) => entry.trim());
  if (entries.at(-1) === "") entries.pop();
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry) return "Remove the empty entry between commas.";
    const error = ipEntryError(entry);
    if (error) return error;
    if (seen.has(entry)) return `${entry}: listed twice.`;
    seen.add(entry);
  }
  return undefined;
}

export function rolesError(roles: readonly string[], allowed: readonly string[]): string | undefined {
  if (roles.length === 0) return "Choose at least one role.";
  return roles.every((role) => allowed.includes(role)) ? undefined : "Choose from the roles listed.";
}
