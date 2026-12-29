"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { StatementReview } from "@/components/finance/statement-review";
import { DataTable, PageHeader, Stat } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Input, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees, statusLabel } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface Liabilities {
  accruedItems: number;
  totalOwedPaise: number;
  partners: Array<{ partnerId: string; name: string; owedPaise: number; items: number }>;
}
interface Batch {
  id: string;
  number: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  totalPaise: number;
  createdAt: string;
  _count: { settlements: number };
}
interface BatchDetail extends Omit<Batch, "_count"> {
  settlements: Array<{ id: string; partnerId: string; partnerName: string; totalPaise: number; payableCount: number; status: string; utr: string | null; statementKey: string | null }>;
}

const TONE: Record<string, "success" | "warning" | "info"> = { PAID: "success", APPROVED: "info", DRAFT: "warning" };

export default function PayoutsPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const liab = useQuery({ queryKey: ["payout-liab"], queryFn: () => api<Liabilities>("admin/payouts/liabilities") });
  const batches = useQuery({ queryKey: ["payout-batches"], queryFn: () => api<Batch[]>("admin/payouts/batches") });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["payout-liab"] });
    qc.invalidateQueries({ queryKey: ["payout-batches"] });
    qc.invalidateQueries({ queryKey: ["payout-batch"] });
  };
  const create = useMutation({
    mutationFn: () => api<{ id?: string; number?: string; settlements?: number; totalPaise?: number; created?: boolean; reason?: string; held?: Array<{ reason: string }> }>("admin/payouts/batches", { method: "POST", body: {} }),
    onSuccess: (r) => {
      refresh();
      if (r.id) {
        setOpen(r.id);
        setNotice(`Batch ${r.number} built: ${r.settlements} settlement(s), ${rupees(r.totalPaise ?? 0)}.${r.held?.length ? ` ${r.held.length} partner(s) held back (inactive or no bank details).` : ""}`);
      } else setNotice(r.reason ?? "Nothing payable right now.");
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Partner payouts" subtitle="What we owe partners, grouped into weekly settlements. Whoever builds a batch cannot approve it." actions={<Button loading={create.isPending} onClick={() => create.mutate()}>Build a batch from what is owed</Button>} />
      {create.error && <Alert>{errorText(create.error)}</Alert>}
      {notice && <Alert tone="info">{notice}</Alert>}

      {liab.isLoading ? (
        <Skeleton className="h-24" />
      ) : liab.data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Stat label="Owed to partners" value={rupees(liab.data.totalOwedPaise)} hint="Earned and not yet paid out" />
          <Stat label="Items not yet batched" value={liab.data.accruedItems} hint="Picked up by the next batch" />
        </div>
      ) : (
        <Alert>{errorText(liab.error)}</Alert>
      )}

      <DataTable
        rows={batches.data}
        loading={batches.isLoading}
        error={batches.error}
        rowKey={(b) => b.id}
        empty="No batches yet"
        onRow={(b) => setOpen(open === b.id ? undefined : b.id)}
        columns={[
          { header: "Batch", cell: (b) => <span className="font-medium">{b.number}</span> },
          { header: "Period", cell: (b) => `${date(b.periodStart)} to ${date(b.periodEnd)}` },
          { header: "Partners", cell: (b) => b._count.settlements },
          { header: "Total", cell: (b) => <span className="font-semibold">{rupees(b.totalPaise)}</span> },
          { header: "Status", cell: (b) => <Badge tone={TONE[b.status] ?? "neutral"}>{statusLabel(b.status)}</Badge> },
          { header: "Created", cell: (b) => dateTime(b.createdAt) },
        ]}
      />
      {open && <BatchPanel id={open} onChanged={refresh} onClose={() => setOpen(undefined)} />}

      {liab.data && liab.data.partners.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Owed by partner</h2>
          <DataTable
            rows={liab.data.partners}
            rowKey={(p) => p.partnerId}
            columns={[
              { header: "Partner", cell: (p) => <span className="font-medium">{p.name}</span> },
              { header: "Items", cell: (p) => p.items },
              { header: "Owed", cell: (p) => rupees(p.owedPaise) },
            ]}
          />
        </section>
      )}
      <StatementReview />
    </div>
  );
}

function BatchPanel({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const q = useQuery({ queryKey: ["payout-batch", id], queryFn: () => api<BatchDetail>(`admin/payouts/batches/${id}`) });
  const [utr, setUtr] = useState<Record<string, string>>({});
  const act = useMutation({
    mutationFn: (v: { path: "approve" | "paid" | "discard" }) => (v.path === "discard" ? api(`admin/payouts/batches/${id}`, { method: "DELETE" }) : api(`admin/payouts/batches/${id}/${v.path}`, { method: "POST", body: v.path === "paid" ? { utrs: utr } : {} })),
    onSuccess: (_r, v) => {
      onChanged();
      if (v.path === "discard") onClose();
    },
  });
  const statement = useMutation({ mutationFn: (sid: string) => api<{ url: string }>(`admin/payouts/settlements/${sid}/statement`), onSuccess: (r) => window.open(r.url, "_blank", "noopener") });

  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error || !q.data) return <Alert>{errorText(q.error)}</Alert>;
  const b = q.data;
  const err = act.error ?? statement.error;
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{b.number}</h2>
          <p className="text-sm text-muted">{date(b.periodStart)} to {date(b.periodEnd)} · {rupees(b.totalPaise)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={TONE[b.status] ?? "neutral"}>{statusLabel(b.status)}</Badge>
          {b.status === "DRAFT" && (
            <>
              <Button loading={act.isPending && act.variables?.path === "approve"} onClick={() => act.mutate({ path: "approve" })}>Approve</Button>
              <Button variant="ghost" className="text-danger" onClick={async () => (await confirmDialog("Discard this draft? Its items go back to the pool.")) && act.mutate({ path: "discard" })}>Discard</Button>
            </>
          )}
          {b.status === "APPROVED" && (
            <Button loading={act.isPending && act.variables?.path === "paid"} onClick={async () => (await confirmDialog("Confirm the bank transfers for every settlement in this batch have been made?")) && act.mutate({ path: "paid" })}>Mark as paid</Button>
          )}
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </div>
      {err && <Alert>{errorText(err)}</Alert>}
      {b.status === "DRAFT" && <Alert tone="info">Another person has to approve this batch. Approving also freezes each partner&apos;s statement.</Alert>}
      <DataTable
        rows={b.settlements}
        rowKey={(s) => s.id}
        columns={[
          { header: "Partner", cell: (s) => <span className="font-medium">{s.partnerName}</span> },
          { header: "Items", cell: (s) => s.payableCount },
          { header: "Amount", cell: (s) => <span className="font-semibold">{rupees(s.totalPaise)}</span> },
          { header: "Bank reference", cell: (s) => (s.status === "PAID" ? s.utr ?? "-" : b.status === "APPROVED" ? <Input aria-label={`Bank reference for ${s.partnerName}`} className="w-44" placeholder="UTR (optional)" value={utr[s.id] ?? ""} onChange={(e) => setUtr((u) => ({ ...u, [s.id]: e.target.value }))} /> : "-") },
          { header: "Status", cell: (s) => <Badge tone={s.status === "PAID" ? "success" : "warning"}>{statusLabel(s.status)}</Badge> },
          { header: "", cell: (s) => (s.statementKey ? <Button variant="ghost" onClick={() => statement.mutate(s.id)}><Download className="size-4" aria-hidden /> Statement</Button> : null) },
        ]}
      />
    </Card>
  );
}
