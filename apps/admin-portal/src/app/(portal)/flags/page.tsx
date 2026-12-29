"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { confirmDialog } from "@/components/ui/confirm";

interface Flag {
  key: string;
  enabled: boolean;
  rolloutPct: number;
  description: string | null;
  rules: { userIds?: string[]; roles?: string[] } | null;
}
interface Experiment {
  key: string;
  variants: Array<{ key: string; weight: number }>;
  trafficPct: number;
  status: "DRAFT" | "RUNNING" | "STOPPED";
}

const KEY_PATTERN = "[a-z][a-z0-9_.\\-]{1,59}";

function Flags() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["flags"], queryFn: () => api<Flag[]>("admin/flags") });
  const [f, setF] = useState({ key: "", pct: "100", description: "", enabled: true });
  const save = useMutation({
    mutationFn: (v: { key: string; enabled: boolean; rolloutPct: number; description?: string; rules?: Flag["rules"] }) => api("admin/flags", { method: "PUT", body: v }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["flags"] }),
  });
  const remove = useMutation({ mutationFn: (key: string) => api(`admin/flags/${key}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["flags"] }) });

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Feature flags</h2>
      <p className="text-sm text-muted">Switch features on for everyone, or a percentage of visitors (each visitor always gets the same answer).</p>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(x) => x.key}
        empty="No flags yet"
        columns={[
          { header: "Key", cell: (x) => <span className="font-mono text-xs">{x.key}</span> },
          { header: "Description", cell: (x) => x.description ?? "-" },
          { header: "Rollout", cell: (x) => `${x.rolloutPct}%` },
          { header: "State", cell: (x) => <Badge tone={x.enabled ? "success" : "neutral"}>{x.enabled ? "On" : "Off"}</Badge> },
          {
            header: "",
            cell: (x) => (
              <span className="flex gap-1">
                <Button variant="ghost" onClick={() => save.mutate({ key: x.key, enabled: !x.enabled, rolloutPct: x.rolloutPct, description: x.description ?? undefined, rules: x.rules ?? undefined })}>
                  {x.enabled ? "Turn off" : "Turn on"}
                </Button>
                <Button variant="ghost" className="text-danger" onClick={async () => (await confirmDialog(`Delete flag ${x.key}?`)) && remove.mutate(x.key)}>
                  Delete
                </Button>
              </span>
            ),
          },
        ]}
      />
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ key: f.key, enabled: f.enabled, rolloutPct: Number(f.pct), description: f.description || undefined });
          setF({ key: "", pct: "100", description: "", enabled: true });
        }}
      >
        <Field label="Key" hint="lowercase, digits, . _ -">
          <Input required pattern={KEY_PATTERN} value={f.key} onChange={(e) => setF((s) => ({ ...s, key: e.target.value }))} />
        </Field>
        <Field label="Rollout %">
          <Input type="number" min={0} max={100} required value={f.pct} onChange={(e) => setF((s) => ({ ...s, pct: e.target.value }))} className="w-24" />
        </Field>
        <Field label="Description">
          <Input value={f.description} onChange={(e) => setF((s) => ({ ...s, description: e.target.value }))} maxLength={300} />
        </Field>
        <Button type="submit" loading={save.isPending}>
          Save flag
        </Button>
      </form>
      {(save.error || remove.error) && <Alert>{errorText(save.error ?? remove.error)}</Alert>}
    </section>
  );
}

function Experiments() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["experiments"], queryFn: () => api<Experiment[]>("admin/experiments") });
  const [f, setF] = useState({ key: "", variants: "control:50, new:50", traffic: "100", status: "DRAFT" });
  const save = useMutation({
    mutationFn: (v: Experiment) => api("admin/experiments", { method: "PUT", body: v }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["experiments"] }),
  });
  const parse = (s: string) => s.split(",").map((p) => p.trim()).filter(Boolean).map((p) => { const [key, w] = p.split(":"); return { key: key!.trim(), weight: Number(w ?? 1) }; });

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Experiments</h2>
      <p className="text-sm text-muted">A/B tests. Traffic is the share of visitors who enter the test; weights split them between variants.</p>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(x) => x.key}
        empty="No experiments yet"
        columns={[
          { header: "Key", cell: (x) => <span className="font-mono text-xs">{x.key}</span> },
          { header: "Variants", cell: (x) => x.variants.map((v) => `${v.key} (${v.weight})`).join(", ") },
          { header: "Traffic", cell: (x) => `${x.trafficPct}%` },
          { header: "Status", cell: (x) => <Badge tone={x.status === "RUNNING" ? "success" : x.status === "STOPPED" ? "danger" : "neutral"}>{x.status.toLowerCase()}</Badge> },
          {
            header: "",
            cell: (x) => (
              <Select aria-label={`Status of ${x.key}`} value={x.status} onChange={(e) => save.mutate({ ...x, status: e.target.value as Experiment["status"] })}>
                <option value="DRAFT">Draft</option>
                <option value="RUNNING">Running</option>
                <option value="STOPPED">Stopped</option>
              </Select>
            ),
          },
        ]}
      />
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ key: f.key, variants: parse(f.variants), trafficPct: Number(f.traffic), status: f.status as Experiment["status"] });
          setF({ key: "", variants: "control:50, new:50", traffic: "100", status: "DRAFT" });
        }}
      >
        <Field label="Key">
          <Input required value={f.key} onChange={(e) => setF((s) => ({ ...s, key: e.target.value }))} />
        </Field>
        <Field label="Variants" hint="name:weight, name:weight">
          <Input required value={f.variants} onChange={(e) => setF((s) => ({ ...s, variants: e.target.value }))} className="w-64" />
        </Field>
        <Field label="Traffic %">
          <Input type="number" min={0} max={100} required value={f.traffic} onChange={(e) => setF((s) => ({ ...s, traffic: e.target.value }))} className="w-24" />
        </Field>
        <Button type="submit" loading={save.isPending}>
          Save experiment
        </Button>
      </form>
      {save.error && <Alert>{errorText(save.error)}</Alert>}
    </section>
  );
}

export default function FlagsPage() {
  return (
    <div className="space-y-10">
      <PageHeader title="Flags and experiments" />
      <Card className="space-y-8 p-5">
        <Flags />
        <Experiments />
      </Card>
    </div>
  );
}
