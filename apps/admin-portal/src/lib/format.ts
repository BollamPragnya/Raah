const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inrExact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

/** Money is integer paise everywhere in the API. */
/** Whole rupees stay clean (Rs 1,296); anything with paise shows both decimals (Rs 0.40) so small lines never read as zero. */
export const rupees = (paise: number, exact = false): string => (exact || paise % 100 !== 0 ? inrExact : inr).format(paise / 100);

export const date = (iso: string | null | undefined): string =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-";

export const dateTime = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "-";

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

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

/** Axis-friendly rupees from paise, Indian style: Rs 1.2K, Rs 3.5L, Rs 2Cr. */
export function compactRupees(paise: number): string {
  const r = paise / 100;
  const t = (n: number) => String(+n.toFixed(1));
  if (r >= 1e7) return `₹${t(r / 1e7)}Cr`;
  if (r >= 1e5) return `₹${t(r / 1e5)}L`;
  if (r >= 1e3) return `₹${t(r / 1e3)}K`;
  return `₹${t(r)}`;
}

/** "2026-10-07" as "7 Oct" and "Wed, 7 Oct 2026". Plain dates, so no timezone shift. */
export const shortDay = (iso: string): string => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
export const longDay = (iso: string): string => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
