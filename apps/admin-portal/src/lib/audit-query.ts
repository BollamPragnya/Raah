export interface AuditFilters {
  action: string;
  entity: string;
  actor: string;
  from: string;
  to: string;
}

export const EMPTY_AUDIT_FILTERS: AuditFilters = { action: "", entity: "", actor: "", from: "", to: "" };

/** A date typed in a <input type="date"> becomes the start / end of that day in the viewer's zone. */
const boundary = (d: string, end: boolean): string | undefined => {
  if (!d) return undefined;
  const t = new Date(`${d}T${end ? "23:59:59.999" : "00:00:00.000"}`);
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString();
};

/** Query string for GET /admin/audit (K19). Blank filters are left out. */
export function auditParams(f: AuditFilters, extra: { cursor?: string | null; limit?: number } = {}): URLSearchParams {
  const p = new URLSearchParams();
  if (f.action.trim()) p.set("action", f.action.trim());
  if (f.entity.trim()) p.set("entity", f.entity.trim());
  if (f.actor.trim()) p.set("actor", f.actor.trim());
  const from = boundary(f.from, false);
  const to = boundary(f.to, true);
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  if (extra.cursor) p.set("cursor", extra.cursor);
  if (extra.limit) p.set("limit", String(extra.limit));
  return p;
}
