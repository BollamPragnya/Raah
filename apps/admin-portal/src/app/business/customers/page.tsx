"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { DataTable, PageHeader, Pager } from "@/components/ui/data";
import { Alert, Button, Card, Field, Input } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { date } from "@/lib/format";

import { toast } from "@/components/ui/toast";
interface Customer { id: string; name: string; phone: string | null; email: string | null; city: string | null; createdAt: string }
const EMPTY = { name: "", phone: "", email: "", city: "" };

export default function CustomersPage() {
  const qc = useQueryClient();
  const { active, can } = useTenantSession();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState(EMPTY);
  const list = useQuery({ queryKey: ["tenant-customers", active?.id, search, page], enabled: Boolean(active), queryFn: () => api<{ items: Customer[]; total: number; pageSize: number }>("tenant/customers", { query: { search, page } }) });
  const create = useMutation({
    mutationFn: () => api("tenant/customers", { method: "POST", body: { name: f.name.trim(), phone: f.phone.trim() || undefined, email: f.email.trim() || undefined, city: f.city.trim() || undefined } }),
    onSuccess: () => { setF(EMPTY); setAdding(false); void qc.invalidateQueries({ queryKey: ["tenant-customers"] }); toast.success("Customer added."); },
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Customers" subtitle="People you have booked or are about to book." actions={can("customer:write") && <Button onClick={() => setAdding((a) => !a)}><Plus className="size-4" aria-hidden /> New customer</Button>}>
        <Input placeholder="Search name, phone or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search customers" />
      </PageHeader>
      {adding && (
        <Card className="p-5">
          <form className="grid gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Name" required><Input required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Phone"><Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="City"><Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
            <div className="sm:col-span-4"><Button type="submit" loading={create.isPending} disabled={!f.phone && !f.email}>Save customer</Button></div>
          </form>
          {create.isError && <div className="mt-3"><Alert>{errorText(create.error)}</Alert></div>}
        </Card>
      )}
      <DataTable rows={list.data?.items} loading={list.isLoading} error={list.error} rowKey={(c) => c.id} empty="No customers yet" columns={[
        { header: "Name", cell: (c) => <span className="font-medium">{c.name}</span> },
        { header: "Phone", cell: (c) => c.phone ?? "-" },
        { header: "Email", cell: (c) => c.email ?? "-" },
        { header: "City", cell: (c) => c.city ?? "-" },
        { header: "Added", cell: (c) => date(c.createdAt) },
      ]} />
      {list.data && <Pager page={page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
    </div>
  );
}
