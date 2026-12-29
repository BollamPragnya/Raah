/**
 * Field rules for the Cruise, Stay and Destination forms, and for the photo, video and "places" editors they share. Each field
 * has rules of its own, taken from what the API accepts (the catalogue entity schemas, the upload policy and the media-link
 * resolver). Nothing here rewrites what someone wrote: an edit that can never be valid is refused whole, keeping the text
 * already there, and a value is only ever sent as it was entered (spaces tidied).
 */
import { blogFieldError, BLOG_GUARDS, summaryError, tidyBlogField, slugError, slugTyping } from "@/lib/admin-form-validation";
import { blockedText, normaliseSearch } from "@/lib/admin-input-validation";
import { parseList } from "@/lib/cms";

const tidy = normaliseSearch;
const ALNUM = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;

// -- Text fields --------------------------------------------------------------------------------------------------------

interface TextRule {
  /** The symbols the field may hold, besides letters, numbers and spaces. */
  symbols: RegExp;
  /** Those that may start it. */
  leading: string;
  characters: string;
  symbolsOnly: string;
  max: number;
  /** The most digits in a row, so a long run of numbers cannot pass for a name. */
  digitRun?: number;
  /** "the title": used in sentences. */
  noun: string;
  /** A name always has a letter in it: numbers alone name nothing. */
  needsLetter?: boolean;
  /** A message when digits are not allowed at all (a country name has none). */
  noDigits?: string;
}

function makeBlocked(rule: TextRule) {
  return (text: string): string | undefined => {
    if (text.length > rule.max) return `Use ${rule.max} characters or fewer.`;
    if (rule.noDigits && /\d/u.test(text)) return rule.noDigits;
    if (rule.digitRun && new RegExp(`\\d{${rule.digitRun + 1}}`, "u").test(text)) return `Too many digits in a row for ${rule.noun}.`;
    return blockedText(text, rule.symbols, rule.leading, rule.characters, rule.symbolsOnly);
  };
}

function makeError(rule: TextRule, options: { required: boolean; min?: number }) {
  const blocked = makeBlocked(rule);
  return (value: string): string | undefined => {
    const text = tidy(value);
    if (!text) return options.required ? `Enter ${rule.noun}.` : undefined;
    if (!ALNUM.test(text)) return rule.symbolsOnly;
    if (rule.needsLetter && !LETTER.test(text)) return `Add words: ${rule.noun} cannot be just numbers.`;
    if (options.min && text.length < options.min) return `Enter at least ${options.min} characters.`;
    return blocked(text);
  };
}

const rule = (r: Omit<TextRule, "needsLetter"> & { needsLetter?: boolean }): TextRule => ({ needsLetter: true, ...r });

