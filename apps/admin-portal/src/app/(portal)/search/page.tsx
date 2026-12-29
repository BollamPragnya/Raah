"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { confirmDialog } from "@/components/ui/confirm";

interface Synonym {
  id: string;
  terms: string[];
  active: boolean;
}
interface Weights {
  conversion: number;
  rating: number;
  margin: number;
  availability: number;
}

function Synonyms() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["synonyms"], queryFn: () => api<Synonym[]>("admin/search/synonyms") });
  const [terms, setTerms] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["synonyms"] });
  const add = useMutation({ mutationFn: () => api("admin/search/synonyms", { method: "POST", body: { terms: terms.split(",").map((t) => t.trim()).filter(Boolean) } }), onSuccess: () => { setTerms(""); refresh(); } });
  const toggle = useMutation({ mutationFn: (s: Synonym) => api(`admin/search/synonyms/${s.id}`, { method: "PUT", body: { terms: s.terms, active: !s.active } }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api(`admin/search/synonyms/${id}`, { method: "DELETE" }), onSuccess: refresh });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Synonyms</h2>
      <p className="text-xs text-muted">Terms in one set find each other, e.g. &ldquo;beach, seaside, coast&rdquo;.</p>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(s) => s.id}
        empty="No synonyms yet"
        columns={[
          { header: "Terms", cell: (s) => s.terms.join(", ") },
          { header: "State", cell: (s) => <Badge tone={s.active ? "success" : "neutral"}>{s.active ? "Active" : "Paused"}</Badge> },
          {
            header: "",
            cell: (s) => (
              <span className="flex gap-1">
                <Button variant="ghost" onClick={() => toggle.mutate(s)}>
                  {s.active ? "Pause" : "Resume"}
                </Button>
                <Button variant="ghost" className="text-danger" onClick={() => remove.mutate(s.id)}>
                  Delete
                </Button>
              </span>
            ),
          },
        ]}
      />
      <form
        className="flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <Field label="New set (comma separated, at least two)">
          <Input required value={terms} onChange={(e) => setTerms(e.target.value)} className="w-80" />
        </Field>
        <Button type="submit" loading={add.isPending}>
          Add
        </Button>
      </form>
      {(add.error || toggle.error || remove.error) && <Alert>{errorText(add.error ?? toggle.error ?? remove.error)}</Alert>}
    </Card>
  );
}

const SIGNALS: Array<[keyof Weights, string, string]> = [
  ["conversion", "Popularity", "Recent confirmed bookings"],
  ["rating", "Rating", "Average review stars"],
  ["margin", "Margin", "How profitable the product is for us"],
  ["availability", "Availability", "Lift for products with seats over sold-out ones"],
];

function Ranking() {
  const q = useQuery({ queryKey: ["ranking"], queryFn: () => api<Weights>("admin/search/ranking") });
  const qc = useQueryClient();
  const [w, setW] = useState<Weights>();
  const cur = w ?? q.data;
  const save = useMutation({ mutationFn: () => api<Weights>("admin/search/ranking", { method: "PUT", body: cur }), onSuccess: (r) => { setW(undefined); qc.setQueryData(["ranking"], r); } });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Ranking weights</h2>
      <p className="text-xs text-muted">How much each signal can lift a result above plain text relevance. 0 turns a signal off.</p>
      {cur && (
        <div className="grid gap-3 sm:grid-cols-2">
          {SIGNALS.map(([k, label, hint]) => (
            <Field key={k} label={label} hint={hint}>
              <Input type="number" min={0} max={5} step="0.05" value={cur[k]} onChange={(e) => setW({ ...cur, [k]: Number(e.target.value) })} />
            </Field>
          ))}
        </div>
      )}
      {save.error && <Alert>{errorText(save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">Saved. Searches use the new weights within 30 seconds.</Alert>}
      <Button loading={save.isPending} disabled={!w} onClick={() => save.mutate()}>
        Save weights
      </Button>
    </Card>
  );
}

function Diagnostics() {
  const [days, setDays] = useState("7");
  const zero = useQuery({ queryKey: ["zero", days], queryFn: () => api<Array<{ query: string; searches: number }>>("admin/search/zero-results", { query: { days } }) });
  const health = useQuery({ queryKey: ["search-health"], queryFn: () => api<{ engine: string; documents: number }>("admin/search/health") });
  const reindex = useMutation({ mutationFn: () => api<{ indexed: number }>("admin/search/reindex", { method: "POST" }), onSuccess: () => health.refetch() });
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Search health</h2>
        <Button variant="secondary" loading={reindex.isPending} onClick={async () => (await confirmDialog("Rebuild the search index from the catalogue? Searches keep working meanwhile.")) && reindex.mutate()}>
          Rebuild index
        </Button>
      </div>
      <p className="text-sm">
        Engine <strong>{health.data?.engine ?? "..."}</strong> · {health.data ? (health.data.documents >= 0 ? `${health.data.documents} documents` : "engine unreachable") : ""}
        {reindex.isSuccess && ` · reindexed ${reindex.data.indexed}`}
      </p>
      {reindex.error && <Alert>{errorText(reindex.error)}</Alert>}
      <div className="flex items-center justify-between border-t border-border pt-3">
        <h3 className="text-sm font-semibold">Searches with no results</h3>
        <Select aria-label="Period" value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="1">Last day</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </Select>
      </div>
      <DataTable rows={zero.data} loading={zero.isLoading} error={zero.error} rowKey={(r) => r.query} empty="Every search found something" columns={[{ header: "Search", cell: (r) => r.query }, { header: "Times", cell: (r) => r.searches, className: "text-right" }]} />
    </Card>
  );
}

export default function SearchAdmin() {
  return (
    <div className="space-y-6">
      <PageHeader title="Search" />
      <Diagnostics />
      <Synonyms />
      <Ranking />
    </div>
  );
}
