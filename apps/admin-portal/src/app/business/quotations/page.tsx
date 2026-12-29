"use client";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DataTable, PageHeader, Pager } from "@/components/ui/data";
import { Badge, Input, LinkButton, Select } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import { QUOTE_TONE, type Quotation } from "@/lib/quotations";

export default function QuotationsPage() {
  const { active, can } = useTenantSession();
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["tenant-quotations", active?.id, status, search, page], enabled: Boolean(active), queryFn: () => api<{ items: Quotation[]; total: number; pageSize: number }>("tenant/quotations", { query: { status, search, page } }) });
  return (
    <div className="space-y-6">
      <PageHeader title="Quotations" subtitle="Price a trip for a customer: Raah's price plus your own markup." actions={can("quotation:write") && <LinkButton href="/business/quotations/new"><Plus className="size-4" aria-hidden /> New quotation</LinkButton>}>
        <Input placeholder="Number or trip" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search quotations" />
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status">
          <option value="">All statuses</option>
          {Object.keys(QUOTE_TONE).map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </Select>
      </PageHeader>
      <DataTable rows={list.data?.items} loading={list.isLoading} error={list.error} rowKey={(q) => q.id} empty="No quotations yet" columns={[
        { header: "Quotation", cell: (q) => <Link className="font-medium hover:underline" href={`/business/quotations/${q.id}`}>{q.number}<small className="block font-normal text-muted">{q.title}</small></Link> },
        { header: "Customer", cell: (q) => q.customerName ?? "-" },
        { header: "Travel", cell: (q) => `${date(q.travelFrom)} · ${q.adults + q.children} traveller${q.adults + q.children === 1 ? "" : "s"}` },
        { header: "Customer pays", cell: (q) => rupees(q.pricing.customerPricePaise) },
        { header: "Your margin", cell: (q) => <strong>{rupees(q.pricing.yourMarginPaise ?? 0)}</strong> },
        { header: "Status", cell: (q) => <Badge tone={QUOTE_TONE[q.status]}>{statusLabel(q.status)}</Badge> },
      ]} />
      {list.data && <Pager page={page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
    </div>
  );
}
