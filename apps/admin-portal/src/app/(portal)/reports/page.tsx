"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import { tabFetch } from "@/lib/tab-fetch";

const REPORTS: Array<[string, string]> = [
  ["gmv", "Booking value by day"],
  ["funnel", "Checkout funnel by day"],
  ["lead_aging", "Open leads by age"],
  ["bookings", "All bookings"],
  ["refunds", "Refunds"],
];

interface Job {
  jobId: string;
  name: string;
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  error: string | null;
  downloadUrl: string | null;
}

function Exports() {
  const [name, setName] = useState("bookings");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [jobId, setJobId] = useState<string>();
  const create = useMutation({ mutationFn: () => api<{ jobId: string }>("admin/reports/exports", { method: "POST", body: { name, from: from || undefined, to: to || undefined } }), onSuccess: (r) => setJobId(r.jobId) });
  const job = useQuery({
    queryKey: ["report-job", jobId],
    enabled: !!jobId,
    queryFn: () => api<Job>(`admin/reports/exports/${jobId}`),
    refetchInterval: (q) => (q.state.data && (q.state.data.status === "DONE" || q.state.data.status === "FAILED") ? false : 2000),
  });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Download a report (CSV)</h2>
      <p className="text-xs text-muted">Large reports are built in the background; this page checks until the file is ready. Cells that could be run as formulas in a spreadsheet are neutralised.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Report">
          <Select value={name} onChange={(e) => setName(e.target.value)}>
            {REPORTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <Input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Button loading={create.isPending} onClick={() => create.mutate()}>
          Build report
        </Button>
      </div>
      {create.error && <Alert>{errorText(create.error)}</Alert>}
      {job.data && (
        <p className="flex flex-wrap items-center gap-3 text-sm">
          <Badge tone={job.data.status === "DONE" ? "success" : job.data.status === "FAILED" ? "danger" : "info"}>{statusLabel(job.data.status)}</Badge>
          {job.data.status === "DONE" && job.data.downloadUrl && (
            <a className="text-primary underline" href={job.data.downloadUrl}>
              Download CSV
            </a>
          )}
          {job.data.status === "FAILED" && <span className="text-danger">{job.data.error}</span>}
        </p>
      )}
    </Card>
  );
}

function Gstr1() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [section, setSection] = useState("");
  const download = useMutation({
    mutationFn: async () => {
      const qs = new URLSearchParams({ month, ...(section ? { section } : {}) });
      const res = await tabFetch(`/api/bff/admin/invoices/gstr1?${qs}`);
      if (!res.ok) throw new Error(res.status === 403 ? "Only finance and admins can download GSTR-1." : "Could not build the file.");
      const blob = new Blob([await res.text()], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gstr1-${month}${section ? `-${section}` : ""}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    },
  });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">GSTR-1 (tax return data)</h2>
      <p className="text-xs text-muted">Invoices and credit notes for the month, grouped as the GST portal expects. Check the figures with your tax adviser before filing.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Month">
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </Field>
        <Field label="Section">
          <Select value={section} onChange={(e) => setSection(e.target.value)}>
            <option value="">All sections</option>
            <option value="b2b">B2B (with GSTIN)</option>
            <option value="b2cs">B2C small</option>
            <option value="cdnr">Credit notes</option>
          </Select>
        </Field>
        <Button variant="secondary" loading={download.isPending} disabled={!month} onClick={() => download.mutate()}>
          Download CSV
        </Button>
      </div>
      {download.error && <Alert>{download.error instanceof Error ? download.error.message : errorText(download.error)}</Alert>}
    </Card>
  );
}

export default function ReportsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Reports" />
      <Exports />
      <Gstr1 />
    </div>
  );
}
