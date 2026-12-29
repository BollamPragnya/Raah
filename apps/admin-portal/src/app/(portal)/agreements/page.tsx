"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { confirmDialog } from "@/components/ui/confirm";
import { DataTable, PageHeader } from "@/components/ui/data";
import { FormDialog, splitFile } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Badge, Button, Card } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, downloadFile, errorText } from "@/lib/api";
import { date, statusLabel } from "@/lib/format";

interface Template { id: string; kind: string; name: string; version: number; status: string; summary: string | null; fileName: string; sizeBytes: number; createdAt: string; publishedAt: string | null }
const TONE: Record<string, "success" | "warning" | "neutral"> = { PUBLISHED: "success", DRAFT: "warning", RETIRED: "neutral" };

/** Agreement templates: upload a PDF, publish it, then attach it to a business. Files are private and every download is logged. */
export default function AgreementsPage() {
  const qc = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  const list = useQuery({ queryKey: ["agreement-templates"], queryFn: () => api<{ items: Template[]; kinds: string[] }>("admin/agreement-templates") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["agreement-templates"] });
  const upload = useMutation({
    mutationFn: async (v: Record<string, string>) => {
      const file = splitFile(v.file);
      if (!file) throw new Error("Choose the PDF file");
      return api("admin/agreement-templates", { method: "POST", body: { kind: v.kind, name: v.name, summary: v.summary || undefined, ...file } });
    },
    onSuccess: () => { setOpen(false); void refresh(); toast.success("Uploaded as a draft. Publish it to make it available."); },
  });
  const act = async (path: string, ok: string, confirm?: { title: string; message: string }) => {
    if (confirm && !(await confirmDialog({ ...confirm, confirmLabel: "Continue" }))) return;
    try { await api(path, { method: "POST" }); void refresh(); toast.success(ok); } catch (e) { toast.error(errorText(e)); }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Agreement templates" subtitle="Upload an agreement as a PDF, publish it, then attach it to a business from that business's page. A template never changes once uploaded: a new file is a new version." actions={<>{can("ADMIN") && <Button onClick={() => { upload.reset(); setOpen(true); }}>Upload template</Button>}</>} />
      <Card className="space-y-4 p-5">
        <ol className="grid gap-3 text-sm sm:grid-cols-3">
          <li className="rounded-xl border border-border bg-surface-2/50 p-3"><b><Badge tone="warning">Draft</Badge> Uploaded</b><span className="mt-1 block text-muted">Saved but not usable yet. It cannot be attached to a business.</span></li>
          <li className="rounded-xl border border-border bg-surface-2/50 p-3"><b><Badge tone="success">Published</Badge> Click Publish</b><span className="mt-1 block text-muted">Ready to use. It now appears when you add a business or attach an agreement.</span></li>
          <li className="rounded-xl border border-border bg-surface-2/50 p-3"><b><Badge tone="neutral">Retired</Badge> Click Retire</b><span className="mt-1 block text-muted">No longer offered. Agreements already sent to businesses are not affected.</span></li>
        </ol>
        <DataTable rows={list.data?.items} loading={list.isLoading} error={list.error} rowKey={(t) => t.id} empty="No templates yet" columns={[
          { header: "Name", cell: (t) => <span className="font-medium">{t.name}<small className="block text-muted">{t.summary}</small></span> },
          { header: "For", cell: (t) => statusLabel(t.kind) },
          { header: "Version", cell: (t) => `v${t.version}` },
          { header: "Status", cell: (t) => <Badge tone={TONE[t.status] ?? "neutral"}>{statusLabel(t.status)}</Badge> },
          { header: "Uploaded", cell: (t) => date(t.createdAt) },
          { header: "Actions", keepLabels: true, cell: (t) => (
            <span className="flex flex-wrap justify-start gap-1.5">
              <Button variant="secondary" title="Download the PDF" onClick={() => downloadFile(`admin/agreement-templates/${t.id}/download`, t.fileName).catch((e) => toast.error(errorText(e)))}>Download</Button>
              {can("ADMIN") && t.status === "DRAFT" && <Button title="Make this template available to attach to businesses" onClick={() => act(`admin/agreement-templates/${t.id}/publish`, "Published.", { title: "Publish this template?", message: "It becomes available to attach. Any older published version of the same name is retired." })}>Publish</Button>}
              {can("ADMIN") && t.status !== "RETIRED" && <Button variant="danger" title="Stop offering this template" onClick={() => act(`admin/agreement-templates/${t.id}/retire`, "Retired.", { title: "Retire this template?", message: "It can no longer be attached. Agreements already attached are not affected." })}>Retire</Button>}
            </span>
          ) },
        ]} />
      </Card>
      {open && (
        <FormDialog open title="Upload agreement template" description="A PDF up to 5 MB. Uploading the same name again creates the next version." submitLabel="Upload" loading={upload.isPending} error={upload.isError ? errorText(upload.error) : undefined} onClose={() => setOpen(false)} onSubmit={(v) => upload.mutate(v)}
          fields={[
            { name: "kind", label: "For", type: "select", options: [{ value: "FRANCHISE", label: "Franchise" }, { value: "WHITE_LABEL", label: "White-label" }, { value: "LEAD_BASED", label: "Lead-based partner" }, { value: "GENERAL", label: "Any business" }] },
            { name: "name", label: "Name", maxLength: 100 },
            { name: "summary", label: "Summary of the key terms", type: "textarea", required: false, maxLength: 1000 },
            { name: "file", label: "Agreement (PDF)", type: "file", accept: "application/pdf" },
          ]} />
      )}
    </div>
  );
}
