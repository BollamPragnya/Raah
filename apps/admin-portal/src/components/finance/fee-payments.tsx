"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, Pager } from "@/components/ui/data";
import { FormDialog } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Alert, Badge, Button, Card, Select } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { dateTime, rupees, statusLabel } from "@/lib/format";

interface Payment { id: string; tenantName: string | null; type: string; direction: string; method: string; status: string; amountPaise: number; reference: string | null; failureReason: string | null; note: string | null; createdAt: string; gateway: string | null }
interface Recon { stuck: Payment[]; mismatches: Payment[]; duplicates: Payment[]; pendingRefunds: Payment[]; clean: boolean }
const TYPES = ["WHITE_LABEL_SETUP_FEE", "WHITE_LABEL_SUBSCRIPTION", "FRANCHISE_JOINING_FEE", "FRANCHISE_SECURITY_DEPOSIT", "SUBSCRIPTION_RENEWAL", "ADDITIONAL_SERVICE_FEE"];
const TONE: Record<string, "success" | "danger" | "warning" | "neutral"> = { SUCCEEDED: "success", REFUNDED: "neutral", FAILED: "danger", PENDING: "warning", CREATED: "warning", CANCELLED: "neutral" };

/** Every fee payment, by any route, with the items that need finance's attention and the way to refund a gateway payment. */
export function FeePayments() {
  const qc = useQueryClient();
  const { can } = useSession();
  const [f, setF] = useState({ type: "", status: "" });
  const [page, setPage] = useState(1);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const list = useQuery({ queryKey: ["commercial-payments", f, page], queryFn: () => api<{ items: Payment[]; total: number; pageSize: number }>("admin/commercial-payments", { query: { ...f, page } }) });
  const recon = useQuery({ queryKey: ["commercial-recon"], queryFn: () => api<Recon>("admin/commercial-payments/reconciliation") });
  const refund = useMutation({
    mutationFn: (v: Record<string, string>) => api(`admin/commercial-payments/${refunding!.id}/refund`, { method: "POST", body: { amountPaise: v.amount ? Math.round(Number(v.amount) * 100) : undefined, reason: v.reason } }),
    onSuccess: () => { setRefunding(null); void qc.invalidateQueries({ queryKey: ["commercial-payments"] }); void qc.invalidateQueries({ queryKey: ["commercial-recon"] }); toast.success("Refund sent to the gateway."); },
  });
  const issues = recon.data ? [...recon.data.mismatches.map((p) => ({ p, why: "Captured for a different amount: nothing was settled" })), ...recon.data.duplicates.map((p) => ({ p, why: "Paid twice: refund this payment" })), ...recon.data.stuck.map((p) => ({ p, why: "Still in progress at the gateway" })), ...recon.data.pendingRefunds.map((p) => ({ p, why: "Refund not confirmed by the gateway yet" }))] : [];
  const canRefund = (p: Payment) => can("ADMIN", "FINANCE") && p.direction === "IN" && p.method === "GATEWAY" && ["SUCCEEDED", "REFUNDED"].includes(p.status) && p.status !== "REFUNDED";

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">Joining fees, deposits, setup fees, subscriptions and extra services: online, bank transfer or recorded by staff. Kept apart from booking money and the wallet ledger.</p>
      <div className="flex flex-wrap items-center justify-between gap-2 [&_select]:w-auto [&_select]:min-w-40">
        <Select value={f.type} onChange={(e) => { setPage(1); setF({ ...f, type: e.target.value }); }} aria-label="Type"><option value="">All types</option>{TYPES.map((t) => <option key={t} value={t}>{statusLabel(t)}</option>)}</Select>
        <Select value={f.status} onChange={(e) => { setPage(1); setF({ ...f, status: e.target.value }); }} aria-label="Status"><option value="">Any status</option>{Object.keys(TONE).map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select>
      </div>

      {recon.data && !recon.data.clean && (
        <Card className="space-y-2 p-5">
          <h2 className="font-bold">Needs attention ({issues.length})</h2>
          <ul className="space-y-1 text-sm">{issues.map(({ p, why }) => <li key={p.id}><b>{p.tenantName ?? "Business"}</b> · {statusLabel(p.type)} · {rupees(p.amountPaise)} · <span className="text-warning">{why}</span></li>)}</ul>
        </Card>
      )}

      <DataTable rows={list.data?.items} loading={list.isLoading} error={list.error} rowKey={(p) => p.id} empty="No payments yet" columns={[
        { header: "When", cell: (p) => dateTime(p.createdAt) },
        { header: "Business", cell: (p) => p.tenantName ?? "-" },
        { header: "For", cell: (p) => statusLabel(p.type) },
        { header: "Amount", cell: (p) => <span className={p.direction === "OUT" ? "text-danger" : ""}>{p.direction === "OUT" ? "−" : ""}{rupees(p.amountPaise)}</span> },
        { header: "Method", cell: (p) => `${statusLabel(p.method)}${p.gateway ? ` · ${p.gateway}` : ""}` },
        { header: "Status", cell: (p) => <Badge tone={TONE[p.status] ?? "neutral"}>{statusLabel(p.status)}</Badge> },
        { header: "Reference", cell: (p) => p.reference ?? p.failureReason ?? p.note ?? "-" },
        { header: "", cell: (p) => canRefund(p) && <Button variant="secondary" onClick={() => { refund.reset(); setRefunding(p); }}>Refund</Button> },
      ]} />
      {list.data && list.data.total > 0 && <Pager page={page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}

      {refunding && (
        <FormDialog open title={`Refund ${rupees(refunding.amountPaise)} to ${refunding.tenantName ?? "the business"}`} description="Sent back to the original payment method through the gateway. A joining fee or deposit can be refunded only when the franchise's terms allow it." submitLabel="Refund" tone="danger" loading={refund.isPending} error={refund.isError ? errorText(refund.error) : undefined} onClose={() => setRefunding(null)} onSubmit={(v) => refund.mutate(v)}
          fields={[{ name: "amount", label: "Amount (₹)", type: "number", required: false, hint: "Blank = the whole payment" }, { name: "reason", label: "Reason", type: "textarea", maxLength: 300 }]} />
      )}
    </div>
  );
}
