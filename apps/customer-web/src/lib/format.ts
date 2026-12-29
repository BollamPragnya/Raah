const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inrExact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

/** Minor units of any currency (cents, pence, fils, paise), formatted for that currency. */
export const money = (minor: number, currency: string): string =>
  currency === "INR" ? rupees(minor) : new Intl.NumberFormat("en", { style: "currency", currency }).format(minor / 100);

/** Money is integer paise everywhere in the API. */
/** Whole rupees stay clean (Rs 1,296); anything with paise shows both decimals (Rs 0.40) so small lines never read as zero. */
export const rupees = (paise: number, exact = false): string => (exact || paise % 100 !== 0 ? inrExact : inr).format(paise / 100);

export const date = (iso: string | null | undefined): string =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-";

export const dateTime = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "-";

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The name to prefill forms with. Guest accounts are created with the placeholder "Guest", which is not a person's name. */
export const realName = (name: string | null | undefined): string => (name?.trim().toLowerCase() === "guest" ? "" : (name ?? "").trim());

export const statusLabel = (s: string): string => s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Catalogue descriptions are stored as JSON: plain text, `{ text }`, or a list of blocks. Always returns a string. */
export function textOf(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join("\n\n");
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of ["text", "body", "content", "value", "markdown"]) if (o[k] !== undefined) return textOf(o[k]);
  }
  return "";
}
