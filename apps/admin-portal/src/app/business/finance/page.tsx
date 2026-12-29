"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleDollarSign, Landmark, Wallet } from "lucide-react";
import { useState } from "react";
import { DataTable, KeyValue, PageHeader, Pager, Stat } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";
import { FormDialog } from "@/components/ui/form-dialog";
import { payOnline } from "@/lib/pay-online";

import { toast } from "@/components/ui/toast";
interface WalletInfo { balancePaise: number; creditLimitPaise: number; availablePaise: number; payableNowPaise: number; pendingEarningsPaise: number; heldPaise: number; withdrawablePaise: number; inFlightPaise: number; openPayouts: number; paidOutPaise: number }
interface Bank { holderName: string; bankName: string; ifsc: string; accountNumber: string; verified: boolean }
interface Entry { id: string; type: string; amountPaise: number; balanceAfter: number; note: string | null; createdAt: string }
interface Sub { subscription: { status: string; interval: string; pricePaise: number; waived: boolean; currentPeriodEnd: string; cancelAtPeriodEnd: boolean; plan: { name: string } } | null; invoices: Array<{ id: string; number: string; kind: string; status: string; totalPaise: number; periodStart: string; periodEnd: string }> }
const KIND_TYPE: Record<string, string> = { SETUP_FEE: "WHITE_LABEL_SETUP_FEE", PLAN_CHANGE: "WHITE_LABEL_SUBSCRIPTION", ADDITIONAL_SERVICE: "ADDITIONAL_SERVICE_FEE" };
interface Summary { earnedPaise: number; pendingPaise: number; commissionEarnedPaise: number; markupEarnedPaise: number }
interface Commission { id: string; bookingRef: string | null; lifecycle?: string; adjustmentPaise?: number; status: string; sellingPaise: number; commissionPaise: number; markupPaise: number; markupSharePaise: number; earningPaise: number }
interface Payout { id: string; amountPaise: number; status: string; createdAt: string; bankRef: string | null; note: string | null }

