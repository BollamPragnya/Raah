export type PropType = "string" | "number" | "boolean";

export interface PropDef {
  type: PropType;
  required?: boolean;
  maxLength?: number;
}

/** One line of the property editor. */
export interface PropRow {
  name: string;
  type: PropType;
  required: boolean;
  maxLength: string;
}

export const emptyRow = (): PropRow => ({ name: "", type: "string", required: false, maxLength: "" });

export const NAME_PATTERN = /^[a-z][a-z0-9_]{1,50}$/;
const PROP_PATTERN = /^[a-z][a-z0-9_]{0,50}$/;

export const rowsFromProps = (props: Record<string, PropDef>): PropRow[] =>
  Object.entries(props).map(([name, d]) => ({ name, type: d.type, required: !!d.required, maxLength: d.maxLength ? String(d.maxLength) : "" }));

/** Editor rows to the API's `properties`. Blank rows are skipped; the first problem found is returned instead. */
export function propsFromRows(rows: PropRow[]): { props: Record<string, PropDef> } | { error: string } {
  const props: Record<string, PropDef> = {};
  for (const r of rows) {
    const name = r.name.trim();
    if (!name) continue;
    if (!PROP_PATTERN.test(name)) return { error: `"${name}": use lower-case letters, digits and underscores, starting with a letter.` };
    if (name in props) return { error: `"${name}" is listed twice.` };
    const def: PropDef = { type: r.type };
    if (r.required) def.required = true;
    if (r.maxLength.trim()) {
      const n = Number(r.maxLength);
      if (r.type !== "string") return { error: `"${name}": a maximum length only applies to text.` };
      if (!Number.isInteger(n) || n < 1 || n > 1000) return { error: `"${name}": maximum length must be a whole number from 1 to 1000.` };
      def.maxLength = n;
    }
    props[name] = def;
  }
  if (Object.keys(props).length === 0) return { error: "Add at least one property." };
  if (Object.keys(props).length > 30) return { error: "An event can have at most 30 properties." };
  return { props };
}
