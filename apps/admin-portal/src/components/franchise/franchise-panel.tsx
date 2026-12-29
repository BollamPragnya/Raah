"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { confirmDialog, promptDialog } from "@/components/ui/confirm";
import { DataTable, KeyValue } from "@/components/ui/data";
import { FormDialog, type DialogField } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Alert, Badge, Button, Card, Skeleton } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees, statusLabel } from "@/lib/format";

interface Installment { id: string; seq: number; amountPaise: number; dueDate: string; status: string; paidAt: string | null }
interface View {
  profile: { stage: string; joiningFeePaise: number; installmentsAllowed: boolean; joiningFeeRefundable: boolean; depositPaise: number; depositRefundable: boolean; requiredDocuments: string[] };
  installments: Installment[];
  documents: Array<{ id: string; name: string; status: string; note: string | null }>;
  deposit: { requiredPaise: number; heldPaise: number; history: Array<{ id: string; kind: string; amountPaise: number; balanceAfterPaise: number; note: string | null; createdAt: string }> };
  territories: Array<{ id: string; exclusive: boolean; territory: { name: string; level: string } }>;
  feePaidPaise: number;
  blockers: string[];
}
type Dlg = "terms" | "pay" | "deposit" | "refundDeposit" | "adjust" | "document" | null;

const STAGE_TONE: Record<string, "success" | "warning" | "neutral" | "danger"> = { ACTIVE: "success", APPROVED: "success", PAYMENT_PENDING: "warning", PENDING_APPROVAL: "neutral", SUSPENDED: "warning", TERMINATED: "danger" };
const METHODS = [{ value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "MANUAL", label: "Recorded by staff (cash / cheque)" }];
const rupeePaise = (v?: string) => Math.round(Number(v) * 100);

