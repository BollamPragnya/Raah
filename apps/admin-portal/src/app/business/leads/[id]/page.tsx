"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useState } from "react";
import { KeyValue, PageHeader } from "@/components/ui/data";
import { Alert, Badge, BackLink, Button, Card, Field, Input, LinkButton, Select, Skeleton, Textarea } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { dateTime, rupees, statusLabel } from "@/lib/format";
import { LEAD_TONE } from "@/lib/tenant-ui";
import { confirmDialog } from "@/components/ui/confirm";

import { toast } from "@/components/ui/toast";
interface Detail { id: string; name: string; phone: string; email: string | null; source: string; serviceInterest: string | null; destination: string | null; expectedValuePaise: number | null; status: string; assigneeId: string | null; followUpAt: string | null; lostReason: string | null; customer: { id: string; name: string } | null; activities: Array<{ id: string; kind: string; body: string | null; createdAt: string }> }

const OPEN = ["NEW", "ASSIGNED", "CONTACTED", "FOLLOW_UP", "INTERESTED", "QUOTATION_SENT"];
const SET_BY_HAND = ["CONTACTED", "INTERESTED", "QUOTATION_SENT", "CLOSED"];

export default function LeadPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { active, can, me } = useTenantSession();
  const key = ["tenant-lead", active?.id, id];
  const q = useQuery({ queryKey: key, enabled: Boolean(active), queryFn: () => api<Detail>(`tenant/leads/${id}`) });
  const assignees = useQuery({ queryKey: ["tenant-assignees", active?.id], enabled: Boolean(active) && can("lead:assign"), queryFn: () => api<{ items: Array<{ userId: string; name: string }> }>("tenant/assignees") });
  const [note, setNote] = useState("");
  const [follow, setFollow] = useState("");
  const [lost, setLost] = useState("");
  const done = (d: Detail) => { qc.setQueryData(key, d); void qc.invalidateQueries({ queryKey: ["tenant-leads"] }); void qc.invalidateQueries({ queryKey: ["tenant-crm-summary"] }); };
  const act = useMutation({ mutationFn: (v: { path: string; body?: unknown }) => api<Detail>(`tenant/leads/${id}/${v.path}`, { method: "POST", body: v.body }), onSuccess: (d, v) => { done(d); setNote(""); setFollow(""); setLost(""); toast.success({ status: "Status updated.", assign: "Lead assigned.", "follow-up": "Follow-up scheduled.", notes: "Note added.", convert: "Lead converted. A customer record was created." }[v.path] ?? "Saved."); } });

  const l = q.data;
  if (!l) return <Skeleton className="h-64" />;
  const open = OPEN.includes(l.status);
  const w = can("lead:write");

  return (
    <div className="space-y-6">
      <BackLink href="/business/leads">Leads</BackLink>
      <PageHeader title={l.name} subtitle={l.phone}>
        <Badge tone={LEAD_TONE[l.status] ?? "neutral"}>{statusLabel(l.status)}</Badge>
      </PageHeader>
      {act.isError && <Alert>{errorText(act.error)}</Alert>}
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-4">
          <Card className="p-5">
            <KeyValue rows={[["Email", l.email], ["Source", statusLabel(l.source)], ["Interested in", l.serviceInterest ? statusLabel(l.serviceInterest) : "-"], ["Destination", l.destination], ["Expected value", l.expectedValuePaise ? rupees(l.expectedValuePaise) : "-"], ["Follow-up", l.followUpAt ? dateTime(l.followUpAt) : "-"], ["Customer", l.customer?.name ?? "-"], ...(l.lostReason ? [["Lost because", l.lostReason] as [string, string]] : [])]} />
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="font-bold">History</h2>
            <ul className="space-y-2 text-sm">
              {l.activities.map((a) => (
                <li key={a.id} className="border-b border-border/70 pb-2"><span className="font-medium">{statusLabel(a.kind)}</span> <span className="text-muted">{dateTime(a.createdAt)}</span>{a.body && <p className="mt-0.5">{a.body}</p>}</li>
              ))}
            </ul>
          </Card>
        </div>

        {w && open && (
          <div className="space-y-4">
            <Card className="space-y-3 p-5">
              <h2 className="font-bold">Update</h2>
              <div className="flex flex-wrap gap-2">
                {SET_BY_HAND.filter((s) => s !== l.status).map((s) => <Button key={s} variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ path: "status", body: { status: s } })}>{statusLabel(s)}</Button>)}
                {can("quotation:write") && me?.features.includes("quotations") && <LinkButton href={`/business/quotations/new?leadId=${l.id}`} variant="secondary">Create quotation</LinkButton>}
                {can("customer:write") && <Button disabled={act.isPending} onClick={async () => (await confirmDialog(`Mark ${l.name} as converted? A customer record is created.`)) && act.mutate({ path: "convert" })}>Convert</Button>}
              </div>
              {can("lead:assign") && (
                <Field label="Assign to"><Select value={l.assigneeId ?? ""} onChange={(e) => act.mutate({ path: "assign", body: { assigneeId: e.target.value || null } })}><option value="">Unassigned</option>{assignees.data?.items.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}</Select></Field>
              )}
              <Field label="Schedule follow-up"><span className="flex gap-2"><Input type="datetime-local" value={follow} onChange={(e) => setFollow(e.target.value)} /><Button variant="secondary" disabled={!follow || act.isPending} onClick={() => act.mutate({ path: "follow-up", body: { at: new Date(follow).toISOString() } })}>Set</Button></span></Field>
              <Field label="Mark as lost" hint="Say why, so reports show what is going wrong."><span className="flex gap-2"><Input value={lost} onChange={(e) => setLost(e.target.value)} /><Button variant="danger" disabled={lost.trim().length < 3 || act.isPending} onClick={() => act.mutate({ path: "status", body: { status: "LOST", lostReason: lost } })}>Lost</Button></span></Field>
            </Card>
            <Card className="space-y-3 p-5">
              <Field label="Add a note"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></Field>
              <Button disabled={!note.trim() || act.isPending} onClick={() => act.mutate({ path: "notes", body: { body: note } })}>Add note</Button>
            </Card>
          </div>
        )}
        {w && l.status === "LOST" && <Card className="space-y-3 p-5"><p className="text-sm text-muted">This lead was lost. Reopen it to work it again.</p><Button onClick={() => act.mutate({ path: "status", body: { status: "NEW" } })}>Reopen</Button></Card>}
      </div>
    </div>
  );
}
