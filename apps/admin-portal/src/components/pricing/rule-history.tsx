"use client";

import { useQuery } from "@tanstack/react-query";
import { Alert, Card } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime, rupees } from "@/lib/format";

interface Revision {
  id: string;
  action: string;
  actorName: string | null;
  changed: Record<string, { from: unknown; to: unknown }> | null;
  note: string | null;
  createdAt: string;
}

/** Basis points and paise are stored, but nobody reads a price change in those. */
function show(field: string, value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (field === "valueBps" || field === "rateBps") return `${Number(value) / 100}%`;
  if (field === "flatPaise" || field === "minPaise" || field === "maxPaise") return rupees(Number(value));
  if (field === "effectiveFrom" || field === "effectiveTo") return dateTime(String(value));
  if (typeof value === "boolean") return value ? "yes" : "no";
  return String(value);
}

const LABEL: Record<string, string> = {
  valueBps: "Percent",
  rateBps: "Rate",
  flatPaise: "Flat amount",
  minPaise: "Minimum",
  maxPaise: "Maximum",
  effectiveFrom: "In force from",
  effectiveTo: "In force until",
  active: "Active",
  productType: "Product type",
  name: "Name",
  scope: "Applies to",
  kind: "Type",
  priority: "Priority",
  region: "Region",
  code: "Tax",
};

const SAID: Record<string, string> = {
  created: "Created",
  superseded: "Replaced by a new version",
  ended: "Stopped",
  restored: "Put back",
};

/** Who changed this rule, when, and from what to what. */
export function RuleHistory({ type, id }: { type: "markup" | "tax"; id: string }) {
  const q = useQuery({ queryKey: ["pricing-history", type, id], queryFn: () => api<Revision[]>(`admin/pricing/${type}/${id}/history`) });
  return (
    <Card className="mt-3 space-y-2.5 p-4">
      <h3 className="text-sm font-semibold">Change history</h3>
      {q.error && <Alert>{errorText(q.error)}</Alert>}
      {q.isLoading && <p className="text-sm text-muted">Loading…</p>}
      {!q.isLoading && !q.error && (q.data ?? []).length === 0 && (
        <p className="text-sm text-muted">No recorded changes. Rules changed before this screen existed show only in the dated list above.</p>
      )}
      <ol className="space-y-2">
        {(q.data ?? []).map((r) => {
          const fields = Object.entries(r.changed ?? {});
          return (
            <li key={r.id} className="rounded-xl border border-border bg-surface-2/50 px-3 py-2 text-sm">
              <p>
                <strong>{SAID[r.action] ?? r.action}</strong> by {r.actorName ?? "Someone"} · <span className="text-muted">{dateTime(r.createdAt)}</span>
              </p>
              {fields.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-xs text-muted">
                  {fields.map(([field, change]) => (
                    <li key={field}>
                      {LABEL[field] ?? field}: <span className="line-through">{show(field, change.from)}</span> → <strong className="text-foreground">{show(field, change.to)}</strong>
                    </li>
                  ))}
                </ul>
              )}
              {r.note && <p className="mt-1 text-xs italic text-muted">{r.note}</p>}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
