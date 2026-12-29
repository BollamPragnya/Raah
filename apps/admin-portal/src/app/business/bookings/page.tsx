"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { DataTable, PageHeader, Pager } from "@/components/ui/data";
import { Badge, Input, Select } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import { BOOKING_TONE } from "@/lib/tenant-ui";

interface Row { ref: string; status: string; category: string | null; totalPaise: number; paidPaise: number; tripStartDate: string | null; createdAt: string; customerName: string | null; contactPhone: string | null; items: Array<{ title: string }> }

export default function BookingsPage() {
  const { active } = useTenantSession();
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["tenant-bookings", active?.id, status, search, page], enabled: Boolean(active), queryFn: () => api<{ items: Row[]; total: number; pageSize: number }>("tenant/bookings", { query: { status, search, page } }) });
  return (
    <div className="space-y-6">
      <PageHeader title="Bookings" subtitle="Everything sold through your business.">
        <Input placeholder="Reference, phone or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search bookings" />
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status">
          <option value="">All statuses</option>
          {Object.keys(BOOKING_TONE).map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </Select>
      </PageHeader>
      <DataTable rows={list.data?.items} loading={list.isLoading} error={list.error} rowKey={(b) => b.ref} empty="No bookings yet" columns={[
        { header: "Reference", cell: (b) => <Link className="font-medium hover:underline" href={`/business/bookings/${b.ref}`}>{b.ref}</Link> },
        { header: "Customer", cell: (b) => <span>{b.customerName ?? "-"}<small className="block text-muted">{b.contactPhone}</small></span> },
        { header: "Trip", cell: (b) => b.items.map((i) => i.title).join(", ") || "-" },
        { header: "Travel date", cell: (b) => (b.tripStartDate ? date(b.tripStartDate) : "-") },
        { header: "Total", cell: (b) => rupees(b.totalPaise) },
        { header: "Paid", cell: (b) => rupees(b.paidPaise) },
        { header: "Status", cell: (b) => <Badge tone={BOOKING_TONE[b.status] ?? "neutral"}>{statusLabel(b.status)}</Badge> },
      ]} />
      {list.data && <Pager page={page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
    </div>
  );
}
