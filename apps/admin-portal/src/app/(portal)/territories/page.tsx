"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { promptDialog } from "@/components/ui/confirm";
import { DataTable, PageHeader } from "@/components/ui/data";
import { FormDialog } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Badge, Button } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { statusLabel } from "@/lib/format";

interface Territory { id: string; name: string; level: string; state: string | null; city: string | null; parentId: string | null; active: boolean; assignments: Array<{ id: string; tenantId: string; tenantName: string | null; exclusive: boolean }> }
type Dlg = { kind: "new" } | { kind: "assign"; territory: Territory } | { kind: "transfer"; territory: Territory; assignmentId: string } | null;

/** Where each franchise may operate. Configured here, never hardcoded; exclusive territories cannot overlap. */
export default function TerritoriesPage() {
  const qc = useQueryClient();
  const { can } = useSession();
  const [dlg, setDlg] = useState<Dlg>(null);
  const list = useQuery({ queryKey: ["territories"], queryFn: () => api<{ items: Territory[] }>("admin/territories") });
  const franchises = useQuery({ queryKey: ["tenants", "FRANCHISE"], queryFn: () => api<{ items: Array<{ id: string; name: string; status: string }> }>("admin/tenants", { query: { type: "FRANCHISE" } }) });
  const done = (m: string) => { setDlg(null); void qc.invalidateQueries({ queryKey: ["territories"] }); toast.success(m); };
  const fr = (franchises.data?.items ?? []).filter((f) => f.status !== "TERMINATED").map((f) => ({ value: f.id, label: f.name }));

  const save = useMutation({
    mutationFn: (v: Record<string, string>) => {
      if (dlg?.kind === "new") return api("admin/territories", { method: "POST", body: { name: v.name, level: v.level, state: v.state || undefined, city: v.city || undefined, parentId: v.parentId || undefined, notes: v.notes || undefined } });
      if (dlg?.kind === "assign") return api(`admin/territories/${dlg.territory.id}/assign`, { method: "POST", body: { tenantId: v.tenantId, exclusive: v.mode === "exclusive" } });
      return api(`admin/territory-assignments/${(dlg as { assignmentId: string }).assignmentId}/transfer`, { method: "POST", body: { tenantId: v.tenantId, reason: v.reason, exclusive: v.mode === "exclusive" } });
    },
    onSuccess: () => done("Saved."),
  });
  async function end(assignmentId: string) {
    const reason = await promptDialog({ title: "End this assignment?", description: "The franchise stops holding this territory. The history is kept.", label: "Reason", confirmLabel: "End assignment", tone: "danger" });
    if (!reason) return;
    try { await api(`admin/territory-assignments/${assignmentId}/end`, { method: "POST", body: { reason } }); done("Assignment ended."); } catch (e) { toast.error(errorText(e)); }
  }
  const mode = { name: "mode", label: "Type", type: "select" as const, options: [{ value: "exclusive", label: "Exclusive (no other franchise)" }, { value: "shared", label: "Non-exclusive (shared)" }] };

  return (
    <div className="space-y-6">
      <PageHeader title="Territories" subtitle="Create territories and assign them to franchises. An exclusive territory cannot be held by another franchise, including through a larger or smaller territory that overlaps it." actions={<>{can("ADMIN") && <Button onClick={() => setDlg({ kind: "new" })}>New territory</Button>}</>} />
      <DataTable rows={list.data?.items} loading={list.isLoading} error={list.error} rowKey={(t) => t.id} empty="No territories yet" columns={[
        { header: "Territory", cell: (t) => <span className="font-medium">{t.name}<small className="block text-muted">{[t.city, t.state].filter(Boolean).join(", ")}</small></span> },
        { header: "Level", cell: (t) => statusLabel(t.level) },
        { header: "Held by", cell: (t) => t.assignments.length ? <span className="flex flex-col gap-1">{t.assignments.map((a) => <span key={a.id} className="flex items-center gap-2">{a.tenantName ?? "Franchise"} <Badge tone={a.exclusive ? "info" : "neutral"}>{a.exclusive ? "Exclusive" : "Shared"}</Badge>{can("ADMIN") && <><button className="text-xs text-primary hover:underline" onClick={() => setDlg({ kind: "transfer", territory: t, assignmentId: a.id })}>Change</button><button className="text-xs text-danger hover:underline" onClick={() => end(a.id)}>End</button></>}</span>)}</span> : <span className="text-muted">Unassigned</span> },
        { header: "", cell: (t) => can("ADMIN") && t.active && <Button variant="secondary" onClick={() => setDlg({ kind: "assign", territory: t })}>Assign</Button> },
      ]} />
      {dlg && (
        <FormDialog
          open submitLabel="Save" loading={save.isPending} error={save.error ? errorText(save.error) : undefined} onClose={() => setDlg(null)} onSubmit={(v) => save.mutate(v)}
          title={dlg.kind === "new" ? "New territory" : dlg.kind === "assign" ? `Assign ${dlg.territory.name}` : `Change holder of ${dlg.territory.name}`}
          fields={dlg.kind === "new"
            ? [{ name: "name", label: "Name" }, { name: "level", label: "Level", type: "select", options: ["STATE", "CITY", "REGION", "COUNTRY"].map((l) => ({ value: l, label: statusLabel(l) })) }, { name: "state", label: "State", required: false, hint: "Required for a city" }, { name: "city", label: "City", required: false }, { name: "parentId", label: "Inside territory", type: "select", required: false, options: [{ value: "", label: "None" }, ...(list.data?.items ?? []).map((t) => ({ value: t.id, label: t.name }))] }, { name: "notes", label: "Notes", required: false }]
            : dlg.kind === "assign" ? [{ name: "tenantId", label: "Franchise", type: "select", options: fr }, mode]
            : [{ name: "tenantId", label: "New franchise", type: "select", options: fr }, mode, { name: "reason", label: "Reason" }]}
        />
      )}
    </div>
  );
}