const CRUISE_TITLE = rule({ symbols: /[&\-'’,.():]/u, leading: "(", characters: "Use letters, numbers and & - ' , . : ( ) only.", symbolsOnly: "Use words or numbers in the title, not just symbols.", max: 160, digitRun: 6, noun: "the title" });
const COMPANY = rule({ symbols: /[&\-'’.,()/]/u, leading: "", characters: "Use letters, numbers and & - ' . , ( ) / only.", symbolsOnly: "Use words, not just symbols.", max: 80, digitRun: 6, noun: "a name" });
const PORT = rule({ symbols: /[\-'’.,()/]/u, leading: "", characters: "Use letters, numbers and - ' . , ( ) / only.", symbolsOnly: "Use a port name, not just symbols.", max: 80, digitRun: 6, noun: "a port name" });
const STAY_NAME = rule({ symbols: /[&\-'’.,()/]/u, leading: "", characters: "Use letters, numbers and & - ' . , ( ) / only.", symbolsOnly: "Use words or numbers in the name, not just symbols.", max: 160, digitRun: 6, noun: "the name" });
const ADDRESS = rule({ symbols: /[\-,.'’/#()&:]/u, leading: "#(", characters: "Use letters, numbers and - , . ' / # ( ) & : only.", symbolsOnly: "Use words or numbers in the address, not just symbols.", max: 300, digitRun: 8, noun: "the address" });
const DESTINATION_NAME = rule({ symbols: /[&\-'’.,()]/u, leading: "", characters: "Use letters, numbers and & - ' . , ( ) only.", symbolsOnly: "Use words in the name, not just symbols.", max: 120, digitRun: 6, noun: "the name" });
const COUNTRY = rule({ symbols: /[&\-'’.,()]/u, leading: "", characters: "Use letters and spaces, with - ' . , & ( ) where the name has them.", symbolsOnly: "Use a country name, not just symbols.", max: 80, noun: "a country name", noDigits: "Country names cannot contain numbers." });
const REGION = rule({ symbols: /[&\-'’.,()]/u, leading: "", characters: "Use letters, numbers and & - ' . , ( ) only.", symbolsOnly: "Use words in the region, not just symbols.", max: 80, digitRun: 6, noun: "the region" });
const PLACE_NAME = rule({ symbols: /[&\-'’.,()/:]/u, leading: "", characters: "Use letters, numbers and & - ' . , ( ) / : only.", symbolsOnly: "Use a place name, not just symbols.", max: 120, digitRun: 6, noun: "a name", needsLetter: false });

export const blockedCruiseTitle = makeBlocked(CRUISE_TITLE);
export const cruiseTitleError = makeError(CRUISE_TITLE, { required: true });
export const blockedCompany = makeBlocked(COMPANY);
export const companyError = makeError(COMPANY, { required: false });
export const blockedPort = makeBlocked(PORT);
export const portError = makeError(PORT, { required: false });
export const blockedStayName = makeBlocked(STAY_NAME);
export const stayNameError = makeError(STAY_NAME, { required: true });
export const blockedAddress = makeBlocked(ADDRESS);
export const addressError = makeError(ADDRESS, { required: false });
export const blockedDestinationName = makeBlocked(DESTINATION_NAME);
export const destinationNameError = makeError(DESTINATION_NAME, { required: true });
export const blockedCountry = makeBlocked(COUNTRY);
export const countryError = makeError(COUNTRY, { required: true, min: 2 });
export const blockedRegion = makeBlocked(REGION);
export const regionError = makeError(REGION, { required: false });
export const blockedPlaceName = makeBlocked(PLACE_NAME);

// -- Prose --------------------------------------------------------------------------------------------------------------

const SUMMARY_MAX = 500;
const PLACE_NOTE_MAX = 600;
const CAPTION_MAX = 200;

/** A summary is prose, so its characters are never restricted: only its length, which is refused rather than cut short. */
export const blockedSummary = (text: string) => (text.length > SUMMARY_MAX ? `Use ${SUMMARY_MAX} characters or fewer.` : undefined);
export const blockedPlaceNote = (text: string) => (text.length > PLACE_NOTE_MAX ? `Use ${PLACE_NOTE_MAX} characters or fewer.` : undefined);
export const proseError = (value: string): string | undefined => summaryError(value);
export const captionError = (value: string): string | undefined => (value.trim() && !ALNUM.test(value) ? "Use words, not just symbols." : value.length > CAPTION_MAX ? `Use ${CAPTION_MAX} characters or fewer.` : undefined);

// -- Numbers ------------------------------------------------------------------------------------------------------------

const MAX_DURATION = 120;
const MAX_PRICE_RUPEES = 20_000_000;

/** Whole days, 1 to 120: so "0", letters, signs and a decimal point can never be typed. */
export function blockedDays(text: string): string | undefined {
  if (!/^\d*$/u.test(text)) return "Use whole numbers only.";
  if (text.startsWith("0")) return "Days start at 1.";
  // More digits only make it larger, so a number already over the limit can never become valid.
  return Number(text) > MAX_DURATION ? `Days cannot be more than ${MAX_DURATION}.` : undefined;
}
export function daysError(value: string): string | undefined {
  const text = value.trim();
  if (!text) return "Enter the number of days.";
  if (!/^[1-9]\d{0,2}$/u.test(text)) return "Enter a whole number of days, 1 or more.";
  return Number(text) > MAX_DURATION ? `Days cannot be more than ${MAX_DURATION}.` : undefined;
}

/** Whole nights, 0 to 120. Optional. */
export function blockedNights(text: string): string | undefined {
  if (!/^\d*$/u.test(text)) return "Use whole numbers only.";
  if (/^0\d/u.test(text)) return "Write nights without a leading zero.";
  return Number(text) > MAX_DURATION ? `Nights cannot be more than ${MAX_DURATION}.` : undefined;
}
export function nightsError(value: string): string | undefined {
  const text = value.trim();
  if (!text) return undefined;
  if (!/^(?:0|[1-9]\d{0,2})$/u.test(text)) return "Enter a whole number of nights, 0 or more.";
  return Number(text) > MAX_DURATION ? `Nights cannot be more than ${MAX_DURATION}.` : undefined;
}

/** Rupees with up to two decimals, as the request turns them into paise. No sign, exponent, letters or leading zeros. */
export function blockedPrice(text: string): string | undefined {
  if (!/^[\d.]*$/u.test(text)) return "Use numbers only, with up to 2 decimals.";
  if (/^\./u.test(text)) return "Start the amount with a digit, like 0.50.";
  if ((text.match(/\./gu) ?? []).length > 1 || /\.\d{3}/u.test(text)) return "Use numbers only, with up to 2 decimals.";
  if (/^0\d/u.test(text)) return "Write the amount without a leading zero.";
  return Number(text) > MAX_PRICE_RUPEES ? "The price cannot be more than 20,000,000." : undefined;
}
export function priceError(value: string): string | undefined {
  const text = value.trim();
  if (!text) return "Enter the starting price.";
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/u.test(text)) return "Enter an amount like 25000 or 25000.50.";
  const amount = Number(text);
  if (amount <= 0) return "Enter an amount above 0.";
  return amount > MAX_PRICE_RUPEES ? "The price cannot be more than 20,000,000." : undefined;
}

/** A whole star rating, 1 to 5: the API takes an integer, so a decimal is not an option. */
export const blockedRating = (text: string) => (/^[1-5]?$/u.test(text) ? undefined : "Enter a whole number from 1 to 5.");
export const ratingError = (value: string) => (!value.trim() || /^[1-5]$/u.test(value.trim()) ? undefined : "Enter a whole number from 1 to 5.");

/** A dropdown only ever holds one of its own options. An empty list means the options have not loaded, so nothing is judged. */
export function choiceError(value: string, allowed: readonly string[], noun: string): string | undefined {
  if (!value) return `Choose ${noun}.`;
  return allowed.length === 0 || allowed.includes(value) ? undefined : "Choose one of the options in the list.";
}

// -- Amenities ----------------------------------------------------------------------------------------------------------

const AMENITY: TextRule = { symbols: /[&\-'’./+()]/u, leading: "", characters: "Use letters, numbers and & - ' . / + ( ) in an amenity, with commas between them.", symbolsOnly: "Use words in each amenity, not just symbols.", max: 60, noun: "an amenity", needsLetter: false };
const MAX_AMENITIES = 60;

export function blockedAmenities(text: string): string | undefined {
  if (/^\s*,/u.test(text) || /,\s*,/u.test(text)) return "Add an amenity before each comma.";
  const blocked = makeBlocked(AMENITY);
  for (const part of text.split(",")) {
    const error = blocked(part);
    if (error) return error;
  }
  return undefined;
}

export function tidyAmenities(value: string): string {
  const parts = value.split(",").map(tidy);
  if (parts.at(-1) === "") parts.pop();
  return parts.join(", ");
}

export function amenitiesError(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const blocked = blockedAmenities(value);
  if (blocked) return blocked;
  const items = value.split(",").map(tidy);
  if (items.at(-1) === "") items.pop();
  for (const item of items) {
    if (!item) return "Remove the empty amenity between commas.";
    if (!ALNUM.test(item)) return "Use words in each amenity, not just symbols.";
  }
  return items.length > MAX_AMENITIES ? `Use ${MAX_AMENITIES} amenities or fewer.` : undefined;
}

// -- Photos, videos and links -------------------------------------------------------------------------------------------

const MB = 1024 * 1024;
export const IMAGE_MIME = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export const VIDEO_MIME = ["video/mp4", "video/webm", "video/quicktime"] as const;
export const IMAGE_MAX_MB = 12;
export const VIDEO_MAX_MB = 100;
const LINK_MAX = 1000;

/** What the API would refuse about a file, said before it is sent. Types and sizes are the upload policy's own. */
export function mediaFileError(file: { name: string; type: string; size: number }, videos: boolean): string | undefined {
  const image = (IMAGE_MIME as readonly string[]).includes(file.type);
  const video = (VIDEO_MIME as readonly string[]).includes(file.type);
  if (!image && !(videos && video)) return `${file.name}: choose a JPG, PNG, WebP or AVIF photo${videos ? ", or an MP4, WebM or MOV video" : ""}.`;
  if (file.size <= 0) return `${file.name}: the file is empty.`;
  const max = image ? IMAGE_MAX_MB : VIDEO_MAX_MB;
  return file.size > max * MB ? `${file.name}: larger than ${max} MB.` : undefined;
}

const DRIVE = /^https:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]{10,})/iu;
const YOUTUBE = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/iu;
const VIMEO = /^https:\/\/(?:www\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/iu;

/** The characters a link can never hold, as the API reads them. Everything else a URL needs (: / ? & = # % . - _) is allowed. */
export function blockedMediaLink(text: string): string | undefined {
  if (text.length > LINK_MAX) return `Use ${LINK_MAX} characters or fewer.`;
  return /[\s"'<>]/u.test(text) ? "A link cannot contain spaces or the characters \" ' < >." : undefined;
}

/** A pasted link, checked the way the API will read it: https, and the real file or video forms Google Drive, YouTube and Vimeo use. */
export function mediaLinkError(raw: string, options: { videos: boolean }): string | undefined {
  const url = raw.trim();
  if (!url) return "Paste a link.";
  const blocked = blockedMediaLink(url);
  if (blocked) return blocked;
  if (!/^https:\/\//iu.test(url)) return "The link must start with https://";
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    return "That is not a valid link.";
  }
  if (!host.includes(".")) return "That is not a valid link.";
  if (/(?:^|\.)(?:drive|docs)\.google\.com$/u.test(host)) return DRIVE.test(url) ? undefined : "That Google Drive link is not to one file. Open the file, choose Share, and copy its link.";
  const youtube = /(?:^|\.)(?:youtube\.com|youtu\.be)$/u.test(host);
  const vimeo = /(?:^|\.)vimeo\.com$/u.test(host);
  if (youtube || vimeo) {
    if (!options.videos) return "A YouTube or Vimeo link is a video. Photos only here.";
    if (youtube) return YOUTUBE.test(url) ? undefined : "Use a link to one YouTube video, like https://www.youtube.com/watch?v=…";
    return VIMEO.test(url) ? undefined : "Use a link to one Vimeo video, like https://vimeo.com/123456789";
  }
  return undefined;
}

// -- Places (highlights) ------------------------------------------------------------------------------------------------

interface Place {
  name?: string;
  description?: string;
}

export type PlaceErrors = { name?: string; description?: string };

/** Every field of a place: the name is required (the API refuses a place without one), the note is prose. */
export function placeErrors(place: Place): PlaceErrors {
  const name = tidy(place.name ?? "");
  const note = place.description ?? "";
  return {
    name: !name ? "Enter the name of this place." : !ALNUM.test(name) ? "Use a place name, not just symbols." : blockedPlaceName(name),
    description: note.trim() && !ALNUM.test(note) ? "Use words, not just symbols." : blockedPlaceNote(note),
  };
}

export function placesError(value: string): string | undefined {
  const places = parseList<Place>(value);
  for (const [i, place] of places.entries()) {
    const found = placeErrors(place);
    const message = found.name ?? found.description;
    if (message) return `Place ${i + 1}: ${message}`;
  }
  return places.length > 40 ? "Use 40 places or fewer." : undefined;
}

export function galleryError(value: string): string | undefined {
  const items = parseList<{ caption?: string }>(value);
  for (const [i, item] of items.entries()) {
    const message = captionError(item.caption ?? "");
    if (message) return `Photo ${i + 1}: ${message}`;
  }
  return items.length > 40 ? "Use 40 photos and videos or fewer." : undefined;
}

// -- The rules of each form ---------------------------------------------------------------------------------------------

export type CheckedType = "blogs" | "cruises" | "stays" | "destinations";
export interface CheckContext {
  /** The destination ids the dropdown offers. */
  destinationIds?: readonly string[];
  typeOptions?: readonly string[];
}
export interface RuleSet {
  keys: readonly string[];
  /** What a text field refuses as it is typed or pasted. */
  guard: (key: string) => ((text: string) => string | undefined) | undefined;
  check: (key: string, value: string, context: CheckContext) => string | undefined;
  tidy: (key: string, value: string) => string;
  /** True when the guards enforce each field's length, so the browser's silent cut-off is not needed. */
  limitsLength: boolean;
}

const SLUG = (value: string) => slugError(value, { noun: "URL slug", max: 160 });

const CRUISE: Record<string, { guard?: (t: string) => string | undefined; check: (v: string, c: CheckContext) => string | undefined }> = {
  title: { guard: blockedCruiseTitle, check: cruiseTitleError },
  slug: { guard: slugTyping, check: SLUG },
  destinationId: { check: (v, c) => choiceError(v, c.destinationIds ?? [], "a destination") },
  cruiseLine: { guard: blockedCompany, check: companyError },
  shipName: { guard: blockedCompany, check: companyError },
  embarkPort: { guard: blockedPort, check: portError },
  disembarkPort: { guard: blockedPort, check: portError },
  durationDays: { guard: blockedDays, check: daysError },
  durationNights: { guard: blockedNights, check: nightsError },
  basePricePaise: { guard: blockedPrice, check: priceError },
  summary: { guard: blockedSummary, check: proseError },
  gallery: { check: galleryError },
  highlights: { check: placesError },
};
const STAY: typeof CRUISE = {
  name: { guard: blockedStayName, check: stayNameError },
  slug: { guard: slugTyping, check: SLUG },
  type: { check: (v, c) => choiceError(v, c.typeOptions ?? [], "a type") },
  destinationId: { check: (v, c) => choiceError(v, c.destinationIds ?? [], "a destination") },
  address: { guard: blockedAddress, check: addressError },
  starRating: { guard: blockedRating, check: ratingError },
  amenities: { guard: blockedAmenities, check: amenitiesError },
  gallery: { check: galleryError },
  highlights: { check: placesError },
};
const DESTINATION: typeof CRUISE = {
  name: { guard: blockedDestinationName, check: destinationNameError },
  slug: { guard: slugTyping, check: SLUG },
  country: { guard: blockedCountry, check: countryError },
  region: { guard: blockedRegion, check: regionError },
  summary: { guard: blockedSummary, check: proseError },
  gallery: { check: galleryError },
  highlights: { check: placesError },
};
const NAME_LIKE = new Set(["title", "name", "cruiseLine", "shipName", "embarkPort", "disembarkPort", "address", "country", "region"]);
const NUMBER_LIKE = new Set(["durationDays", "durationNights", "basePricePaise", "starRating"]);

function fromTable(table: typeof CRUISE): RuleSet {
  return {
    keys: Object.keys(table),
    guard: (key) => table[key]?.guard,
    check: (key, value, context) => table[key]?.check(value, context),
    tidy: (key, value) => (NAME_LIKE.has(key) ? tidy(value) : key === "amenities" ? tidyAmenities(value) : NUMBER_LIKE.has(key) ? value.trim() : value),
    limitsLength: true,
  };
}

/** Blogs keep the rules they had; the other three forms get the field rules above. Anything else has none. */
export function rulesFor(type: string): RuleSet | undefined {
  if (type === "blogs") {
    return {
      keys: ["title", "slug", "category", "author", "summary", "tags"],
      guard: (key) => BLOG_GUARDS[key],
      check: (key, value) => blogFieldError(key as Parameters<typeof blogFieldError>[0], value),
      tidy: tidyBlogField,
      limitsLength: false,
    };
  }
  if (type === "cruises") return fromTable(CRUISE);
  if (type === "stays") return fromTable(STAY);
  if (type === "destinations") return fromTable(DESTINATION);
  return undefined;
}

export type FormErrors = Record<string, string | undefined>;

/** Every field, once more, before saving. A saved record is only judged on what was changed, so an old value never blocks it. */
export function formErrors(rules: RuleSet, form: Record<string, string | boolean>, context: CheckContext, saved?: Record<string, string | boolean>): FormErrors {
  const errors: FormErrors = {};
  for (const key of rules.keys) {
    const value = String(form[key] ?? "");
    if (saved && value.trim() && value === String(saved[key] ?? "")) continue;
    const error = rules.check(key, value, context);
    if (error) errors[key] = error;
  }
  return errors;
}

