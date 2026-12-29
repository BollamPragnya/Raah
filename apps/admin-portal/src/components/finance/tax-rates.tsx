"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime, rupees } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface Rate {
  id: string;
  kind: "GST" | "TCS" | "GSTIN";
  sac: string | null;
  productType: string | null;
  ratePct: number | null;
  tcsHighPct: number | null;
  tcsThresholdPaise: number | null;
  gstin: string | null;
  description: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: "CURRENT" | "SCHEDULED" | "SUPERSEDED";
}

interface View {
  rates: Rate[];
  current: { gstin: string; tcs: { thresholdPaise: number; highBps: number } };
  placeholders: Array<{ field: string; value: string; note: string }>;
}

const PRODUCTS = ["PACKAGE", "CUSTOM_PACKAGE", "EXPERIENCE", "CRUISE", "ROOM_TYPE", "HOTEL", "FLIGHT"];
const TONE = { CURRENT: "success", SCHEDULED: "info", SUPERSEDED: "neutral" } as const;

const what = (r: Rate): string => (r.kind === "GST" ? `${r.productType ?? "Everything else"}${r.sac ? ` · SAC ${r.sac}` : ""}` : r.kind === "TCS" ? `${r.productType ?? ""} overseas` : "Supplier GSTIN");
const value = (r: Rate): string =>
  r.kind === "GST" ? `${r.ratePct}% GST` : r.kind === "TCS" ? `${r.ratePct}% up to ${rupees(r.tcsThresholdPaise ?? 0)}, then ${r.tcsHighPct}%` : (r.gstin ?? "");

type Kind = "GST" | "TCS" | "GSTIN";

function AddRate({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = useState<Kind>("GST");
  const [product, setProduct] = useState("CRUISE");
  const [sac, setSac] = useState("");
  const [pct, setPct] = useState("");
  const [high, setHigh] = useState("");
  const [threshold, setThreshold] = useState("");
  const [gstin, setGstin] = useState("");
  const [from, setFrom] = useState("");
  const [note, setNote] = useState("");

  const body = (): Record<string, unknown> => {
    const base = { effectiveFrom: from ? new Date(`${from}T00:00:00`).toISOString() : undefined, description: note.trim() || undefined };
    if (kind === "GST") return { ...base, productType: product || undefined, sac: sac.trim() || undefined, ratePct: Number(pct) };
    if (kind === "TCS") return { ...base, tcs: { lowPct: Number(pct), highPct: high ? Number(high) : undefined, thresholdPaise: threshold ? Math.round(Number(threshold) * 100) : undefined } };
    return { ...base, gstin: gstin.trim() };
  };
  const ready = kind === "GSTIN" ? gstin.trim().length === 15 : pct !== "" && Number.isFinite(Number(pct));
  const add = useMutation({ mutationFn: () => api("admin/tax/rates", { method: "POST", body: body() }), onSuccess: onDone });

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if ((await confirmDialog("Add this rate? It applies to prices and invoices from the date you chose and cannot be edited afterwards (add a newer one to change it)."))) add.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="What">
          <Select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="GST">GST rate and SAC</option>
            <option value="TCS">TCS on overseas packages</option>
            <option value="GSTIN">Supplier GSTIN</option>
          </Select>
        </Field>
        <Field label="Starts on" hint="Empty means now. Not in the past.">
          <Input type="date" min={new Date().toISOString().slice(0, 10)} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Note (kept in the audit log)">
          <Input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. confirmed by the adviser, 15 Oct" />
        </Field>
      </div>

      {kind === "GST" && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Product">
            <Select value={product} onChange={(e) => setProduct(e.target.value)}>
              <option value="">Everything else</option>
              {PRODUCTS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </Select>
          </Field>
          <Field label="SAC" hint="4 to 8 digits, printed on invoices. Needs a product.">
            <Input inputMode="numeric" maxLength={8} value={sac} onChange={(e) => setSac(e.target.value.replace(/\D/g, ""))} placeholder="996422" />
          </Field>
          <Field label="GST rate (%)">
            <Input type="number" min={0} max={100} step="0.01" value={pct} onChange={(e) => setPct(e.target.value)} placeholder="18" />
          </Field>
        </div>
      )}
      {kind === "TCS" && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Rate up to the threshold (%)">
            <Input type="number" min={0} max={100} step="0.01" value={pct} onChange={(e) => setPct(e.target.value)} />
          </Field>
          <Field label="Rate above it (%)" hint="Empty keeps the current one.">
            <Input type="number" min={0} max={100} step="0.01" value={high} onChange={(e) => setHigh(e.target.value)} />
          </Field>
          <Field label="Threshold per customer per year (INR)" hint="Empty keeps the current one.">
            <Input type="number" min={0} step="1" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          </Field>
        </div>
      )}
      {kind === "GSTIN" && (
        <Field label="GSTIN" hint="15 characters, as registered.">
          <Input maxLength={15} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} className="max-w-xs font-mono" />
        </Field>
      )}
      {add.error && <Alert>{errorText(add.error)}</Alert>}
      <Button type="submit" loading={add.isPending} disabled={!ready}>
        Add rate
      </Button>
    </form>
  );
}

/** Dated GST/SAC, TCS and GSTIN values. Nothing is edited in place: a new row replaces the old one from its start date. */
export function TaxRates() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["tax-rates"], queryFn: () => api<View>("admin/tax/rates") });
  const done = () => qc.invalidateQueries({ queryKey: ["tax-rates"] });
  return (
    <Card className="space-y-4 p-5">
      <h2 className="text-lg font-bold">Tax rates</h2>
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.error || !q.data ? (
        <Alert>{errorText(q.error)}</Alert>
      ) : (
        <>
          {q.data.placeholders.length > 0 && (
            <Alert tone="warning">
              <span className="font-semibold">Still stand-in values. Confirm these with your tax adviser before going live:</span>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {q.data.placeholders.map((p) => (
                  <li key={p.field}>
                    <strong>{p.field}</strong> ({p.value}): {p.note}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <DataTable
            rows={q.data.rates}
            rowKey={(r) => r.id}
            empty="No rates set here yet. The built-in defaults apply."
            columns={[
              { header: "Applies to", cell: (r) => what(r) },
              { header: "Value", cell: (r) => <span className="font-semibold">{value(r)}</span> },
              { header: "From", cell: (r) => dateTime(r.effectiveFrom) },
              { header: "Until", cell: (r) => (r.effectiveTo ? dateTime(r.effectiveTo) : "-") },
              { header: "Note", cell: (r) => <span className="text-xs text-muted">{r.description ?? ""}</span> },
              { header: "Status", cell: (r) => <Badge tone={TONE[r.status]}>{r.status === "CURRENT" ? "In force" : r.status === "SCHEDULED" ? "Scheduled" : "Replaced"}</Badge> },
            ]}
          />
          <div className="border-t border-border pt-4">
            <h3 className="mb-3 font-semibold">Add or change a rate</h3>
            <AddRate onDone={done} />
          </div>
        </>
      )}
    </Card>
  );
}
