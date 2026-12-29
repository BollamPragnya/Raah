"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Badge, Select, TICKET_TONE } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";

interface Row {
  number: string;
  subject: string;
  status: string;
  priority: string;
  assigneeId: string | null;
  slaDueAt: string | null;
  slaState: string;
  createdAt: string;
}

const SLA_TONE = { ON_TRACK: "success", AT_RISK: "warning", BREACHED: "danger", MET: "neutral" } as const;

export default function SupportQueue() {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [mine, setMine] = useState(false);
  const q = useQuery({ queryKey: ["support-queue", status, mine], queryFn: () => api<Row[]>("ops/support/queue", { query: { status: status || undefined, mine: mine || undefined } }), refetchInterval: 30_000 });

  return (
    <div>
      <PageHeader title="Support queue">
        <Link href="/support/canned" className="text-sm text-primary hover:underline">
          Canned replies
        </Link>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Mine
        </label>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Open and pending</option>
          <option value="RESOLVED">Resolved</option>
          <option value="CLOSED">Closed</option>
        </Select>
      </PageHeader>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(t) => t.number}
        onRow={(t) => router.push(`/support/${t.number}`)}
        empty="The queue is clear"
        columns={[
          { header: "Ticket", cell: (t) => <span className="font-mono">{t.number}</span> },
          { header: "Subject", cell: (t) => <span className="font-medium">{t.subject}</span> },
          { header: "Priority", cell: (t) => (t.priority !== "NORMAL" ? <Badge tone={t.priority === "URGENT" || t.priority === "HIGH" ? "danger" : "neutral"}>{statusLabel(t.priority)}</Badge> : "Normal") },
          { header: "SLA", cell: (t) => <Badge tone={SLA_TONE[t.slaState as keyof typeof SLA_TONE] ?? "neutral"}>{statusLabel(t.slaState)}</Badge> },
          { header: "Due", cell: (t) => dateTime(t.slaDueAt) },
          { header: "Status", cell: (t) => <Badge tone={TICKET_TONE[t.status] ?? "neutral"}>{statusLabel(t.status)}</Badge> },
        ]}
      />
    </div>
  );
}
