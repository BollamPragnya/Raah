"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { promptDialog } from "@/components/ui/confirm";
import { DataTable } from "@/components/ui/data";
import { FormDialog, splitFile } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Badge, Button, Card } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, downloadFile, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";

interface Agreement { id: string; kind: string; title: string; version: string; status: string; fileName: string; attachedAt: string; acceptedAt: string | null; acceptedByName: string | null; voidReason: string | null }
interface HistoryRow { id: string; kind: string; actorType: string; createdAt: string }
interface Template { id: string; kind: string; name: string; version: number; status: string }
const TONE: Record<string, "success" | "warning" | "neutral" | "danger"> = { ACCEPTED: "success", PENDING: "warning", SUPERSEDED: "neutral", VOID: "danger" };

/** The agreements attached to one business: status, acceptance, history, and the way to attach or withdraw one. */
export function AgreementsPanel({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient();
  const { can } = useSession();
  const [dlg, setDlg] = useState<"template" | "upload" | null>(null);
  const q = useQuery({ queryKey: ["tenant-agreements-admin", tenantId], queryFn: () => api<{ items: Agreement[]; history: HistoryRow[] }>(`admin/tenants/${tenantId}/agreements`) });
  const templates = useQuery({ queryKey: ["agreement-templates"], enabled: can("ADMIN"), queryFn: () => api<{ items: Template[] }>("admin/agreement-templates") });
  const done = (m: string) => { setDlg(null); void qc.invalidateQueries({ queryKey: ["tenant-agreements-admin", tenantId] }); toast.success(m); };
  const attach = useMutation({
    mutationFn: (v: Record<string, string>) => {
      if (dlg === "template") return api(`admin/tenants/${tenantId}/agreements`, { method: "POST", body: { templateId: v.templateId } });
      const file = splitFile(v.file);
      if (!file) throw new Error("Choose the PDF file");
      return api(`admin/tenants/${tenantId}/agreements`, { method: "POST", body: { upload: { title: v.title, version: v.version, summary: v.summary || undefined, ...file } } });
    },
    onSuccess: () => done("Sent to the business. They accept it from their portal."),
  });
  const published = (templates.data?.items ?? []).filter((t) => t.status === "PUBLISHED");

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Agreement</h2>
        {can("ADMIN") && <span className="flex gap-2"><Button variant="secondary" onClick={() => { attach.reset(); setDlg("template"); }}>Attach a template</Button><Button variant="secondary" onClick={() => { attach.reset(); setDlg("upload"); }}>Upload for this business</Button></span>}
      </div>
      <DataTable rows={q.data?.items} loading={q.isLoading} error={q.error} rowKey={(a) => a.id} empty="No agreement has been sent to this business yet" columns={[
        { header: "Agreement", cell: (a) => <span className="font-medium">{a.title}<small className="block text-muted">{a.version}</small></span> },
        { header: "Status", cell: (a) => <Badge tone={TONE[a.status] ?? "neutral"}>{a.status === "PENDING" ? "Waiting for acceptance" : statusLabel(a.status)}</Badge> },
        { header: "Sent", cell: (a) => dateTime(a.attachedAt) },
        { header: "Accepted", cell: (a) => (a.acceptedAt ? `${dateTime(a.acceptedAt)} by ${a.acceptedByName}` : a.voidReason ?? "-") },
        { header: "", cell: (a) => (
          <span className="flex justify-end gap-1.5">
            <Button variant="secondary" onClick={() => downloadFile(`admin/agreements/${a.id}/download`, a.fileName).catch((e) => toast.error(errorText(e)))}>Download</Button>
            {can("ADMIN") && a.status === "PENDING" && <Button variant="danger" onClick={async () => { const reason = await promptDialog({ title: "Withdraw this agreement?", label: "Reason", confirmLabel: "Withdraw", tone: "danger" }); if (!reason) return; try { await api(`admin/agreements/${a.id}/void`, { method: "POST", body: { reason } }); done("Withdrawn."); } catch (e) { toast.error(errorText(e)); } }}>Withdraw</Button>}
          </span>
        ) },
      ]} />
      {q.data && q.data.history.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">History ({q.data.history.length})</summary>
          <ul className="mt-2 space-y-1 text-muted">{q.data.history.slice(0, 30).map((h) => <li key={h.id}>{dateTime(h.createdAt)} · {statusLabel(h.kind)} · {statusLabel(h.actorType)}</li>)}</ul>
        </details>
      )}
      {dlg === "template" && (
        <FormDialog open title="Attach an agreement template" description="The business is asked to accept it. It cannot be activated until it does." submitLabel="Send" loading={attach.isPending} error={attach.isError ? errorText(attach.error) : undefined} onClose={() => setDlg(null)} onSubmit={(v) => attach.mutate(v)}
          fields={[{ name: "templateId", label: "Template", type: "select", options: published.map((t) => ({ value: t.id, label: `${t.name} (v${t.version}, ${statusLabel(t.kind)})` })) }]} />
      )}
      {dlg === "upload" && (
        <FormDialog open title="Upload an agreement for this business" description="Use this for terms written for this business alone." submitLabel="Send" loading={attach.isPending} error={attach.isError ? errorText(attach.error) : undefined} onClose={() => setDlg(null)} onSubmit={(v) => attach.mutate(v)}
          fields={[{ name: "title", label: "Title", maxLength: 120 }, { name: "version", label: "Version", maxLength: 30, placeholder: "2026-A" }, { name: "summary", label: "Summary of the key terms", type: "textarea", required: false, maxLength: 1000 }, { name: "file", label: "Agreement (PDF)", type: "file", accept: "application/pdf" }]} />
      )}
    </Card>
  );
}
