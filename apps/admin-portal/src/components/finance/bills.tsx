"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { DataTable, Stat } from "@/components/ui/data";
import { Badge, Select } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";

interface Bill { id: string; number: string; tenantId: string; tenantName: string | null; status: string; periodStart: string; periodEnd: string; totalPaise: number; issuedAt: string; paidAt: string | null; paymentMethod: string | null; paymentRef: string | null }
const TONE: Record<string, "success" | "warning" | "neutral"> = { PAID: "success", ISSUED: "warning", VOID: "neutral" };

/** Every subscription invoice raised to a business, paid online by the business. A business switches on by itself once its first bills are paid. */
export function Bills() {
  const [status, setStatus] = useState("");
  const bills = useQuery({ queryKey: ["tenant-bills", status], queryFn: () => api<{ items: Bill[] }>("admin/tenant-invoices", { query: { status: status || undefined } }) });
  const rows = bills.data?.items;
  const sum = (s: string) => (rows ?? []).filter((r) => r.status === s).reduce((n, r) => n + r.totalPaise, 0);
  const count = (s: string) => (rows ?? []).filter((r) => r.status === s).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Unpaid" value={rows ? rupees(sum("ISSUED")) : "-"} hint={rows ? `${count("ISSUED")} invoices` : undefined} />
        <Stat label="Paid" value={rows ? rupees(sum("PAID")) : "-"} hint={rows ? `${count("PAID")} invoices` : undefined} />
        <Stat label="Invoices" value={rows?.length ?? "-"} />
      </div>
      <div className="flex justify-end"><Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status"><option value="">All invoices</option><option value="ISSUED">Unpaid</option><option value="PAID">Paid</option><option value="VOID">Void</option></Select></div>
      <DataTable rows={rows} loading={bills.isLoading} error={bills.error} rowKey={(b) => b.id} empty="No invoices yet" columns={[
        { header: "Invoice", cell: (b) => <span className="font-medium">{b.number}</span> },
        { header: "Business", cell: (b) => <Link className="text-primary hover:underline" href={`/tenants/${b.tenantId}`}>{b.tenantName ?? "Business"}</Link> },
        { header: "Period", cell: (b) => `${date(b.periodStart)} to ${date(b.periodEnd)}` },
        { header: "Total", cell: (b) => rupees(b.totalPaise) },
        { header: "Status", cell: (b) => <Badge tone={TONE[b.status] ?? "neutral"}>{b.status === "ISSUED" ? "Unpaid" : statusLabel(b.status)}</Badge> },
        { header: "Paid on", cell: (b) => (b.paidAt ? <span>{date(b.paidAt)}<small className="block text-muted">{b.paymentRef ?? statusLabel(b.paymentMethod ?? "")}</small></span> : "-") },
      ]} />
    </div>
  );
}
