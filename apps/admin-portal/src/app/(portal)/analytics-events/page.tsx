"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { emptyRow, NAME_PATTERN, propsFromRows, rowsFromProps, type PropDef, type PropRow, type PropType } from "@/lib/event-schema";

interface EventDef {
  name: string;
  version: number;
  props: Record<string, PropDef>;
  builtIn: boolean;
  enabled: boolean;
}

const keyOf = (e: Pick<EventDef, "name" | "version">) => `${e.name}@${e.version}`;

export default function AnalyticsEventsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["analytics-events"], queryFn: () => api<EventDef[]>("admin/analytics/events") });
  const [editing, setEditing] = useState<EventDef | null>(null);
  const [name, setName] = useState("");
  const [version, setVersion] = useState("1");
  const [rows, setRows] = useState<PropRow[]>([emptyRow()]);
  const [problem, setProblem] = useState<string>();
  const done = () => qc.invalidateQueries({ queryKey: ["analytics-events"] });

  const reset = () => {
    setEditing(null);
    setName("");
    setVersion("1");
    setRows([emptyRow()]);
    setProblem(undefined);
  };

  const save = useMutation({
    mutationFn: (v: { props: Record<string, PropDef> }) =>
      editing
        ? api(`admin/analytics/events/${editing.name}/${editing.version}`, { method: "PUT", body: { properties: v.props } })
        : api("admin/analytics/events", { method: "POST", body: { name: name.trim(), version: Number(version), properties: v.props } }),
    onSuccess: () => {
      reset();
      done();
    },
    onError: (e) => setProblem(errorText(e)),
  });
  const toggle = useMutation({
    mutationFn: (e: EventDef) => api(`admin/analytics/events/${e.name}/${e.version}`, { method: "PUT", body: { enabled: !e.enabled } }),
    onSuccess: done,
    onError: (e) => setProblem(errorText(e)),
  });

  function submit() {
    setProblem(undefined);
    if (!editing && !NAME_PATTERN.test(name.trim())) return setProblem("Name: lower-case letters, digits and underscores, starting with a letter (2 to 51 characters).");
    if (!editing && (!Number.isInteger(Number(version)) || Number(version) < 1)) return setProblem("Version must be a whole number, 1 or more.");
    const r = propsFromRows(rows);
    if ("error" in r) return setProblem(r.error);
    save.mutate({ props: r.props });
  }

  const setRow = (i: number, patch: Partial<PropRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-6">
      <PageHeader title="Analytics events" subtitle="The events the storefront and app may send, and the properties each may carry. Anything else is rejected. Every change is recorded in the audit log." />
      {problem && <Alert>{problem}</Alert>}

      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={keyOf}
        empty="No events"
        columns={[
          { header: "Event", cell: (e) => <span className="font-mono text-xs">{e.name}</span> },
          { header: "Version", cell: (e) => e.version },
          { header: "Properties", cell: (e) => <span className="text-xs text-muted">{Object.keys(e.props).join(", ") || "-"}</span> },
          { header: "Source", cell: (e) => <Badge tone={e.builtIn ? "neutral" : "info"}>{e.builtIn ? "Built in" : "Custom"}</Badge> },
          { header: "State", cell: (e) => <Badge tone={e.enabled ? "success" : "neutral"}>{e.enabled ? "On" : "Off"}</Badge> },
          {
            header: "",
            cell: (e) => (
              <span className="flex gap-1">
                {!e.builtIn && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditing(e);
                      setName(e.name);
                      setVersion(String(e.version));
                      setRows(rowsFromProps(e.props));
                      setProblem(undefined);
                    }}
                  >
                    Edit
                  </Button>
                )}
                <Button variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(e)}>
                  {e.enabled ? "Turn off" : "Turn on"}
                </Button>
              </span>
            ),
          },
        ]}
      />

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{editing ? `Edit ${editing.name} (version ${editing.version})` : "New event"}</h2>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <Field label="Event name" hint="Lower-case, e.g. quote_requested">
              <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!!editing} placeholder="quote_requested" />
            </Field>
            <Field label="Version">
              <Input type="number" min={1} value={version} onChange={(e) => setVersion(e.target.value)} disabled={!!editing} />
            </Field>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-[13px] font-semibold">Properties</legend>
            {rows.map((r, i) => (
              <div key={i} className="grid items-center gap-2 sm:grid-cols-[1fr_9rem_7rem_7rem_auto]">
                <Input aria-label={`Property ${i + 1} name`} placeholder="property_name" value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} />
                <Select aria-label={`Property ${i + 1} type`} value={r.type} onChange={(e) => setRow(i, { type: e.target.value as PropType, maxLength: e.target.value === "string" ? r.maxLength : "" })}>
                  <option value="string">Text</option>
                  <option value="number">Number</option>
                  <option value="boolean">Yes / no</option>
                </Select>
                <Input aria-label={`Property ${i + 1} max length`} placeholder="Max length" inputMode="numeric" disabled={r.type !== "string"} value={r.maxLength} onChange={(e) => setRow(i, { maxLength: e.target.value.replace(/\D/g, "") })} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={r.required} onChange={(e) => setRow(i, { required: e.target.checked })} /> Required
                </label>
                <Button type="button" variant="ghost" aria-label={`Remove property ${i + 1}`} onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [emptyRow()]))}>
                  Remove
                </Button>
              </div>
            ))}
            <Button type="button" variant="secondary" onClick={() => setRows((rs) => [...rs, emptyRow()])}>
              Add property
            </Button>
          </fieldset>

          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending}>
              {editing ? "Save changes" : "Create event"}
            </Button>
            {editing && (
              <Button type="button" variant="secondary" onClick={reset}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}
