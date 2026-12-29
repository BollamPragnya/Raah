"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CreditCard, Layers, Receipt, ShieldCheck } from "lucide-react";
import { DataTable, PageHeader, Stat } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Skeleton } from "@/components/ui/kit";
import { toast } from "@/components/ui/toast";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import { payOnline } from "@/lib/pay-online";

interface Invoice { id: string; number: string; kind: string; status: string; totalPaise: number; periodStart: string; periodEnd: string; issuedAt: string; paidAt: string | null }
interface SubInfo {
  subscription: { status: string; interval: string; pricePaise: number; waived: boolean; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; plan: { name: string } } | null;
}
const PER: Record<string, string> = { MONTHLY: "month", QUARTERLY: "quarter", ANNUAL: "year" };
const PLAN_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = { ACTIVE: "success", TRIALING: "success", PENDING: "warning", PAST_DUE: "danger", SUSPENDED: "danger", CANCELLED: "neutral" };
interface Franchise {
  profile: { stage: string };
  installments: Array<{ id: string; seq: number; amountPaise: number; dueDate: string; status: string }>;
  deposit: { requiredPaise: number; heldPaise: number };
}

const KIND: Record<string, string> = { SETUP_FEE: "Onboarding fee", SUBSCRIPTION: "Subscription", PLAN_CHANGE: "Plan change", ADDITIONAL_SERVICE: "Additional service", JOINING_FEE: "Joining fee", DEPOSIT_RECEIPT: "Deposit receipt" };
const INVOICE_TYPE: Record<string, string> = { SETUP_FEE: "WHITE_LABEL_SETUP_FEE", PLAN_CHANGE: "WHITE_LABEL_SUBSCRIPTION", ADDITIONAL_SERVICE: "ADDITIONAL_SERVICE_FEE" };

