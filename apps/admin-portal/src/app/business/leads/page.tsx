"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DataTable, PageHeader, Pager } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import { tabFetch } from "@/lib/tab-fetch";
import { activeTenantId } from "@/lib/tenant";
import { LEAD_SERVICES, LEAD_SOURCES, LEAD_TONE } from "@/lib/tenant-ui";


import { toast } from "@/components/ui/toast";
interface Lead { id: string; name: string; phone: string; source: string; serviceInterest: string | null; destination: string | null; expectedValuePaise: number | null; status: string; assigneeId: string | null; followUpAt: string | null; createdAt: string }
interface Assignee { userId: string; name: string; role: string }

const EMPTY = { name: "", phone: "", email: "", source: "PHONE", serviceInterest: "HOLIDAY", destination: "", expectedValue: "", assigneeId: "" };

export default function LeadsPage() {
  const qc = useQueryClient();
  const { active, can } = useTenantSession();
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [due, setDue] = useState(false);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState(EMPTY);

  const leads = useQuery({ queryKey: ["tenant-leads", active?.id, status, search, due, page], enabled: Boolean(active), queryFn: () => api<{ items: Lead[]; total: number; pageSize: number }>("tenant/leads", { query: { status, search, followUpDue: due || undefined, page } }) });
  const assignees = useQuery({ queryKey: ["tenant-assignees", active?.id], enabled: Boolean(active) && can("lead:assign"), queryFn: () => api<{ items: Assignee[] }>("tenant/assignees") });
  const create = useMutation({
    mutationFn: () => api("tenant/leads", { method: "POST", body: { name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim() || undefined, source: f.source, serviceInterest: f.serviceInterest || undefined, destination: f.destination.trim() || undefined, expectedValuePaise: f.expectedValue ? Math.round(Number(f.expectedValue) * 100) : undefined, assigneeId: f.assigneeId || undefined } }),
    onSuccess: () => { setF(EMPTY); setAdding(false); void qc.invalidateQueries({ queryKey: ["tenant-leads"] }); void qc.invalidateQueries({ queryKey: ["tenant-crm-summary"] }); toast.success("Lead added."); },
  });
  const nameOf = (id: string | null) => assignees.data?.items.find((a) => a.userId === id)?.name;

  async function exportCsv() {
    const res = await tabFetch("/api/bff/tenant/leads/export", { headers: { "x-tenant-id": activeTenantId() ?? "" } });
    if (!res.ok) return;
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: "leads.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Leads" subtitle="Enquiries from first contact to booking." actions={can("lead:write") && <Button onClick={() => setAdding((a) => !a)}><Plus className="size-4" aria-hidden /> New lead</Button>}>
        <Input placeholder="Search name, phone or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search leads" />
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status">
          <option value="">All statuses</option>
          {Object.keys(LEAD_TONE).map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={due} onChange={(e) => { setDue(e.target.checked); setPage(1); }} /> Follow-up due</label>
        {can("report:read") && <Button variant="secondary" onClick={exportCsv}><Download className="size-4" aria-hidden /> Export</Button>}
      </PageHeader>

      {adding && (
        <Card className="p-5">
          <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Name" required><Input required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Phone" required><Input required type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Source"><Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{LEAD_SOURCES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select></Field>
            <Field label="Interested in"><Select value={f.serviceInterest} onChange={(e) => setF({ ...f, serviceInterest: e.target.value })}>{LEAD_SERVICES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select></Field>
            <Field label="Destination"><Input value={f.destination} onChange={(e) => setF({ ...f, destination: e.target.value })} /></Field>
            <Field label="Expected value (₹)"><Input type="number" min={0} value={f.expectedValue} onChange={(e) => setF({ ...f, expectedValue: e.target.value })} /></Field>
            {can("lead:assign") && (
              <Field label="Assign to"><Select value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}><option value="">Unassigned</option>{assignees.data?.items.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}</Select></Field>
            )}
            <div className="flex items-end gap-2 sm:col-span-3">
              <Button type="submit" loading={create.isPending}>Save lead</Button>
              <Button type="button" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            </div>
          </form>
          {create.isError && <div className="mt-3"><Alert>{errorText(create.error)}</Alert></div>}
        </Card>
      )}

      <DataTable
        rows={leads.data?.items}
        loading={leads.isLoading}
        error={leads.error}
        rowKey={(l) => l.id}
        empty="No leads match"
        columns={[
          { header: "Lead", cell: (l) => <Link className="font-medium hover:underline" href={`/business/leads/${l.id}`}>{l.name}<small className="block font-normal text-muted">{l.phone}</small></Link> },
          { header: "Interest", cell: (l) => <span>{l.serviceInterest ? statusLabel(l.serviceInterest) : "-"}<small className="block text-muted">{l.destination}</small></span> },
          { header: "Source", cell: (l) => statusLabel(l.source) },
          { header: "Value", cell: (l) => (l.expectedValuePaise ? rupees(l.expectedValuePaise) : "-") },
          { header: "Owner", cell: (l) => nameOf(l.assigneeId) ?? (l.assigneeId ? "Assigned" : "Unassigned") },
          { header: "Follow-up", cell: (l) => (l.followUpAt ? date(l.followUpAt) : "-") },
          { header: "Status", cell: (l) => <Badge tone={LEAD_TONE[l.status] ?? "neutral"}>{statusLabel(l.status)}</Badge> },
        ]}
      />
      {leads.data && <Pager page={page} pageSize={leads.data.pageSize} total={leads.data.total} onPage={setPage} />}
    </div>
  );
}
