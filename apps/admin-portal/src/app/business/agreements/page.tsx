"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { FormDialog } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Alert, Badge, Button, Card } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, downloadFile, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";

interface Agreement { id: string; title: string; version: string; status: string; summary: string | null; fileName: string; attachedAt: string; acceptedAt: string | null; acceptedByName: string | null; voidReason: string | null }
interface HistoryRow { id: string; kind: string; actorType: string; createdAt: string }
const TONE: Record<string, "success" | "warning" | "neutral" | "danger"> = { ACCEPTED: "success", PENDING: "warning", SUPERSEDED: "neutral", VOID: "danger" };

/** The business's agreement with Raah: read it, download it, accept it, and see who accepted what and when. */
export default function AgreementsPage() {
  const qc = useQueryClient();
  const { active } = useTenantSession();
  const [accepting, setAccepting] = useState<Agreement | null>(null);
  const q = useQuery({ queryKey: ["tenant-agreements", active?.id], enabled: Boolean(active), queryFn: () => api<{ items: Agreement[]; history: HistoryRow[] }>("tenant/agreements") });
  const accept = useMutation({
    mutationFn: (v: Record<string, string>) => api(`tenant/agreements/${accepting!.id}/accept`, { method: "POST", body: { typedName: v.name } }),
    onSuccess: () => { setAccepting(null); void qc.invalidateQueries({ queryKey: ["tenant-agreements"] }); toast.success("Agreement accepted. A copy of the record is kept for both of us."); },
  });
  const waiting = q.data?.items.filter((a) => a.status === "PENDING") ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title="Agreement" subtitle="Your agreement with Raah. Download it, read it, and accept it here." />
      {waiting.length > 0 && <Alert tone="warning">{waiting.length === 1 ? `"${waiting[0]!.title}" is waiting for you to accept it.` : `${waiting.length} agreements are waiting for you to accept them.`} Your business cannot be switched on until you do.</Alert>}
      <Card className="p-5">
        <DataTable rows={q.data?.items} loading={q.isLoading} error={q.error} rowKey={(a) => a.id} empty="Raah has not sent you an agreement yet" columns={[
          { header: "Agreement", cell: (a) => <span className="font-medium">{a.title}<small className="block text-muted">{a.version}{a.summary ? ` · ${a.summary}` : ""}</small></span> },
          { header: "Status", cell: (a) => <Badge tone={TONE[a.status] ?? "neutral"}>{a.status === "PENDING" ? "Waiting for you" : a.status === "VOID" ? "Withdrawn" : statusLabel(a.status)}</Badge> },
          { header: "Received", cell: (a) => dateTime(a.attachedAt) },
          { header: "Accepted", cell: (a) => (a.acceptedAt ? `${dateTime(a.acceptedAt)} by ${a.acceptedByName}` : a.voidReason ?? "-") },
          { header: "", cell: (a) => (
            <span className="flex justify-end gap-1.5">
              <Button variant="secondary" onClick={() => downloadFile(`tenant/agreements/${a.id}/download`, a.fileName).catch((e) => toast.error(errorText(e)))}>Download</Button>
              {a.status === "PENDING" && <Button onClick={() => { accept.reset(); setAccepting(a); }}>Accept</Button>}
            </span>
          ) },
        ]} />
      </Card>
      {q.data && q.data.history.length > 0 && (
        <Card className="space-y-2 p-5">
          <h2 className="font-bold">History</h2>
          <ul className="space-y-1 text-sm text-muted">{q.data.history.slice(0, 50).map((h) => <li key={h.id}>{dateTime(h.createdAt)} · {statusLabel(h.kind)} · {h.actorType === "TENANT" ? "you" : "Raah"}</li>)}</ul>
        </Card>
      )}
      {accepting && (
        <FormDialog open title={`Accept "${accepting.title}"`} description={`By typing your full name you accept ${accepting.title} (${accepting.version}) on behalf of your business. We record your name, the time, your network address and the exact document.`} submitLabel="I accept" loading={accept.isPending} error={accept.isError ? errorText(accept.error) : undefined} onClose={() => setAccepting(null)} onSubmit={(v) => accept.mutate(v)}
          fields={[{ name: "name", label: "Your full name", maxLength: 120, autoComplete: "name" }]} />
      )}
    </div>
  );
}
