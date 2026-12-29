/** Field definitions for the catalogue editor, mirroring the API's per-type schemas. */
export type FieldKind = "text" | "textarea" | "richtext" | "int" | "number" | "price" | "bool" | "lines" | "csv" | "select" | "destination" | "slug" | "date" | "image" | "gallery" | "highlights";

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  /** Tab this field sits under. A type whose fields have no group is shown as one long form, as before. */
  group?: string;
  required?: boolean;
  hint?: string;
  options?: Array<[string, string]>;
  max?: number;
  min?: number;
}

export const EDITABLE = ["destinations", "packages", "experiences", "events"] as const;
export type EditableType = (typeof EDITABLE)[number];

export const TYPE_LABEL: Record<EditableType, string> = { destinations: "destination", packages: "package", experiences: "experience", events: "event" };

/** The field that holds the human title for each type. */
export const TITLE_KEY: Record<EditableType, string> = { destinations: "name", packages: "title", experiences: "title", events: "title" };

export const FIELDS: Record<EditableType, FieldDef[]> = {
  destinations: [
    { key: "name", label: "Name", kind: "text", required: true, max: 120 },
    { key: "slug", label: "URL slug", kind: "slug", required: true },
    { key: "country", label: "Country", kind: "text", required: true, max: 80, hint: "Decides the website group: India shows under Destinations > India, any other country under International." },
    { key: "region", label: "Region", kind: "text", max: 80, hint: "Type \"Islands\" (or the island name) to also list this place under Destinations > Islands." },
    { key: "summary", label: "Short summary", kind: "textarea", max: 500 },
    { key: "description", label: "Description", kind: "richtext" },
    { key: "heroMediaId", label: "Cover photo", kind: "image", hint: "Shown on cards and at the top of the page." },
    { key: "gallery", label: "Photos and videos", kind: "gallery", hint: "Add as many as you like. Drag them in, browse, or paste a Google Drive, YouTube or Vimeo link." },
    { key: "highlights", label: "Places to see", kind: "highlights", hint: "The sights of this destination, each with a short note and an optional photo." },
    { key: "sortOrder", label: "Sort order", kind: "int", hint: "Lower numbers appear first." },
  ],
  packages: [
    { key: "title", label: "Title", kind: "text", required: true, max: 160 },
    { key: "slug", label: "URL slug", kind: "slug", required: true },
    { key: "destinationId", label: "Destination", kind: "destination", required: true },
    { key: "durationDays", label: "Days", kind: "int", required: true, min: 1 },
    { key: "durationNights", label: "Nights", kind: "int", min: 0 },
    { key: "basePricePaise", label: "Starting price per person (INR)", kind: "price", required: true, hint: "The price customers pay. For an offer, enter the reduced price here." },
    { key: "originalPricePaise", label: "Original price before offer (INR)", kind: "price", hint: "Fill this to put the package in the Offers tab. It must be higher than the price above and is shown struck through. Leave empty for no offer." },
    { key: "isInternational", label: "International trip", kind: "bool", hint: "Affects tax (TCS)." },
    { key: "summary", label: "Short summary", kind: "textarea", max: 500 },
    { key: "description", label: "Description", kind: "richtext" },
    { key: "heroMediaId", label: "Cover photo", kind: "image", hint: "Shown on cards and at the top of the page." },
    { key: "gallery", label: "Photos and videos", kind: "gallery", hint: "Add as many as you like. Drag them in, browse, or paste a Google Drive, YouTube or Vimeo link." },
    { key: "highlights", label: "What you will see", kind: "highlights", hint: "The highlights of this experience, each with a short note and an optional photo." },
    { key: "tags", label: "Tags", kind: "csv", hint: "Comma separated, e.g. beach, family" },
    { key: "inclusions", label: "What is included", kind: "lines", hint: "One per line" },
    { key: "exclusions", label: "What is not included", kind: "lines", hint: "One per line" },
  ],
  events: [
    { key: "title", label: "Event name", kind: "text", required: true, max: 160, group: "Basics", hint: "What customers see, e.g. \"Tomorrowland Thailand 2026 \u2013 Platinum Package\"." },
    { key: "slug", label: "URL slug", kind: "slug", required: true, group: "Basics" },
    { key: "tagline", label: "Tagline", kind: "text", max: 160, group: "Basics", hint: "The short line under the name, e.g. \"More music. More magic.\"" },
    { key: "destinationId", label: "Destination", kind: "destination", required: true, group: "Basics" },
    { key: "venue", label: "Where it happens", kind: "text", max: 160, group: "Basics", hint: "Shown on the card and page, e.g. \"Wisdom Valley, Pattaya, Chonburi\"." },
    { key: "summary", label: "Short summary", kind: "textarea", max: 500, group: "Basics" },
    { key: "description", label: "Full description", kind: "richtext", group: "Basics" },

    { key: "startDate", label: "Starts on", kind: "date", required: true, group: "Dates and pricing", hint: "First day of the trip." },
    { key: "endDate", label: "Ends on", kind: "date", required: true, group: "Dates and pricing", hint: "Last day of the trip." },
    { key: "durationDays", label: "Days", kind: "int", required: true, min: 1, group: "Dates and pricing" },
    { key: "durationNights", label: "Nights", kind: "int", min: 0, group: "Dates and pricing" },
    { key: "basePricePaise", label: "Price per person, twin sharing (INR)", kind: "price", required: true, group: "Dates and pricing", hint: "The headline price: one person, two sharing a room." },
    { key: "originalPricePaise", label: "Price before offer (INR)", kind: "price", group: "Dates and pricing", hint: "Fill this only for an offer. It must be higher than the price above and is shown struck through." },
    { key: "singleSupplementPaise", label: "Single room supplement (INR)", kind: "price", group: "Dates and pricing", hint: "Added per person for a room of their own. Leave empty if you do not sell single rooms." },
    { key: "tripleSharingPaise", label: "Price per person, triple sharing (INR)", kind: "price", group: "Dates and pricing", hint: "Leave empty if you do not sell a third bed." },
    { key: "childPricePaise", label: "Price per child (INR)", kind: "price", group: "Dates and pricing", hint: "Leave empty to use the usual child share of the adult price." },
    { key: "priceNote", label: "What the price covers", kind: "text", max: 200, group: "Dates and pricing", hint: "e.g. \"per person (excluding flights), twin sharing basis\"." },
    { key: "isInternational", label: "International trip", kind: "bool", group: "Dates and pricing", hint: "Affects tax (TCS)." },
    { key: "salesOpenAt", label: "Bookings open on", kind: "date", group: "Dates and pricing", hint: "Leave empty to sell as soon as the event is published." },
    { key: "salesCloseAt", label: "Bookings close on", kind: "date", group: "Dates and pricing", hint: "Leave empty to sell until the event starts." },

    { key: "seatsNote", label: "Urgency line", kind: "text", max: 120, group: "Places", hint: "Shown only when you have not set a number of places, e.g. \"Limited seats\". With places set, the real count is shown instead." },

    { key: "tags", label: "Tags", kind: "csv", group: "What is included", hint: "Comma separated, e.g. music, festival, international" },
    { key: "inclusions", label: "What is included", kind: "lines", group: "What is included", hint: "One per line" },
    { key: "exclusions", label: "What is not included", kind: "lines", group: "What is included", hint: "One per line" },

    { key: "heroMediaId", label: "Cover photo", kind: "image", group: "Media", hint: "The poster shown on cards and at the top of the page." },
    { key: "gallery", label: "Photos and videos", kind: "gallery", group: "Media", hint: "Add as many as you like. Drag them in, browse, or paste a YouTube, Vimeo or Google Drive link for video." },
    { key: "highlights", label: "Highlights", kind: "highlights", group: "Media", hint: "The best bits of the event, each with a short note and an optional photo." },

    { key: "featured", label: "Show on the home page", kind: "bool", group: "Publishing", hint: "Featured events appear in the Events section of the customer home page." },
    { key: "sortOrder", label: "Sort order", kind: "int", group: "Publishing", hint: "Lower numbers appear first." },
  ],
  experiences: [
    { key: "title", label: "Title", kind: "text", required: true, max: 160 },
    { key: "slug", label: "URL slug", kind: "slug", required: true },
    { key: "destinationId", label: "Destination", kind: "destination", required: true },
    { key: "durationHours", label: "Duration (hours)", kind: "number", min: 0 },
    { key: "basePricePaise", label: "Price per person (INR)", kind: "price", required: true },
    { key: "summary", label: "Short summary", kind: "textarea", max: 500 },
    { key: "description", label: "Description", kind: "richtext" },
    { key: "heroMediaId", label: "Cover photo", kind: "image", hint: "Shown on cards and at the top of the page." },
    { key: "gallery", label: "Photos and videos", kind: "gallery", hint: "Add as many as you like. Drag them in, browse, or paste a Google Drive, YouTube or Vimeo link." },
    { key: "highlights", label: "Ports and highlights", kind: "highlights", hint: "Each port or moment on this sailing, with a short note and an optional photo." },
    { key: "tags", label: "Categories", kind: "csv", hint: "Pick every category this experience belongs to. It then shows under those filters on the website.", options: [["trekking", "Trekking"], ["solo-travel", "Solo travel"], ["adventure", "Adventure"], ["wildlife", "Wildlife"], ["water-sports", "Water sports"], ["cultural", "Cultural"]] },
  ],
};

