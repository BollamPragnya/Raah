"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { confirmDialog } from "@/components/ui/confirm";
import { DataTable, PageHeader } from "@/components/ui/data";
import { FormDialog } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Badge, Button, Card, Select } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";

interface Payout { id: string; tenantId: string; tenantName: string | null; amountPaise: number; status: string; bankRef: string | null; note: string | null; failureReason: string | null; createdAt: string; bank: { bankName: string; holderName: string; ifsc: string; accountNumber: string } | null }
interface Policy { minPaise: number; maxPaise: number | null; maxOpenRequests: number; requireVerifiedBank: boolean; dualControl: boolean }
interface Policies { default: Policy | null; builtIn: Policy; overrides: Array<Policy & { tenantId: string }> }
type Dlg = { kind: "complete" | "fail" | "reject"; payout: Payout } | { kind: "policy" } | null;
const TONE: Record<string, "success" | "danger" | "warning" | "info" | "neutral"> = { PAID: "success", REJECTED: "danger", FAILED: "danger", REQUESTED: "warning", APPROVED: "info", PROCESSING: "info" };
const rs = (p: number | null) => (p == null ? "No limit" : rupees(p));

/** Pay earned money to franchise and white-label businesses: approve, send, confirm. A rejection or failure returns the money. */
export default function PayoutsPage() {
  const qc = useQueryClient();
  const { can } = useSession();
  const [status, setStatus] = useState("OPEN");
  const [dialog, setDialog] = useState<Dlg>(null);
  const list = useQuery({ queryKey: ["tenant-payout-queue", status], queryFn: () => api<{ items: Payout[] }>("admin/tenant-payouts", { query: { status: status === "OPEN" ? undefined : status || undefined } }) });
  const policies = useQuery({ queryKey: ["payout-policies"], queryFn: () => api<Policies>("admin/payout-policies") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenant-payout-queue"] });
  const rows = status === "OPEN" ? list.data?.items.filter((p) => ["REQUESTED", "APPROVED", "PROCESSING"].includes(p.status)) : list.data?.items;

  const step = useMutation({
    mutationFn: (v: { id: string; path: string; body?: unknown }) => api(`admin/tenant-payouts/${v.id}/${v.path}`, { method: "POST", body: v.body }),
    onSuccess: (_r, v) => { setDialog(null); void refresh(); toast.success({ approve: "Approved.", process: "Marked as being sent.", complete: "Payout marked as paid.", fail: "Marked as failed. The money went back to the wallet.", reject: "Rejected. The money went back to the wallet." }[v.path] ?? "Done."); },
    onError: (e) => toast.error(errorText(e)),
  });
  const savePolicy = useMutation({
    mutationFn: (v: Record<string, string>) => api("admin/payout-policies", { method: "PUT", body: { minPaise: Math.round(Number(v.min || 0) * 100), maxPaise: v.max ? Math.round(Number(v.max) * 100) : null, maxOpenRequests: Number(v.open), requireVerifiedBank: v.verified === "yes", dualControl: v.dual === "yes" } }),
    onSuccess: () => { setDialog(null); void qc.invalidateQueries({ queryKey: ["payout-policies"] }); toast.success("Payout policy saved."); },
  });
  const pol = policies.data?.default ?? policies.data?.builtIn;
  const stepError = step.isError ? errorText(step.error) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader title="Partner payouts" subtitle="Approve, send and confirm payouts to franchise and white-label businesses." actions={<div className="flex flex-wrap items-center justify-end gap-2 [&_select]:w-auto [&_select]:min-w-40">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status"><option value="OPEN">Open</option><option value="PAID">Paid</option><option value="REJECTED">Rejected</option><option value="FAILED">Failed</option><option value="">All</option></Select>
      </div>} />

      {pol && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <span><b>Payout policy</b> · smallest {rs(pol.minPaise)} · largest {rs(pol.maxPaise)} · up to {pol.maxOpenRequests} open per business · bank account {pol.requireVerifiedBank ? "must be verified" : "need not be verified"} · {pol.dualControl ? "approver cannot complete" : "one person may do both"}{policies.data?.overrides.length ? ` · ${policies.data.overrides.length} business override(s)` : ""}</span>
          {can("ADMIN") && <Button variant="secondary" onClick={() => setDialog({ kind: "policy" })}>Edit default policy</Button>}
        </Card>
      )}

      <DataTable rows={rows} loading={list.isLoading} error={list.error} rowKey={(p) => p.id} empty="Nothing here" columns={[
        { header: "Requested", cell: (p) => date(p.createdAt) },
        { header: "Business", cell: (p) => <Link className="font-medium hover:underline" href={`/tenants/${p.tenantId}`}>{p.tenantName ?? "Open business"}</Link> },
        { header: "Amount", cell: (p) => rupees(p.amountPaise) },
        { header: "Pay to", cell: (p) => (p.bank ? <span className="text-sm">{p.bank.holderName}<small className="block text-muted">{p.bank.bankName} · {p.bank.accountNumber} · {p.bank.ifsc}</small></span> : "-") },
        { header: "Status", cell: (p) => <Badge tone={TONE[p.status] ?? "neutral"}>{statusLabel(p.status)}</Badge> },
        { header: "Details", cell: (p) => p.bankRef ?? p.failureReason ?? p.note ?? "-" },
        { header: "", cell: (p) => can("ADMIN", "FINANCE") && (
          <span className="flex flex-wrap justify-end gap-1.5">
            {p.status === "REQUESTED" && <Button onClick={async () => (await confirmDialog({ title: "Approve this payout?", message: `${rupees(p.amountPaise)} to ${p.bank?.bankName ?? "the bank account"} ${p.bank?.accountNumber ?? ""}. The business's bank account must be verified.`, confirmLabel: "Approve" })) && step.mutate({ id: p.id, path: "approve" })}>Approve</Button>}
            {p.status === "APPROVED" && <Button variant="secondary" onClick={() => step.mutate({ id: p.id, path: "process" })}>Mark sending</Button>}
            {(p.status === "APPROVED" || p.status === "PROCESSING") && <Button onClick={() => { step.reset(); setDialog({ kind: "complete", payout: p }); }}>Mark paid</Button>}
            {(p.status === "APPROVED" || p.status === "PROCESSING") && <Button variant="danger" onClick={() => { step.reset(); setDialog({ kind: "fail", payout: p }); }}>Transfer failed</Button>}
            {(p.status === "REQUESTED" || p.status === "APPROVED") && <Button variant="danger" onClick={() => { step.reset(); setDialog({ kind: "reject", payout: p }); }}>Reject</Button>}
          </span>
        ) },
      ]} />

      {dialog && dialog.kind !== "policy" && (
        <FormDialog open
          title={dialog.kind === "complete" ? `Mark ${rupees(dialog.payout.amountPaise)} as paid` : dialog.kind === "fail" ? "The transfer failed" : "Reject this payout?"}
          description={dialog.kind === "complete" ? "Confirm the bank transfer reached the business. With dual control on, this must be someone other than the approver." : "The money returns to the business's wallet and they are told why."}
          fields={dialog.kind === "complete" ? [{ name: "bankRef", label: "Bank reference", hint: "UTR or transaction id", minLength: 3, maxLength: 100, autoComplete: "off" }] : [{ name: "note", label: "Reason", type: "textarea", minLength: 3, maxLength: 300 }]}
          submitLabel={dialog.kind === "complete" ? "Mark paid" : dialog.kind === "fail" ? "Mark failed" : "Reject payout"} tone={dialog.kind === "complete" ? "primary" : "danger"} loading={step.isPending} error={stepError}
          onSubmit={(v) => step.mutate({ id: dialog.payout.id, path: dialog.kind, body: dialog.kind === "complete" ? { bankRef: v.bankRef } : { note: v.note } })} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "policy" && pol && (
        <FormDialog open title="Default payout policy" description="Applies to every business without its own override." submitLabel="Save policy" loading={savePolicy.isPending} error={savePolicy.isError ? errorText(savePolicy.error) : undefined} onClose={() => setDialog(null)} onSubmit={(v) => savePolicy.mutate(v)}
          fields={[
            { name: "min", label: "Smallest payout (₹)", type: "number", initial: String(pol.minPaise / 100) },
            { name: "max", label: "Largest single payout (₹)", type: "number", required: false, initial: pol.maxPaise == null ? "" : String(pol.maxPaise / 100), hint: "Blank = no limit" },
            { name: "open", label: "Open requests per business", type: "number", initial: String(pol.maxOpenRequests) },
            { name: "verified", label: "Bank account must be verified", type: "select", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], initial: pol.requireVerifiedBank ? "yes" : "no" },
            { name: "dual", label: "Dual control (approver cannot complete)", type: "select", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], initial: pol.dualControl ? "yes" : "no" },
          ]} />
      )}
    </div>
  );
}