/** What the business owes Raah, with online payment. For a business not yet live this is the only page open. */
export default function BillsPage() {
  const qc = useQueryClient();
  const { active, can, locked } = useTenantSession();
  const on = Boolean(active);
  const invoices = useQuery({ queryKey: ["tenant-invoices", active?.id], enabled: on, queryFn: () => api<{ items: Invoice[] }>("tenant/invoices") });
  const sub = useQuery({ queryKey: ["tenant-subscription", active?.id], enabled: on, queryFn: () => api<SubInfo>("tenant/subscription") });
  const franchise = useQuery({ queryKey: ["tenant-franchise", active?.id], enabled: on && active?.type === "FRANCHISE", queryFn: () => api<Franchise>("tenant/franchise") });

  const pay = useMutation({
    mutationFn: (v: { type: string; targetId?: string }) => payOnline(v),
    onSuccess: (r) => {
      void qc.invalidateQueries({ predicate: (q) => /^tenant-(invoices|subscription|franchise|memberships|me)/.test(String(q.queryKey[0])) });
      if (r.status === "SUCCEEDED") toast.success("Payment received. Thank you.");
      else toast.info("Your payment is being confirmed. This page updates when it is.");
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const plan = sub.data?.subscription ?? null;
  const first = sub.data?.subscription?.status === "PENDING" || sub.data?.subscription?.status === "TRIALING";
  const typeFor = (i: Invoice) => INVOICE_TYPE[i.kind] ?? (first ? "WHITE_LABEL_SUBSCRIPTION" : "SUBSCRIPTION_RENEWAL");
  const canPay = can("finance:write");

  const rows = invoices.data?.items;
  const due = (rows ?? []).filter((i) => i.status === "ISSUED");
  const dueInstallments = (franchise.data?.installments ?? []).filter((i) => i.status === "PENDING");
  const depositOwed = franchise.data ? Math.max(0, franchise.data.deposit.requiredPaise - franchise.data.deposit.heldPaise) : 0;
  const totalDue = due.reduce((n, i) => n + i.totalPaise, 0) + dueInstallments.reduce((n, i) => n + i.amountPaise, 0) + depositOwed;
  const nothingDue = rows && !due.length && !dueInstallments.length && depositOwed === 0;

  if (!on) return <Skeleton className="h-64" />;
  return (
    <div className="space-y-6">
      <PageHeader title="Bills" subtitle="What you owe Raah, and what you have paid." />

      {locked && (
        <Card className="flex items-start gap-4 p-5">
          <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${nothingDue ? "bg-success-soft text-success" : "bg-primary-soft text-primary-ink"}`}>{nothingDue ? <CheckCircle2 className="size-5" aria-hidden /> : <CreditCard className="size-5" aria-hidden />}</span>
          <div className="min-w-0">
            <h2 className="font-bold">{nothingDue ? "All paid. Opening your business…" : "One step to go live"}</h2>
            <p className="mt-1 text-sm text-muted">
              {nothingDue
                ? "Your payment is in. Your business switches on by itself, so there is nothing else to do. This page updates in a few seconds."
                : "Pay the bills below and your business opens automatically. You do not need to wait for anyone to activate it."}
            </p>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><ShieldCheck className="size-3.5" aria-hidden />Payments are processed securely by our payment partner.</p>
          </div>
        </Card>
      )}

      {!canPay && due.length > 0 && <Alert tone="warning">Only the owner or a finance manager can pay. Ask one of them to sign in and pay these bills.</Alert>}

      {plan && (
        <Card className="flex flex-wrap items-center gap-4 p-5">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-ink"><Layers className="size-6" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Your plan</p>
            <p className="flex flex-wrap items-center gap-2.5 text-xl font-extrabold tracking-tight">{plan.plan.name}<Badge tone={PLAN_TONE[plan.status] ?? "neutral"}>{plan.status === "PENDING" ? "Awaiting payment" : statusLabel(plan.status)}</Badge></p>
          </div>
          <div className="text-sm sm:text-right">
            <p className="font-semibold">{plan.waived ? "Included at no charge" : `${rupees(plan.pricePaise)} per ${PER[plan.interval] ?? plan.interval.toLowerCase()}`}</p>
            {plan.currentPeriodEnd && <p className="text-muted">{plan.cancelAtPeriodEnd ? "Ends" : "Renews"} on {date(plan.currentPeriodEnd)}</p>}
          </div>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Due now" value={rows ? rupees(totalDue) : "-"} hint={rows ? `${due.length + dueInstallments.length + (depositOwed > 0 ? 1 : 0)} to pay` : undefined} icon={Receipt} tone={totalDue > 0 ? "warning" : "success"} />
        <Stat label="Paid" value={rows ? rupees(rows.filter((i) => i.status === "PAID").reduce((n, i) => n + i.totalPaise, 0)) : "-"} hint={rows ? `${rows.filter((i) => i.status === "PAID").length} invoices` : undefined} icon={CheckCircle2} tone="success" />
        <Stat label="Invoices" value={rows?.length ?? "-"} icon={Receipt} />
      </div>

      {(dueInstallments.length > 0 || depositOwed > 0) && (
        <Card className="space-y-3 p-5">
          <h2 className="font-bold">Franchise fees</h2>
          <DataTable rows={[...dueInstallments.map((i) => ({ key: i.id, label: `Joining fee, payment ${i.seq}`, due: date(i.dueDate), amountPaise: i.amountPaise, req: { type: "FRANCHISE_JOINING_FEE", targetId: i.id } })), ...(depositOwed > 0 ? [{ key: "deposit", label: "Refundable security deposit", due: "-", amountPaise: depositOwed, req: { type: "FRANCHISE_SECURITY_DEPOSIT" } as { type: string; targetId?: string } }] : [])]} rowKey={(r) => r.key} columns={[
            { header: "For", cell: (r) => <span className="font-medium">{r.label}</span> },
            { header: "Due", cell: (r) => r.due },
            { header: "Amount", cell: (r) => rupees(r.amountPaise) },
            { header: "", keepLabels: true, cell: (r) => canPay && <Button loading={pay.isPending && pay.variables?.targetId === r.req.targetId && pay.variables?.type === r.req.type} onClick={() => pay.mutate(r.req)}>Pay online</Button> },
          ]} />
        </Card>
      )}

      <Card className="space-y-3 p-5">
        <h2 className="font-bold">Invoices</h2>
        <DataTable rows={rows} loading={invoices.isLoading} error={invoices.error} rowKey={(i) => i.id} empty="No invoices yet" columns={[
          { header: "Invoice", cell: (i) => <span className="font-medium">{i.number}</span> },
          { header: "For", cell: (i) => KIND[i.kind] ?? statusLabel(i.kind) },
          { header: "Period", cell: (i) => (i.periodStart === i.periodEnd ? date(i.periodStart) : `${date(i.periodStart)} to ${date(i.periodEnd)}`) },
          { header: "Total", cell: (i) => rupees(i.totalPaise) },
          { header: "Status", cell: (i) => <Badge tone={i.status === "PAID" ? "success" : i.status === "ISSUED" ? "warning" : "neutral"}>{i.status === "ISSUED" ? "Unpaid" : statusLabel(i.status)}</Badge> },
          { header: "", keepLabels: true, cell: (i) => i.status === "ISSUED" && canPay && <Button loading={pay.isPending && pay.variables?.targetId === i.id} onClick={() => pay.mutate({ type: typeFor(i), targetId: i.id })}>Pay online</Button> },
        ]} />
      </Card>
    </div>
  );
}