/** Joining fee, schedule, security deposit, required documents and stage of one franchise (Super Admin). */
export function FranchisePanel({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient();
  const { can } = useSession();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [target, setTarget] = useState<string>("");
  const q = useQuery({ queryKey: ["tenant-franchise", tenantId], queryFn: () => api<View>(`admin/franchises/${tenantId}`) });
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["tenant-franchise", tenantId] }), qc.invalidateQueries({ queryKey: ["tenant", tenantId] })]);

  const act = useMutation({
    mutationFn: (v: { path: string; method?: "POST" | "PUT"; body?: unknown }) => api(`admin/franchises/${tenantId}/${v.path}`, { method: v.method ?? "POST", body: v.body }),
    onSuccess: () => { setDlg(null); void refresh(); toast.success("Saved."); },
  });

  /** Approving is the admin's go-ahead: if the agreement, payment and fees are all done, the franchise goes live straight away. */
  const approve = async () => {
    if (!(await confirmDialog({ title: "Approve this franchise?", message: "If the agreement is accepted and everything due is paid, the franchise goes live straight away. Otherwise it waits for what is missing.", confirmLabel: "Approve" }))) return;
    try {
      await api(`admin/franchises/${tenantId}/approve`, { method: "POST" });
    } catch (e) {
      return void toast.error(errorText(e));
    }
    try {
      await api(`admin/tenants/${tenantId}/status`, { method: "POST", body: { status: "ACTIVE" } });
      toast.success("Approved and activated. The business is live.");
    } catch (e) {
      toast.info(`Approved. Not live yet: ${errorText(e)}`);
    }
    setDlg(null);
    void refresh();
    void qc.invalidateQueries({ queryKey: ["tenants"] });
  };

  if (q.isLoading) return <Skeleton className="h-64" />;
  if (!q.data) return <Alert>{errorText(q.error)}</Alert>;
  const v = q.data;
  const writer = can("ADMIN");
  const finance = can("ADMIN", "FINANCE");
  const stage = v.profile.stage;

  const submit = (values: Record<string, string>) => {
    if (dlg === "terms") {
      const fee = rupeePaise(values.fee);
      const dates = values.dueDates.split(",").map((d) => d.trim()).filter(Boolean);
      const parts = values.parts ? values.parts.split(",").map((p) => rupeePaise(p.trim())) : fee ? [fee] : [];
      if (fee && dates.length !== parts.length) return toast.error("Give one due date for each payment amount.");
      act.mutate({ path: "terms", method: "PUT", body: { joiningFeePaise: fee, installmentsAllowed: values.installments === "yes", joiningFeeRefundable: values.feeRefundable === "yes", depositPaise: rupeePaise(values.deposit), depositRefundable: values.depRefundable === "yes", requiredDocuments: values.docs.split(",").map((d) => d.trim()).filter(Boolean), schedule: fee ? parts.map((amountPaise, i) => ({ amountPaise, dueDate: dates[i] })) : [] } });
    } else if (dlg === "pay") act.mutate({ path: `installments/${target}/pay`, body: { method: values.method, reference: values.reference } });
    else if (dlg === "deposit") act.mutate({ path: "deposit/collect", body: { amountPaise: rupeePaise(values.amount), method: values.method, reference: values.reference } });
    else if (dlg === "refundDeposit") act.mutate({ path: "deposit/refund", body: { amountPaise: rupeePaise(values.amount), reason: values.reason, reference: values.reference } });
    else if (dlg === "adjust") act.mutate({ path: "deposit/adjust", body: { amountPaise: rupeePaise(values.amount), kind: values.kind, reason: values.reason, reference: values.reference } });
    else if (dlg === "document") act.mutate({ path: "documents", method: "PUT", body: { name: target, status: values.status, note: values.note || undefined } });
  };

  const fields: Record<Exclude<Dlg, null>, DialogField[]> = {
    terms: [
      { name: "fee", label: "Joining fee (₹)", type: "number", initial: String(v.profile.joiningFeePaise / 100), hint: "One-time. Whole rupees. 0 for none." },
      { name: "parts", label: "Payment amounts (₹, comma separated)", required: false, initial: v.installments.map((i) => i.amountPaise / 100).join(", "), hint: "Leave blank for a single payment of the full fee" },
      { name: "dueDates", label: "Due dates (YYYY-MM-DD, comma separated)", required: false, initial: v.installments.map((i) => i.dueDate.slice(0, 10)).join(", ") },
      { name: "installments", label: "Instalments allowed", type: "select", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }], initial: v.profile.installmentsAllowed ? "yes" : "no" },
      { name: "feeRefundable", label: "Joining fee refundable", type: "select", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }], initial: v.profile.joiningFeeRefundable ? "yes" : "no" },
      { name: "deposit", label: "Security deposit (₹)", type: "number", initial: String(v.profile.depositPaise / 100), section: "Security deposit" },
      { name: "depRefundable", label: "Deposit refundable", type: "select", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], initial: v.profile.depositRefundable ? "yes" : "no" },
      { name: "docs", label: "Required documents (comma separated)", required: false, initial: v.profile.requiredDocuments.join(", "), section: "Documents" },
    ],
    pay: [{ name: "method", label: "How was it paid", type: "select", options: METHODS }, { name: "reference", label: "Bank reference / receipt number" }],
    deposit: [{ name: "amount", label: "Amount received (₹)", type: "number" }, { name: "method", label: "How was it paid", type: "select", options: METHODS }, { name: "reference", label: "Bank reference / receipt number" }],
    refundDeposit: [{ name: "amount", label: "Amount to refund (₹)", type: "number" }, { name: "reason", label: "Reason" }, { name: "reference", label: "Payout reference" }],
    adjust: [{ name: "kind", label: "Kind", type: "select", options: [{ value: "FORFEITED", label: "Deduction (forfeit)" }, { value: "ADJUSTED", label: "Correction" }] }, { name: "amount", label: "Amount (₹, negative reduces the deposit)", type: "number" }, { name: "reason", label: "Reason" }, { name: "reference", label: "Reference" }],
    document: [{ name: "status", label: "Status", type: "select", options: ["PENDING", "RECEIVED", "VERIFIED", "REJECTED"].map((s) => ({ value: s, label: statusLabel(s) })) }, { name: "note", label: "Note (required if rejected)", required: false }],
  };
  const titles: Record<Exclude<Dlg, null>, string> = { terms: "Franchise commercial terms", pay: "Record joining-fee payment", deposit: "Collect security deposit", refundDeposit: "Refund security deposit", adjust: "Adjust security deposit", document: `Document: ${target}` };

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Franchise terms <Badge tone={STAGE_TONE[stage] ?? "neutral"}>{statusLabel(stage)}</Badge></h2>
        <span className="flex flex-wrap gap-2">
          {writer && <Button variant="secondary" onClick={() => setDlg("terms")}>Edit terms</Button>}
          {writer && stage === "PENDING_APPROVAL" && <Button onClick={() => void approve()}>Approve</Button>}
          {writer && stage !== "TERMINATED" && <Button variant="danger" onClick={async () => { const r = await promptDialog({ title: "Terminate this franchise?", description: "It loses access and its territories are released. Records are kept.", label: "Reason", confirmLabel: "Terminate", tone: "danger" }); if (r) act.mutate({ path: "terminate", body: { reason: r } }); }}>Terminate</Button>}
        </span>
      </div>
      {act.isError && <Alert>{errorText(act.error)}</Alert>}
      {v.blockers.length > 0 && stage !== "ACTIVE" && stage !== "TERMINATED" && <Alert tone="warning">Not ready to activate: {v.blockers.join("; ")}.</Alert>}

      <KeyValue rows={[["Joining fee", `${rupees(v.profile.joiningFeePaise)} · paid ${rupees(v.feePaidPaise)}${v.profile.joiningFeeRefundable ? " · refundable" : ""}`], ["Security deposit", `${rupees(v.deposit.heldPaise)} held of ${rupees(v.deposit.requiredPaise)}${v.profile.depositRefundable ? " · refundable" : " · non-refundable"}`], ["Territories", v.territories.length ? v.territories.map((t) => `${t.territory.name}${t.exclusive ? "" : " (shared)"}`).join(", ") : "None assigned"]]} />

      <h3 className="text-sm font-semibold">Joining-fee schedule</h3>
      <DataTable rows={v.installments} rowKey={(i) => i.id} empty="No joining fee" columns={[
        { header: "#", cell: (i) => i.seq }, { header: "Amount", cell: (i) => rupees(i.amountPaise) }, { header: "Due", cell: (i) => date(i.dueDate) },
        { header: "Status", cell: (i) => <Badge tone={i.status === "PAID" ? "success" : i.status === "PENDING" ? "warning" : "neutral"}>{statusLabel(i.status)}</Badge> },
        { header: "", cell: (i) => i.status === "PENDING" && finance && <span className="flex gap-2"><Button variant="secondary" onClick={() => { setTarget(i.id); setDlg("pay"); }}>Record payment</Button>{writer && <Button variant="secondary" onClick={async () => { const r = await promptDialog({ title: "Waive this payment?", label: "Reason", confirmLabel: "Waive" }); if (r) act.mutate({ path: `installments/${i.id}/waive`, body: { reason: r } }); }}>Waive</Button>}</span> },
      ]} />

      <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Security deposit history</h3>
        {finance && <span className="flex gap-2"><Button variant="secondary" onClick={() => setDlg("deposit")}>Collect</Button>{stage === "TERMINATED" && <Button variant="secondary" onClick={() => setDlg("refundDeposit")}>Refund</Button>}{writer && <Button variant="secondary" onClick={() => setDlg("adjust")}>Adjust</Button>}</span>}
      </div>
      <DataTable rows={v.deposit.history} rowKey={(h) => h.id} empty="No deposit movements" columns={[
        { header: "When", cell: (h) => dateTime(h.createdAt) }, { header: "Kind", cell: (h) => statusLabel(h.kind) }, { header: "Amount", cell: (h) => rupees(h.amountPaise) }, { header: "Balance", cell: (h) => rupees(h.balanceAfterPaise) }, { header: "Note", cell: (h) => h.note ?? "" },
      ]} />

      {v.documents.length > 0 && (
        <>
          <h3 className="text-sm font-semibold">Required documents</h3>
          <DataTable rows={v.documents} rowKey={(d) => d.id} columns={[
            { header: "Document", cell: (d) => d.name }, { header: "Status", cell: (d) => <Badge tone={d.status === "VERIFIED" ? "success" : d.status === "REJECTED" ? "danger" : "neutral"}>{statusLabel(d.status)}</Badge> }, { header: "Note", cell: (d) => d.note ?? "" },
            { header: "", cell: (d) => writer && <Button variant="secondary" onClick={() => { setTarget(d.name); setDlg("document"); }}>Update</Button> },
          ]} />
        </>
      )}

      {dlg && <FormDialog open title={titles[dlg]} submitLabel="Save" loading={act.isPending} error={act.error ? errorText(act.error) : undefined} fields={fields[dlg]} onClose={() => setDlg(null)} onSubmit={submit} />}
    </Card>
  );
}