export type FormState = Record<string, string | boolean>;

/** Description is stored as JSON; plain text round-trips through `{ text }`. */
export function textOf(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join("\n\n");
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of ["text", "body", "content", "value", "markdown"]) if (o[k] !== undefined) return textOf(o[k]);
  }
  return "";
}

/** Gallery and highlights live in the form as JSON text. */
export function parseList<T>(raw: string | boolean | undefined): T[] {
  try {
    const v = JSON.parse(String(raw ?? "[]"));
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

/** API object -> form strings. */
export function toForm(type: EditableType, data: Record<string, unknown>): FormState {
  const out: FormState = {};
  for (const f of FIELDS[type]) {
    const v = data[f.key];
    switch (f.kind) {
      case "bool":
        out[f.key] = Boolean(v);
        break;
      case "price":
        out[f.key] = typeof v === "number" ? String(v / 100) : "";
        break;
      case "lines":
        out[f.key] = Array.isArray(v) ? v.join("\n") : "";
        break;
      case "csv":
        out[f.key] = Array.isArray(v) ? v.join(", ") : "";
        break;
      case "richtext":
        out[f.key] = textOf(v);
        break;
      case "gallery":
      case "highlights":
        out[f.key] = JSON.stringify(Array.isArray(v) ? v : []);
        break;
      // The API sends a full timestamp; a date input only accepts YYYY-MM-DD.
      case "date":
        out[f.key] = typeof v === "string" ? v.slice(0, 10) : "";
        break;
      default:
        out[f.key] = v === null || v === undefined ? "" : String(v);
    }
  }
  return out;
}

/** Form strings -> API payload (empty optional fields are omitted). */
export function toPayload(type: EditableType, form: FormState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of FIELDS[type]) {
    const raw = form[f.key];
    switch (f.kind) {
      case "bool":
        out[f.key] = Boolean(raw);
        break;
      case "int":
      case "number": {
        const s = String(raw ?? "").trim();
        if (s !== "") out[f.key] = Number(s);
        break;
      }
      case "price": {
        const s = String(raw ?? "").trim();
        if (s !== "") out[f.key] = Math.round(Number(s) * 100);
        break;
      }
      case "lines": {
        const list = String(raw ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
        out[f.key] = list;
        break;
      }
      case "csv": {
        const list = String(raw ?? "").split(",").map((x) => x.trim()).filter(Boolean);
        out[f.key] = list;
        break;
      }
      case "richtext": {
        const s = String(raw ?? "").trim();
        if (s) out[f.key] = { text: s };
        break;
      }
      case "gallery": {
        const list = parseList<{ mediaId?: string; caption?: string }>(raw).filter((g) => g.mediaId);
        out[f.key] = list.map((g) => ({ mediaId: g.mediaId, ...(g.caption?.trim() ? { caption: g.caption.trim() } : {}) }));
        break;
      }
      case "highlights": {
        const list = parseList<{ name?: string; description?: string; mediaId?: string }>(raw).filter((h) => h.name?.trim());
        out[f.key] = list.map((h) => ({ name: h.name!.trim(), ...(h.description?.trim() ? { description: h.description.trim() } : {}), ...(h.mediaId ? { mediaId: h.mediaId } : {}) }));
        break;
      }
      case "slug": {
        const s = slugify(String(raw ?? "")).replace(/^-+|-+$/g, "");
        if (s !== "") out[f.key] = s;
        break;
      }
      default: {
        const s = String(raw ?? "").trim();
        if (s !== "") out[f.key] = s;
      }
    }
  }
  return out;
}

/** The API accepts lowercase letters, digits and single hyphens only. Safe to apply while typing. */
export const slugify = (v: string): string =>
  v
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "");

export const missingRequired = (type: EditableType, form: FormState): string[] =>
  FIELDS[type].filter((f) => f.required && (f.kind === "bool" ? false : String(form[f.key] ?? "").trim() === "")).map((f) => f.label);

/** Tab order for the types that group their fields. A type absent here keeps the single-form layout. */
export const GROUPS: Partial<Record<EditableType, string[]>> = {
  events: ["Basics", "Dates and pricing", "Places", "What is included", "Media", "Itinerary", "Publishing"],
};
