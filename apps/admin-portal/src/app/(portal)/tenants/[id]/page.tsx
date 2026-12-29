"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { DataTable, KeyValue, PageHeader, Stat } from "@/components/ui/data";
import { Alert, BackLink, Badge, Button, Card, Field, Input, Select, Skeleton } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import { TYPE_LABEL } from "@/lib/tenant";
import { confirmDialog } from "@/components/ui/confirm";
import { AgreementsPanel } from "@/components/agreements/agreements-panel";
import { BankAccountPanel } from "@/components/finance/bank-verify";
import { SubscriptionLifecycle } from "@/components/subscription/lifecycle";
import { FranchisePanel } from "@/components/franchise/franchise-panel";

import { toast } from "@/components/ui/toast";
interface Tenant { id: string; name: string; slug: string; type: string; status: string }
interface Plan { code: string; name: string; active: boolean; entitlements: { services?: string[] } }
interface SubView { subscription: { status: string; interval: string; pricePaise: number; waived: boolean; trialEndsAt: string | null; currentPeriodEnd: string; cancelAtPeriodEnd: boolean; plan: { name: string } } | null; invoices: Array<{ id: string; number: string; status: string; totalPaise: number; periodStart: string; periodEnd: string }> }
interface Terms { commissionBps: number; markupShareBps: number; maxMarkupBps: number; payoutDelayDays: number; serviceCommissionBps: Record<string, number> }
interface Stats { leads: Record<string, number>; customers: number; activeMembers: number; bookings: Record<string, { count: number; totalPaise: number }> }

const FEATURE_LABEL: Record<string, string> = { leads: "Leads", customers: "Customers", quotations: "Quotations", bookings: "Bookings", earnings: "Wallet and earnings", payouts: "Payouts", team: "Team", branches: "Branches", branding: "Branding", domains: "Domains", subscription: "Subscription", commissions: "Commission reports" };
const SERVICES = ["PACKAGE", "EXPERIENCE", "CRUISE"];

