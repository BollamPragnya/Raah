"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { confirmDialog } from "@/components/ui/confirm";
import { DataTable } from "@/components/ui/data";
import { FormDialog } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Alert, Badge, Button } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { dateTime, rupees, statusLabel } from "@/lib/format";
import { useState } from "react";

interface Plan { code: string; name: string; active: boolean }
interface View {
  subscription: { status: string; interval: string; planId: string; cancelAtPeriodEnd: boolean; setupFeePaise: number; plan: { code: string; name: string } } | null;
  pendingChange: { plan: { code: string; name: string } | null; interval: string | null; mode: string; invoiceId: string | null } | null;
  events: Array<{ id: string; kind: string; fromPlan: string | null; toPlan: string | null; createdAt: string; detail: Record<string, unknown> }>;
  payments: Array<{ id: string; type: string; direction: string; method: string; status: string; amountPaise: number; reference: string | null; createdAt: string }>;
}

/** Plan changes, the pending change, lifecycle history and payment history of one business's subscription. */
export function SubscriptionLifecycle({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["tenant-sub-life", tenantId], queryFn: () => api<View>(`admin/tenants/${tenantId}/subscription`) });
  const plans = useQuery({ queryKey: ["subscription-plans"], queryFn: () => api<Plan[]>("admin/subscription-plans") });
  const done = (m: string) => { setOpen(false); void qc.invalidateQueries({ predicate: (k) => String(k.queryKey[0]).startsWith("tenant") }); toast.success(m); };
  const change = useMutation({ mutationFn: (v: Record<string, string>) => api(`admin/tenants/${tenantId}/subscription/change`, { method: "POST", body: { planCode: v.planCode, interval: v.interval } }), onSuccess: () => done("Plan change recorded.") });
  const v = q.data;
  const sub = v?.subscription;
  if (!sub) return null;
  const live = ["ACTIVE", "TRIALING"].includes(sub.status);

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Plan changes and history</h3>
        {can("ADMIN") && live && !v.pendingChange && <Button variant="secondary" onClick={() => setOpen(true)}>Change plan</Button>}
      </div>
      {v.pendingChange && (
        <Alert tone="warning">
          {v.pendingChange.mode === "ON_PAYMENT" ? "Upgrade to" : "Change at renewal to"} <b>{v.pendingChange.plan?.name}</b> is waiting{v.pendingChange.mode === "ON_PAYMENT" ? " for its invoice to be paid." : "."}{" "}
          {can("ADMIN") && <button className="font-semibold underline" onClick={async () => { if (await confirmDialog({ title: "Withdraw the waiting change?", message: "The business stays on its current plan. Any unpaid invoice for the change is voided.", confirmLabel: "Withdraw" })) { try { await api(`admin/tenants/${tenantId}/subscription/change/cancel`, { method: "POST" }); done("Change withdrawn."); } catch (e) { toast.error(errorText(e)); } } }}>Withdraw</button>}
        </Alert>
      )}
      <DataTable rows={v.events} rowKey={(e) => e.id} empty="No history yet" columns={[
        { header: "When", cell: (e) => dateTime(e.createdAt) }, { header: "Event", cell: (e) => statusLabel(e.kind) },
        { header: "Plan", cell: (e) => [e.fromPlan, e.toPlan].filter(Boolean).join(" → ") || "-" },
        { header: "Detail", cell: (e) => <span className="text-xs text-muted">{Object.entries(e.detail).map(([k, x]) => `${k}: ${String(x)}`).join(" · ")}</span> },
      ]} />
      {v.payments.length > 0 && (
        <DataTable rows={v.payments} rowKey={(p) => p.id} columns={[
          { header: "Paid", cell: (p) => dateTime(p.createdAt) }, { header: "For", cell: (p) => statusLabel(p.type) }, { header: "Amount", cell: (p) => `${p.direction === "OUT" ? "-" : ""}${rupees(p.amountPaise)}` },
          { header: "Method", cell: (p) => statusLabel(p.method) }, { header: "Status", cell: (p) => <Badge tone={p.status === "SUCCEEDED" ? "success" : p.status === "FAILED" ? "danger" : "neutral"}>{statusLabel(p.status)}</Badge> }, { header: "Reference", cell: (p) => p.reference ?? "" },
        ]} />
      )}
      {open && (
        <FormDialog open title="Change plan" description="A dearer plan starts once the price difference for the rest of the period is paid. A cheaper plan, or a new billing interval, starts at the next renewal."
          submitLabel="Change plan" loading={change.isPending} error={change.error ? errorText(change.error) : undefined} onClose={() => setOpen(false)} onSubmit={(x) => change.mutate(x)}
          fields={[{ name: "planCode", label: "New plan", type: "select", options: (plans.data ?? []).filter((p) => p.active).map((p) => ({ value: p.code, label: p.name })) }, { name: "interval", label: "Billing", type: "select", initial: sub.interval, options: [{ value: "MONTHLY", label: "Monthly" }, { value: "QUARTERLY", label: "Quarterly" }, { value: "ANNUAL", label: "Annual" }] }]} />
      )}
    </div>
  );
}
