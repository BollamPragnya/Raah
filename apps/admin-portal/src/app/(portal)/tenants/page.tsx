"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { FormDialog } from "@/components/ui/form-dialog";
import { EditBusinessDialog } from "@/components/tenants/edit-business-dialog";
import { AddBusinessWizard } from "@/components/tenants/add-business-wizard";
import { toast } from "@/components/ui/toast";
import { Badge, Button, Input, Select, type Tone } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, statusLabel } from "@/lib/format";
import { TYPE_LABEL } from "@/lib/tenant";
import { confirmDialog } from "@/components/ui/confirm";

interface Tenant {
  id: string;
  slug: string;
  name: string;
  type: "PLATFORM" | "FRANCHISE" | "WHITE_LABEL" | "LEAD_BASED";
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "TERMINATED";
  agreementAcceptedAt: string | null;
  suspendReason: string | null;
  createdAt: string;
  _count: { members: number };
  /** Only for a pending business: what is still missing. Empty = ready to activate. */
  blockers?: string[];
}

const TONE: Record<Tenant["status"], Tone> = { PENDING: "warning", ACTIVE: "success", SUSPENDED: "danger", TERMINATED: "neutral" };

export default function TenantsPage() {
  const qc = useQueryClient();
  const [type, setType] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [q, setQ] = useState("");
  const [dialog, setDialog] = useState<{ kind: "owner" | "suspend" | "edit" | "delete"; tenant: Tenant }>();
  const [adding, setAdding] = useState(false);
  const [confirmError, setConfirmError] = useState<string>();
  const list = useQuery({ queryKey: ["tenants", type, statusFilter], queryFn: () => api<{ items: Tenant[] }>("admin/tenants", { query: { type, status: statusFilter } }) });
  const needle = q.trim().toLowerCase();
  const rows = needle ? list.data?.items.filter((t) => `${t.name} ${t.slug}`.toLowerCase().includes(needle)) : list.data?.items;
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenants"] });
  const setStatus = useMutation({
    mutationFn: (v: { id: string; name: string; status: "ACTIVE" | "SUSPENDED"; reason?: string }) => api(`admin/tenants/${v.id}/status`, { method: "POST", body: { status: v.status, reason: v.reason } }),
    onSuccess: (_r, v) => { setDialog(undefined); void refresh(); toast.success(v.status === "ACTIVE" ? `${v.name} was activated successfully.` : `${v.name} was suspended.`); },
    // Suspending asks for a reason in a dialog that shows its own error; activating has no dialog, so say what went wrong here.
    onError: (e, v) => { if (v.status === "ACTIVE") toast.error(errorText(e)); },
  });
  const addOwner = useMutation({
    mutationFn: (v: { id: string; name: string; email: string }) => api<{ inviteToken: string }>(`admin/tenants/${v.id}/owner`, { method: "POST", body: { name: v.name, email: v.email } }),
    onSuccess: (_r, v) => { setDialog(undefined); void refresh(); toast.success(`An invitation was sent to ${v.email}.`); },
  });
  const remove = useMutation({
    mutationFn: (v: { id: string; name: string }) => api(`admin/tenants/${v.id}`, { method: "DELETE" }),
    onSuccess: (_r, v) => { setDialog(undefined); void refresh(); toast.success(`${v.name} was deleted.`); },
  });
  const reinvite = useMutation({
    mutationFn: (id: string) => api<{ inviteToken: string }>(`admin/tenants/${id}/owner-invite`, { method: "POST" }),
    onSuccess: () => toast.success("A new invitation was sent."),
    onError: (e) => toast.error(errorText(e)),
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Businesses" subtitle="Franchise, white-label and lead-based businesses. A pending business goes live when you click Activate, once it shows Ready to activate." actions={<Button onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> Add business</Button>}>
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by business name" aria-label="Search businesses" className="w-64" />
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter by type">
          <option value="">All types</option>
          <option value="FRANCHISE">Franchise</option>
          <option value="WHITE_LABEL">White-label</option>
          <option value="LEAD_BASED">Lead-based agent</option>
          <option value="PLATFORM">Raah Direct</option>
        </Select>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="TERMINATED">Terminated</option>
        </Select>
      </PageHeader>
      {adding && <AddBusinessWizard onClose={() => setAdding(false)} onCreated={(name, email) => { setAdding(false); void refresh(); toast.success(`${name} was added. An invitation was sent to ${email}.`); }} />}
      <FormDialog
        open={dialog?.kind === "owner"}
        title={`Add owner for ${dialog?.tenant.name ?? ""}`}
        description="We create the owner's login and email an invitation. They set their own password and accept the partner agreement."
        fields={[{ name: "name", label: "Owner's full name", minLength: 2, maxLength: 120, autoComplete: "off" }, { name: "email", label: "Owner's email", type: "email", hint: "The invitation is sent here.", maxLength: 200, autoComplete: "off" }]}
        submitLabel="Send invitation"
        loading={addOwner.isPending}
        error={addOwner.isError ? errorText(addOwner.error) : undefined}
        onSubmit={(v) => dialog && addOwner.mutate({ id: dialog.tenant.id, name: v.name!, email: v.email! })}
        onClose={() => setDialog(undefined)}
      />
      <FormDialog
        open={dialog?.kind === "suspend"}
        title={`Suspend ${dialog?.tenant.name ?? ""}?`}
        description="Everyone in this business loses access on their next request, and its website goes offline. You can reactivate it later."
        fields={[{ name: "reason", label: "Reason", type: "textarea", minLength: 3, maxLength: 300, hint: "Recorded in the audit log." }]}
        submitLabel="Suspend business"
        tone="danger"
        loading={setStatus.isPending}
        error={setStatus.isError ? errorText(setStatus.error) : undefined}
        onSubmit={(v) => dialog && setStatus.mutate({ id: dialog.tenant.id, name: dialog.tenant.name, status: "SUSPENDED", reason: v.reason })}
        onClose={() => setDialog(undefined)}
      />
      {dialog?.kind === "edit" && <EditBusinessDialog tenantId={dialog.tenant.id} onClose={() => setDialog(undefined)} onSaved={(name) => { setDialog(undefined); void refresh(); void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("tenant") }); toast.success(`${name} was updated.`); }} />}
      <FormDialog
        open={dialog?.kind === "delete"}
        title={`Delete ${dialog?.tenant.name ?? ""}?`}
        description="This permanently removes the business, its team accounts, branches, subscription and settings. It cannot be undone. A business that already has bookings, money or customers cannot be deleted - suspend it instead."
        fields={[{ name: "confirm", label: `Type "${dialog?.tenant.slug ?? ""}" to confirm`, autoComplete: "off" }]}
        submitLabel="Delete permanently"
        tone="danger"
        loading={remove.isPending}
        error={confirmError ?? (remove.isError ? errorText(remove.error) : undefined)}
        onSubmit={(v) => { if (!dialog) return; if (v.confirm !== dialog.tenant.slug) return setConfirmError("That does not match the handle."); setConfirmError(undefined); remove.mutate({ id: dialog.tenant.id, name: dialog.tenant.name }); }}
        onClose={() => { setConfirmError(undefined); setDialog(undefined); }}
      />
      <DataTable
        rows={rows}
        loading={list.isLoading}
        error={list.error}
        rowKey={(t) => t.id}
        empty="No businesses yet"
        columns={[
          { header: "Business", cell: (t) => <Link href={`/tenants/${t.id}`} className="hover:underline"><span className="font-medium">{t.name}</span><small className="block text-muted">{t.slug}</small></Link> },
          { header: "Type", cell: (t) => TYPE_LABEL[t.type] },
          { header: "Status", cell: (t) => {
            const ready = t.status === "PENDING" && t.blockers?.length === 0;
            const waiting = t.status === "PENDING" && !!t.blockers?.length;
            return (
              <span title={waiting ? t.blockers!.join("\n") : undefined}>
                <Badge tone={ready ? "info" : TONE[t.status]}>{ready ? "Ready to activate" : statusLabel(t.status)}</Badge>
                {ready && <small className="block text-muted">Click Activate</small>}
                {waiting && <small className="block text-muted">{t.blockers!.length} thing{t.blockers!.length > 1 ? "s" : ""} to finish</small>}
                {t.suspendReason && <small className="block text-muted">{t.suspendReason}</small>}
              </span>
            );
          } },
          { header: "Agreement", cell: (t) => (t.agreementAcceptedAt ? date(t.agreementAcceptedAt) : <Badge tone="warning">Not accepted</Badge>) },
          { header: "Users", cell: (t) => t._count.members },
          {
            header: "Actions",
            cell: (t) =>
              t.type === "PLATFORM" ? null : (
                <span className="flex flex-wrap justify-start gap-1.5">
                  <Button variant="secondary" onClick={() => setDialog({ kind: "edit", tenant: t })}>Edit</Button>
                  {t._count.members === 0 && <Button variant="secondary" onClick={() => { addOwner.reset(); setDialog({ kind: "owner", tenant: t }); }}>Add owner</Button>}
                  {t._count.members > 0 && !t.agreementAcceptedAt && <Button variant="secondary" onClick={() => reinvite.mutate(t.id)}>Resend invite</Button>}
                  {t.status !== "ACTIVE" && t.status !== "TERMINATED" && <Button disabled={!t.agreementAcceptedAt} onClick={async () => (await confirmDialog(`Activate ${t.name}?`)) && setStatus.mutate({ id: t.id, name: t.name, status: "ACTIVE" })}>Activate</Button>}
                  {t.status === "ACTIVE" && <Button variant="danger" onClick={() => { setStatus.reset(); setDialog({ kind: "suspend", tenant: t }); }}>Suspend</Button>}
                  <Button variant="secondary" disabled={t.status === "ACTIVE"} title={t.status === "ACTIVE" ? "Suspend the business before deleting it" : undefined} className="text-danger" onClick={() => { remove.reset(); setConfirmError(undefined); setDialog({ kind: "delete", tenant: t }); }}>Delete</Button>
                </span>
              ),
          },
        ]}
      />
    </div>
  );
}
