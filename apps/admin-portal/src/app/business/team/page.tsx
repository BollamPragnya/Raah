"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/tenant";
import { confirmDialog } from "@/components/ui/confirm";

import { toast } from "@/components/ui/toast";
interface Member { userId: string; name: string | null; email: string | null; role: string; branchId: string | null; status: string; totpEnabled: boolean }
interface Branch { id: string; name: string; code: string; city: string | null; status: string }

const GRANTABLE: Record<string, string[]> = { OWNER: ["ADMIN", "BRANCH_MANAGER", "AGENT", "FINANCE_MANAGER", "CRM_MANAGER"], ADMIN: ["BRANCH_MANAGER", "AGENT", "FINANCE_MANAGER", "CRM_MANAGER"], BRANCH_MANAGER: ["AGENT"] };

export default function TeamPage() {
  const qc = useQueryClient();
  const { active, me, can } = useTenantSession();
  const members = useQuery({ queryKey: ["tenant-members", active?.id], enabled: Boolean(active), queryFn: () => api<{ items: Member[] }>("tenant/employees") });
  const branches = useQuery({ queryKey: ["tenant-branches", active?.id], enabled: Boolean(active), queryFn: () => api<{ items: Branch[] }>("tenant/branches") });
  const [inv, setInv] = useState({ name: "", email: "", role: "AGENT", branchId: "" });
  const [br, setBr] = useState({ name: "", code: "", city: "" });
  const [link, setLink] = useState<string>();
  const roles = GRANTABLE[me?.role ?? ""] ?? [];
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["tenant-members"] }); void qc.invalidateQueries({ queryKey: ["tenant-branches"] }); };
  const invite = useMutation({ mutationFn: () => api<{ inviteToken: string }>("tenant/employees/invite", { method: "POST", body: { name: inv.name.trim(), email: inv.email.trim(), role: inv.role, branchId: inv.branchId || undefined } }), onSuccess: (r) => { setLink(`${window.location.origin}/accept-invite?token=${r.inviteToken}`); setInv({ name: "", email: "", role: "AGENT", branchId: "" }); refresh(); toast.success(`An invitation was sent to ${inv.email.trim()}.`); } });
  const addBranch = useMutation({ mutationFn: () => api("tenant/branches", { method: "POST", body: { name: br.name.trim(), code: br.code.trim(), city: br.city.trim() || undefined } }), onSuccess: () => { setBr({ name: "", code: "", city: "" }); refresh(); toast.success("Branch added."); } });
  const setStatus = useMutation({ mutationFn: (v: { userId: string; status: "ACTIVE" | "SUSPENDED" }) => api(`tenant/employees/${v.userId}`, { method: "PUT", body: { status: v.status } }), onSuccess: (_r, v) => { refresh(); toast.success(v.status === "ACTIVE" ? "The team member was reactivated." : "The team member was suspended and has lost access."); } });
  const branchName = (id: string | null) => branches.data?.items.find((b) => b.id === id)?.name ?? (id ? "Branch" : "All branches");
  const err = invite.error ?? addBranch.error ?? setStatus.error;

  return (
    <div className="space-y-6">
      <PageHeader title="Team & branches" subtitle="Who works in your business, and where." />
      {err && <Alert>{errorText(err)}</Alert>}
      {link && <Alert tone="success">Invitation emailed. If it does not arrive, share this link (shown once): <code className="break-all">{link}</code></Alert>}

      <DataTable rows={members.data?.items} loading={members.isLoading} error={members.error} rowKey={(m) => m.userId} empty="No team members" columns={[
        { header: "Name", cell: (m) => <span><span className="font-medium">{m.name ?? "-"}</span><small className="block text-muted">{m.email}</small></span> },
        { header: "Role", cell: (m) => ROLE_LABEL[m.role] ?? m.role },
        { header: "Branch", cell: (m) => branchName(m.branchId) },
        { header: "2FA", cell: (m) => <Badge tone={m.totpEnabled ? "success" : "warning"}>{m.totpEnabled ? "On" : "Off"}</Badge> },
        { header: "Status", cell: (m) => <Badge tone={m.status === "ACTIVE" ? "success" : m.status === "INVITED" ? "info" : "danger"}>{statusLabel(m.status)}</Badge> },
        { header: "", cell: (m) => m.status === "INVITED" ? null : m.status === "ACTIVE" ? <Button variant="secondary" onClick={async () => (await confirmDialog(`Suspend ${m.name ?? m.email}? They lose access immediately.`)) && setStatus.mutate({ userId: m.userId, status: "SUSPENDED" })}>Suspend</Button> : <Button variant="secondary" onClick={() => setStatus.mutate({ userId: m.userId, status: "ACTIVE" })}>Reactivate</Button> },
      ]} />

      {roles.length > 0 && (
        <Card className="space-y-3 p-5">
          <h2 className="font-bold">Invite someone</h2>
          <form className="grid gap-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); invite.mutate(); }}>
            <Field label="Name"><Input required minLength={2} value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} /></Field>
            <Field label="Email"><Input required type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
            <Field label="Role"><Select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
            <Field label="Branch"><Select value={inv.branchId} onChange={(e) => setInv({ ...inv, branchId: e.target.value })}><option value="">{branches.data?.items.length === 1 && me?.role === "BRANCH_MANAGER" ? "My branch" : "All branches"}</option>{branches.data?.items.filter((b) => b.status === "ACTIVE").map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
            <div className="flex items-end"><Button type="submit" loading={invite.isPending}>Send invite</Button></div>
          </form>
        </Card>
      )}

      <div className="space-y-3">
        <h2 className="font-bold">Branches</h2>
        <DataTable rows={branches.data?.items} loading={branches.isLoading} error={branches.error} rowKey={(b) => b.id} empty="No branches yet" columns={[
          { header: "Branch", cell: (b) => <span className="font-medium">{b.name}</span> },
          { header: "Code", cell: (b) => b.code },
          { header: "City", cell: (b) => b.city ?? "-" },
          { header: "Status", cell: (b) => statusLabel(b.status) },
        ]} />
        {can("branch:manage") && (
          <Card className="p-5">
            <form className="grid gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); addBranch.mutate(); }}>
              <Field label="Branch name"><Input required minLength={2} value={br.name} onChange={(e) => setBr({ ...br, name: e.target.value })} /></Field>
              <Field label="Code" hint="e.g. HYD-01"><Input required minLength={2} maxLength={20} value={br.code} onChange={(e) => setBr({ ...br, code: e.target.value.toUpperCase() })} /></Field>
              <Field label="City"><Input value={br.city} onChange={(e) => setBr({ ...br, city: e.target.value })} /></Field>
              <div className="flex items-end"><Button type="submit" loading={addBranch.isPending}>Add branch</Button></div>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}