export default function TenantPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const router = useRouter();
  const { can } = useSession();
  const tenant = useQuery({ queryKey: ["tenant", id], queryFn: () => api<Tenant>(`admin/tenants/${id}`) });
  const stats = useQuery({ queryKey: ["tenant-stats", id], queryFn: () => api<Stats>(`admin/tenants/${id}/stats`) });
  const sub = useQuery({ queryKey: ["tenant-sub", id], queryFn: () => api<SubView>(`admin/tenants/${id}/subscription`) });
  const plans = useQuery({ queryKey: ["subscription-plans"], queryFn: () => api<Plan[]>("admin/subscription-plans") });
  const terms = useQuery({ queryKey: ["tenant-terms", id], queryFn: () => api<Terms>(`admin/tenants/${id}/terms`) });
  const features = useQuery({ queryKey: ["tenant-features", id], queryFn: () => api<{ type: string; features: string[]; overrides: Record<string, boolean> }>(`admin/tenants/${id}/features`) });
  const setFeature = useMutation({
    mutationFn: (v: { feature: string; enabled: boolean | null }) => api(`admin/tenants/${id}/features`, { method: "PUT", body: v }),
    onSuccess: (_r, v) => { void qc.invalidateQueries({ queryKey: ["tenant-features", id] }); toast.success(`${FEATURE_LABEL[v.feature] ?? v.feature} is ${v.enabled === null ? "back to the default" : v.enabled ? "on" : "off"} for this business.`); },
    onError: (e) => toast.error(errorText(e)),
  });
  const refresh = () => qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("tenant") && q.queryKey[1] === id });

  const [a, setA] = useState({ planCode: "", interval: "MONTHLY" });
  const assign = useMutation({ mutationFn: () => api(`admin/tenants/${id}/subscription`, { method: "POST", body: { planCode: a.planCode, interval: a.interval } }), onSuccess: () => { void refresh(); toast.success("The plan was assigned."); } });
  const [ref, setRef] = useState("");
  const payInvoice = useMutation({ mutationFn: (invoiceId: string) => api(`admin/tenant-invoices/${invoiceId}/pay`, { method: "POST", body: { method: "BANK_TRANSFER", reference: ref.trim() } }), onSuccess: () => { setRef(""); void refresh(); toast.success("Payment recorded. The invoice is marked paid."); } });

  const [t, setT] = useState<{ commission: string; share: string; max: string; delay: string; svc: Record<string, string> }>();
  const form = t ?? (terms.data ? { commission: String(terms.data.commissionBps / 100), share: String(terms.data.markupShareBps / 100), max: String(terms.data.maxMarkupBps / 100), delay: String(terms.data.payoutDelayDays), svc: Object.fromEntries(SERVICES.map((s) => [s, terms.data.serviceCommissionBps[s] !== undefined ? String(terms.data.serviceCommissionBps[s]! / 100) : ""])) } : undefined);
  const saveTerms = useMutation({
    mutationFn: () => api(`admin/tenants/${id}/terms`, { method: "PUT", body: { commissionBps: 0, markupShareBps: Math.round(Number(form!.share) * 100), maxMarkupBps: Math.round(Number(form!.max) * 100), payoutDelayDays: Number(form!.delay), serviceCommissionBps: {} } }),
    onSuccess: () => { setT(undefined); void refresh(); toast.success("Commercial terms saved."); },
  });

  const err = assign.error ?? payInvoice.error ?? saveTerms.error;

  /** Saves whatever was filled in on this page (the chosen plan, edited terms), then goes back to the Businesses list. */
  const [saving, setSaving] = useState(false);
  async function saveAll() {
    setSaving(true);
    try {
      const canAssign = can("ADMIN") && (!sub.data?.subscription || ["PENDING", "CANCELLED"].includes(sub.data.subscription.status));
      if (canAssign && a.planCode) await assign.mutateAsync();
      if (t && can("ADMIN")) await saveTerms.mutateAsync();
      toast.success("Saved.");
      router.push("/tenants");
    } catch (e) {
      toast.error(errorText(e));
      setSaving(false);
    }
  }

  if (!tenant.data) return <Skeleton className="h-64" />;
  const s = sub.data?.subscription;
  const b = stats.data;
  const bookings = b ? Object.values(b.bookings).reduce((n, x) => n + x.count, 0) : 0;
  const volume = b ? Object.values(b.bookings).reduce((n, x) => n + x.totalPaise, 0) : 0;

  return (
    <div className="space-y-6">
      <BackLink href="/tenants">Businesses</BackLink>
      <PageHeader title={tenant.data.name} subtitle={`${TYPE_LABEL[tenant.data.type]} · ${tenant.data.slug}`}><Badge tone={tenant.data.status === "ACTIVE" ? "success" : "warning"}>{statusLabel(tenant.data.status)}</Badge></PageHeader>
      {err && <Alert>{errorText(err)}</Alert>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Team members" value={b?.activeMembers ?? "-"} />
        <Stat label="Customers" value={b?.customers ?? "-"} />
        <Stat label="Bookings" value={b ? bookings : "-"} hint={b ? `${rupees(volume)} booked` : undefined} />
      </div>

      {tenant.data.type === "FRANCHISE" && <FranchisePanel tenantId={id} />}

      {tenant.data.type === "LEAD_BASED" ? (
        <Card className="p-5"><h2 className="font-bold">Subscription</h2><p className="mt-1 text-sm text-muted">A lead-based partner has no subscription or joining fee. It earns the markup it adds to Raah&apos;s price.</p></Card>
      ) : (
      <Card className="space-y-4 p-5">
        <h2 className="font-bold">Subscription</h2>
        {s ? <KeyValue rows={[["Plan", s.plan.name], ["Travel services", (() => { const sv = plans.data?.find((p) => p.name === s.plan.name)?.entitlements.services; return sv?.length ? sv.map(statusLabel).join(", ") : "All services"; })()], ["Billing", `${statusLabel(s.interval)} · ${s.waived ? "waived" : rupees(s.pricePaise)}`], ["Status", <Badge key="b" tone={["ACTIVE", "TRIALING"].includes(s.status) ? "success" : "warning"}>{statusLabel(s.status)}</Badge>], ["Period ends", date(s.currentPeriodEnd)], ...(s.trialEndsAt ? [["Trial ends", date(s.trialEndsAt)] as [string, string]] : [])]} /> : <p className="text-sm text-muted">No subscription yet. A business cannot be activated without one.</p>}
        {sub.data && sub.data.invoices.length > 0 && (
          <>
            <DataTable rows={sub.data.invoices} rowKey={(i) => i.id} columns={[
              { header: "Invoice", cell: (i) => i.number }, { header: "Period", cell: (i) => `${date(i.periodStart)} to ${date(i.periodEnd)}` }, { header: "Total", cell: (i) => rupees(i.totalPaise) },
              { header: "Status", cell: (i) => <Badge tone={i.status === "PAID" ? "success" : "warning"}>{statusLabel(i.status)}</Badge> },
              { header: "", cell: (i) => i.status === "ISSUED" && <Button variant="secondary" disabled={!ref.trim()} loading={payInvoice.isPending && payInvoice.variables === i.id} onClick={async () => (await confirmDialog(`Record bank payment ${ref} for ${i.number}?`)) && payInvoice.mutate(i.id)}>Record payment</Button> },
            ]} />
            <Field label="Bank reference for recording a payment"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / transaction id" /></Field>
          </>
        )}
        <SubscriptionLifecycle tenantId={id} />
        {can("ADMIN") && (!s || ["PENDING", "CANCELLED"].includes(s.status)) && (
          <form className="grid gap-3 border-t border-border pt-4 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); assign.mutate(); }}>
            <Field label="Plan"><Select required value={a.planCode} onChange={(e) => setA({ ...a, planCode: e.target.value })}><option value="">Choose</option>{plans.data?.filter((p) => p.active).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</Select></Field>
            <Field label="Billing"><Select value={a.interval} onChange={(e) => setA({ ...a, interval: e.target.value })}><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="ANNUAL">Annual</option></Select></Field>
            <div className="flex items-end"><Button type="submit" loading={assign.isPending}>Assign plan</Button></div>
          </form>
        )}
      </Card>
      )}

      <AgreementsPanel tenantId={id} />

      <BankAccountPanel tenantId={id} />

      <Card className="space-y-4 p-5">
        <h2 className="font-bold">Commercial terms</h2>
        <p className="text-sm text-muted">Businesses pay a subscription, so Raah pays no commission on its own price. Markup share is the part of the business&apos;s own markup that Raah keeps; max markup caps what the business may add.</p>
        {form && (
          <form className="grid gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); saveTerms.mutate(); }}>
            {tenant.data.type !== "LEAD_BASED" && (
              <>
            <Field label="Markup share (%)"><Input type="number" step="0.01" min={0} max={100} value={form.share} onChange={(e) => setT({ ...form, share: e.target.value })} disabled={!can("ADMIN")} /></Field>
              </>
            )}
            <Field label={tenant.data.type === "LEAD_BASED" ? "Largest markup if no limit is set (%)" : "Max markup (%)"}><Input type="number" step="0.01" min={0} max={100} value={form.max} onChange={(e) => setT({ ...form, max: e.target.value })} disabled={!can("ADMIN")} /></Field>
            <Field label="Payout delay (days)"><Input type="number" min={0} max={90} value={form.delay} onChange={(e) => setT({ ...form, delay: e.target.value })} disabled={!can("ADMIN")} /></Field>
            {can("ADMIN") && <div className="flex items-end"><Button type="submit" loading={saveTerms.isPending} disabled={!t}>Save terms</Button></div>}
          </form>
        )}
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-bold">Portal screens</h2>
        <p className="text-sm text-muted">Which screens this business sees in its own portal (travel services come from its plan, above). Each model has defaults; switch one on or off here for just this business.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {Object.keys(FEATURE_LABEL).map((k) => {
            const on = features.data?.features.includes(k) ?? false;
            const overridden = features.data?.overrides[k] !== undefined;
            return (
              <label key={k} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                <span>{FEATURE_LABEL[k]}{overridden && <small className="block text-xs text-warning">Changed from the default</small>}</span>
                <span className="flex items-center gap-2">
                  {overridden && can("ADMIN") && <button type="button" className="text-xs text-primary hover:underline" onClick={() => setFeature.mutate({ feature: k, enabled: null })}>Reset</button>}
                  <input type="checkbox" checked={on} disabled={!can("ADMIN") || !features.data} onChange={(e) => setFeature.mutate({ feature: k, enabled: e.target.checked })} aria-label={FEATURE_LABEL[k]} />
                </span>
              </label>
            );
          })}
        </div>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => router.push("/tenants")} disabled={saving}>Back to businesses</Button>
        {can("ADMIN") && <Button loading={saving} onClick={() => void saveAll()}>Save</Button>}
      </div>
    </div>
  );
}