export default function FinancePage() {
  const qc = useQueryClient();
  const { active, can, me } = useTenantSession();
  const on = Boolean(active);
  const [page, setPage] = useState(1);
  const [amount, setAmount] = useState("");
  const wallet = useQuery({ queryKey: ["tenant-wallet", active?.id], enabled: on, queryFn: () => api<WalletInfo>("tenant/wallet") });
  const ledger = useQuery({ queryKey: ["tenant-ledger", active?.id, page], enabled: on, queryFn: () => api<{ items: Entry[]; total: number; pageSize: number }>("tenant/wallet/ledger", { query: { page } }) });
  const sub = useQuery({ queryKey: ["tenant-subscription", active?.id], enabled: on, queryFn: () => api<Sub>("tenant/subscription") });
  const summary = useQuery({ queryKey: ["tenant-commission-summary", active?.id], enabled: on, queryFn: () => api<Summary>("tenant/commissions/summary") });
  const commissions = useQuery({ queryKey: ["tenant-commissions", active?.id], enabled: on, queryFn: () => api<{ items: Commission[] }>("tenant/commissions") });
  const payouts = useQuery({ queryKey: ["tenant-payouts", active?.id], enabled: on, queryFn: () => api<{ items: Payout[] }>("tenant/payouts") });
  const bank = useQuery({ queryKey: ["tenant-bank", active?.id], enabled: on, queryFn: () => api<{ current: Bank | null }>("tenant/bank-account") });
  const [bankOpen, setBankOpen] = useState(false);
  const saveBank = useMutation({ mutationFn: (v: Record<string, string>) => api("tenant/bank-account", { method: "PUT", body: { holderName: v.holder, bankName: v.bank, ifsc: v.ifsc, accountNumber: v.number } }), onSuccess: () => { setBankOpen(false); void qc.invalidateQueries({ queryKey: ["tenant-bank"] }); toast.success("Bank details saved. Raah verifies them before your next payout."); } });
  const cancelPayout = useMutation({ mutationFn: (id: string) => api(`tenant/payouts/${id}/cancel`, { method: "POST" }), onSuccess: () => { void refresh(); toast.success("Payout request withdrawn. The money is back in your wallet."); }, onError: (e) => toast.error(errorText(e)) });
  const refresh = () => qc.invalidateQueries({ predicate: (q) => /^tenant-(wallet|ledger|subscription|payouts|commission)/.test(String(q.queryKey[0])) });
  const payout = useMutation({ mutationFn: () => api("tenant/payouts", { method: "POST", body: { amountPaise: Math.round(Number(amount) * 100) } }), onSuccess: () => { setAmount(""); void refresh(); toast.success("Payout requested. Finance will pay it out."); } });
  const payInvoice = useMutation({ mutationFn: (id: string) => api(`tenant/invoices/${id}/pay-from-wallet`, { method: "POST" }), onSuccess: () => { void refresh(); toast.success("The invoice was paid from your wallet."); } });
  const online = useMutation({
    mutationFn: (v: { type: string; targetId?: string }) => payOnline(v),
    onSuccess: (r) => { void refresh(); void qc.invalidateQueries({ queryKey: ["tenant-franchise"] }); r.status === "SUCCEEDED" ? toast.success("Payment received. Thank you.") : toast.info("Your payment is being confirmed. This page updates when it is."); },
    onError: (e) => toast.error(errorText(e)),
  });
  const cancel = useMutation({ mutationFn: () => api("tenant/subscription/cancel", { method: "POST" }), onSuccess: () => { void refresh(); toast.success("Renewal stopped. Your plan ends at the end of this period."); } });
  const w = wallet.data;
  const s = sub.data?.subscription;
  const err = payout.error ?? payInvoice.error ?? cancel.error;

  return (
    <div className="space-y-6">
      <PageHeader title="Wallet & earnings" subtitle="What you have earned, what is payable, and your Raah subscription." />
      {err && <Alert>{errorText(err)}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Stat label="Wallet balance" value={w ? rupees(w.balancePaise) : "-"} hint="Earned money you hold" icon={Wallet} />
        <Stat label="Withdrawable" value={w ? rupees(w.withdrawablePaise ?? w.payableNowPaise) : "-"} hint="What you can request now" icon={Landmark} tone="success" />
        <Stat label="Pending earnings" value={w ? rupees(w.pendingEarningsPaise ?? 0) : "-"} hint="On trips not finished yet" icon={CircleDollarSign} tone="warning" />
        <Stat label="Held for settlement" value={w ? rupees(w.heldPaise ?? 0) : "-"} hint="Earned; payable after the settlement delay" icon={CircleDollarSign} />
        <Stat label="Payouts in progress" value={w ? rupees(w.inFlightPaise ?? 0) : "-"} hint={w ? `${w.openPayouts ?? 0} open` : undefined} icon={Landmark} tone="accent" />
        <Stat label="Paid out" value={w ? rupees(w.paidOutPaise ?? 0) : "-"} hint={summary.data ? `${rupees(summary.data.earnedPaise)} earned in total` : undefined} icon={CircleDollarSign} tone="success" />
      </div>

      <Card className="space-y-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold">Payout bank account</h2>
          {can("settings:write") && <Button variant="secondary" onClick={() => { saveBank.reset(); setBankOpen(true); }}>{bank.data?.current ? "Change" : "Add bank account"}</Button>}
        </div>
        {bank.data?.current ? (
          <KeyValue rows={[["Account holder", bank.data.current.holderName], ["Bank", `${bank.data.current.bankName} · ${bank.data.current.ifsc}`], ["Account number", bank.data.current.accountNumber], ["Status", <Badge key="v" tone={bank.data.current.verified ? "success" : "warning"}>{bank.data.current.verified ? "Verified" : "Waiting for verification"}</Badge>]]} />
        ) : <p className="text-sm text-muted">Add the bank account where your payouts should go. Raah verifies it before the first payout.</p>}
      </Card>
      {bankOpen && (
        <FormDialog open title="Payout bank account" description="Changing this account means Raah must verify it again before your next payout. Requests already made are still paid to the account they were made for." submitLabel="Save" loading={saveBank.isPending} error={saveBank.isError ? errorText(saveBank.error) : undefined} onClose={() => setBankOpen(false)} onSubmit={(v) => saveBank.mutate(v)}
          fields={[{ name: "holder", label: "Account holder name", maxLength: 100 }, { name: "bank", label: "Bank name", maxLength: 100 }, { name: "ifsc", label: "IFSC code", maxLength: 11, placeholder: "HDFC0001234" }, { name: "number", label: "Account number", hint: "9 to 18 digits. Shown only as XXXXXX1234 afterwards.", autoComplete: "off", maxLength: 24 }]} />
      )}

      {can("finance:write") && (
        <Card className="p-5">
          <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => { e.preventDefault(); if ((await confirmDialog(`Request a payout of ₹${amount}?`))) payout.mutate(); }}>
            <Field label="Request a payout (₹)"><Input type="number" min={1} step="1" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Button type="submit" loading={payout.isPending} disabled={!amount || Number(amount) <= 0}>Request payout</Button>
          </form>
        </Card>
      )}

      {me?.features.includes("subscription") && (
      <section className="space-y-3">
        <h2 className="font-bold">Subscription</h2>
        <Card className="space-y-4 p-5">
          {!s ? <p className="text-sm text-muted">No subscription on record.</p> : (
            <>
              <KeyValue rows={[["Plan", s.plan.name], ["Billing", `${statusLabel(s.interval)}${s.waived ? " (fee waived)" : ` · ${rupees(s.pricePaise)} + GST`}`], ["Status", <Badge key="b" tone={s.status === "ACTIVE" || s.status === "TRIALING" ? "success" : "warning"}>{statusLabel(s.status)}</Badge>], ["Current period ends", date(s.currentPeriodEnd)], ["Renewal", s.cancelAtPeriodEnd ? "Will not renew" : "Renews automatically"]]} />
              {can("settings:write") && !s.cancelAtPeriodEnd && <Button variant="secondary" onClick={async () => (await confirmDialog("Stop renewal at the end of this period? Your business is switched off when it ends.")) && cancel.mutate()}>Stop renewal</Button>}
            </>
          )}
          {sub.data && sub.data.invoices.length > 0 && (
            <DataTable rows={sub.data.invoices} rowKey={(i) => i.id} columns={[
              { header: "Invoice", cell: (i) => <span>{i.number}{i.kind !== "SUBSCRIPTION" && <small className="block text-muted">{statusLabel(i.kind)}</small>}</span> },
              { header: "Period", cell: (i) => `${date(i.periodStart)} to ${date(i.periodEnd)}` },
              { header: "Total", cell: (i) => rupees(i.totalPaise) },
              { header: "Status", cell: (i) => <Badge tone={i.status === "PAID" ? "success" : i.status === "VOID" ? "neutral" : "warning"}>{statusLabel(i.status)}</Badge> },
              { header: "", cell: (i) => (i.status === "ISSUED" && can("finance:write") ? <span className="flex gap-2"><Button loading={online.isPending && online.variables?.targetId === i.id} onClick={() => online.mutate({ type: KIND_TYPE[i.kind] ?? (sub.data?.subscription?.status === "PENDING" || sub.data?.subscription?.status === "TRIALING" ? "WHITE_LABEL_SUBSCRIPTION" : "SUBSCRIPTION_RENEWAL"), targetId: i.id })}>Pay online</Button><Button variant="secondary" loading={payInvoice.isPending && payInvoice.variables === i.id} onClick={async () => (await confirmDialog(`Pay ${i.number} (${rupees(i.totalPaise)}) from your wallet?`)) && payInvoice.mutate(i.id)}>Pay from wallet</Button></span> : null) },
            ]} />
          )}
        </Card>
      </section>
      )}

      <section className="space-y-3">
        <h2 className="font-bold">Commissions by booking</h2>
        <DataTable rows={commissions.data?.items} loading={commissions.isLoading} error={commissions.error} rowKey={(c) => c.id} empty="No sales yet" columns={[
          { header: "Booking", cell: (c) => c.bookingRef ?? "-" },
          { header: "Sold for", cell: (c) => rupees(c.sellingPaise) },
          { header: "Commission", cell: (c) => rupees(c.commissionPaise) },
          { header: "Your markup", cell: (c) => rupees(c.markupPaise - c.markupSharePaise) },
          { header: "You earn", cell: (c) => <strong>{rupees(c.earningPaise)}</strong> },
          { header: "Cancellations", cell: (c) => (c.adjustmentPaise ? <span className="text-danger">{rupees(c.adjustmentPaise)}</span> : "-") },
          { header: "Status", cell: (c) => <Badge tone={c.status === "EARNED" ? "success" : c.status === "REVERSED" ? "danger" : "warning"}>{statusLabel(c.lifecycle ?? c.status)}</Badge> },
        ]} />
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">Payouts</h2>
        <DataTable rows={payouts.data?.items} loading={payouts.isLoading} error={payouts.error} rowKey={(p) => p.id} empty="No payouts yet" columns={[
          { header: "Requested", cell: (p) => date(p.createdAt) },
          { header: "Amount", cell: (p) => rupees(p.amountPaise) },
          { header: "Status", cell: (p) => <Badge tone={p.status === "PAID" ? "success" : p.status === "REJECTED" || p.status === "FAILED" ? "danger" : "warning"}>{statusLabel(p.status)}</Badge> },
          { header: "Details", cell: (p) => p.bankRef ?? p.note ?? "-" },
          { header: "", cell: (p) => p.status === "REQUESTED" && can("finance:write") && <Button variant="secondary" loading={cancelPayout.isPending && cancelPayout.variables === p.id} onClick={async () => (await confirmDialog({ title: "Withdraw this request?", message: "The money returns to your wallet.", confirmLabel: "Withdraw" })) && cancelPayout.mutate(p.id)}>Withdraw</Button> },
        ]} />
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">Wallet history</h2>
        <DataTable rows={ledger.data?.items} loading={ledger.isLoading} error={ledger.error} rowKey={(e) => e.id} empty="Nothing yet" columns={[
          { header: "Date", cell: (e) => date(e.createdAt) },
          { header: "Type", cell: (e) => statusLabel(e.type) },
          { header: "Note", cell: (e) => e.note ?? "-" },
          { header: "Amount", cell: (e) => <span className={e.amountPaise < 0 ? "text-danger" : "text-success"}>{rupees(e.amountPaise)}</span> },
          { header: "Balance", cell: (e) => rupees(e.balanceAfter) },
        ]} />
        {ledger.data && <Pager page={page} pageSize={ledger.data.pageSize} total={ledger.data.total} onPage={setPage} />}
      </section>
    </div>
  );
}
