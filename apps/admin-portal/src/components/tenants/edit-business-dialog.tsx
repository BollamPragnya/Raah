"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Alert, Badge, Button, Field, Input, Select, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import { TYPE_LABEL } from "@/lib/tenant";

interface TenantFull { id: string; name: string; slug: string; type: string; status: string; owner: { name: string; email: string; status: string } | null }
interface Plan { code: string; name: string; active: boolean }
interface Template { id: string; kind: string; name: string; version: number; status: string }
interface Terms { commissionBps: number; markupShareBps: number; maxMarkupBps: number; payoutDelayDays: number; serviceCommissionBps: Record<string, number> }
interface SubView { subscription: { status: string; interval: string; plan: { name: string } } | null }
interface Agreement { id: string; title: string; version: string; status: string }

const pct = (bps: number) => String(bps / 100);

/**
 * "Edit business": everything that was filled in when the business was added, in one place: name and handle, the
 * owner, plan, commercial terms and agreement. Only what was changed is saved.
 */
export function EditBusinessDialog({ tenantId, onClose, onSaved }: { tenantId: string; onClose: () => void; onSaved: (name: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (typeof d.showModal === "function" && !d.open) d.showModal();
    else d.setAttribute("open", "");
  }, []);

  const tenant = useQuery({ queryKey: ["tenant", tenantId], queryFn: () => api<TenantFull>(`admin/tenants/${tenantId}`) });
  const sub = useQuery({ queryKey: ["tenant-sub", tenantId], queryFn: () => api<SubView>(`admin/tenants/${tenantId}/subscription`) });
  const terms = useQuery({ queryKey: ["tenant-terms", tenantId], queryFn: () => api<Terms>(`admin/tenants/${tenantId}/terms`) });
  const agreements = useQuery({ queryKey: ["tenant-agreements-admin", tenantId], queryFn: () => api<{ items: Agreement[] }>(`admin/tenants/${tenantId}/agreements`) });
  const plans = useQuery({ queryKey: ["subscription-plans"], queryFn: () => api<Plan[]>("admin/subscription-plans") });
  const templates = useQuery({ queryKey: ["agreement-templates"], queryFn: () => api<{ items: Template[] }>("admin/agreement-templates") });

  const ready = !!tenant.data && !!terms.data && !!sub.data && !!agreements.data;
  const [edit, setEdit] = useState<Partial<{ name: string; slug: string; planCode: string; interval: string; share: string; max: string; delay: string; templateId: string }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const t = tenant.data;
  const lead = t?.type === "LEAD_BASED";
  const s = sub.data?.subscription;
  const canPickPlan = !lead && (!s || ["PENDING", "CANCELLED"].includes(s.status));
  const current = agreements.data?.items.find((a) => ["PENDING", "ACCEPTED"].includes(a.status));
  const published = (templates.data?.items ?? []).filter((x) => x.status === "PUBLISHED" && t && (x.kind === t.type || x.kind === "GENERAL"));
  const v = {
    name: edit.name ?? t?.name ?? "", slug: edit.slug ?? t?.slug ?? "",
    interval: edit.interval ?? "MONTHLY", planCode: edit.planCode ?? "", templateId: edit.templateId ?? "",
    share: edit.share ?? (terms.data ? pct(terms.data.markupShareBps) : ""), max: edit.max ?? (terms.data ? pct(terms.data.maxMarkupBps) : ""), delay: edit.delay ?? (terms.data ? String(terms.data.payoutDelayDays) : ""),
  };
  const set = (k: keyof typeof edit) => (e: { target: { value: string } }) => setEdit((x) => ({ ...x, [k]: e.target.value }));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!t || !terms.data) return;
    setBusy(true);
    setError(undefined);
    try {
      if (edit.name !== undefined || edit.slug !== undefined) await api(`admin/tenants/${t.id}`, { method: "PUT", body: { name: v.name.trim(), slug: t.status === "PENDING" && v.slug !== t.slug ? v.slug.trim().toLowerCase() : undefined } });
      if (canPickPlan && v.planCode) await api(`admin/tenants/${t.id}/subscription`, { method: "POST", body: { planCode: v.planCode, interval: v.interval } });
      if (edit.share !== undefined || edit.max !== undefined || edit.delay !== undefined) {
        await api(`admin/tenants/${t.id}/terms`, { method: "PUT", body: { commissionBps: 0, markupShareBps: lead ? terms.data.markupShareBps : Math.round(Number(v.share) * 100), maxMarkupBps: Math.round(Number(v.max) * 100), payoutDelayDays: Number(v.delay), serviceCommissionBps: terms.data.serviceCommissionBps } });
      }
      if (v.templateId) await api(`admin/tenants/${t.id}/agreements`, { method: "POST", body: { templateId: v.templateId } });
      onSaved(v.name.trim() || t.name);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const row = (k: string, val: React.ReactNode) => <li className="flex justify-between gap-4 px-3 py-2"><span className="text-muted">{k}</span><span className="text-right font-medium">{val}</span></li>;

  return (
    <dialog ref={ref} aria-labelledby="edit-biz-title" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} className="m-auto h-[min(46rem,calc(100vh-2rem))] w-[min(52rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-surface p-0 text-foreground shadow-lift backdrop:bg-foreground/40">
      <form onSubmit={save} className="flex h-full flex-col gap-4 p-6">
        <div className="flex shrink-0 items-start justify-between gap-4">
          <div>
            <h2 id="edit-biz-title" className="text-lg font-bold">Edit {t?.name ?? "business"}</h2>
            <p className="mt-1 text-sm text-muted">Everything entered when the business was added. Only what you change is saved.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} disabled={busy} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 disabled:opacity-50"><X className="size-5" aria-hidden /></button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
          {!ready ? <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div> : t && (
            <>
              <section className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Business</p>
                <ul className="divide-y divide-border rounded-xl border border-border text-sm">{row("Type", TYPE_LABEL[t.type] ?? t.type)}{row("Status", <Badge tone={t.status === "ACTIVE" ? "success" : "warning"}>{statusLabel(t.status)}</Badge>)}</ul>
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <Field label="Business name" required><Input required minLength={2} maxLength={120} value={v.name} onChange={set("name")} /></Field>
                  <Field label="Handle" hint={t.status === "PENDING" ? "Lower-case letters, digits and hyphens. Also the web address." : "Fixed once the business is activated."}><Input value={v.slug} minLength={3} maxLength={40} disabled={t.status !== "PENDING"} onChange={set("slug")} /></Field>
                </div>
              </section>

              <section className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Owner</p>
                {t.owner ? <ul className="divide-y divide-border rounded-xl border border-border text-sm">{row("Name", t.owner.name)}{row("Email", t.owner.email)}{row("Invitation", t.owner.status === "ACCEPTED" ? "Accepted (password set)" : "Sent, waiting for the owner")}</ul> : <Alert tone="warning">This business has no owner yet. Use <b>Add owner</b> in the list.</Alert>}
              </section>

              {!lead && (
                <section className="space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted">Plan</p>
                  {s && <ul className="divide-y divide-border rounded-xl border border-border text-sm">{row("Current plan", s.plan.name)}{row("Billing", statusLabel(s.interval))}{row("Status", statusLabel(s.status))}</ul>}
                  {canPickPlan ? (
                    <div className="grid items-end gap-4 sm:grid-cols-2">
                      <Field label="Subscription plan"><Select value={v.planCode} onChange={set("planCode")}><option value="">{s ? "Keep as is" : "Choose a plan"}</option>{plans.data?.filter((p) => p.active).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</Select></Field>
                      <Field label="Billing"><Select value={v.interval} onChange={set("interval")}><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="ANNUAL">Annual</option></Select></Field>
                    </div>
                  ) : <p className="text-sm text-muted">To change an active subscription, use upgrade, downgrade or cancel on the <Link href={`/tenants/${t.id}`} className="text-primary hover:underline">business page</Link>.</p>}
                </section>
              )}

              <section className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Commercial terms</p>
                <div className="grid items-end gap-4 sm:grid-cols-3">
                  {!lead && <Field label="Markup share (%)"><Input type="number" step="0.01" min={0} max={100} value={v.share} onChange={set("share")} /></Field>}
                  <Field label={lead ? "Largest markup if no limit is set (%)" : "Max markup (%)"}><Input type="number" step="0.01" min={0} max={100} value={v.max} onChange={set("max")} /></Field>
                  <Field label="Payout delay (days)"><Input type="number" min={0} max={90} value={v.delay} onChange={set("delay")} /></Field>
                </div>
              </section>

              <section className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Agreement</p>
                {current && <ul className="divide-y divide-border rounded-xl border border-border text-sm">{row("Agreement", `${current.title} (${current.version})`)}{row("Status", <Badge tone={current.status === "ACCEPTED" ? "success" : "warning"}>{current.status === "PENDING" ? "Waiting for acceptance" : "Accepted"}</Badge>)}</ul>}
                {current?.status === "ACCEPTED" ? null : (
                  <Field label={current ? "Replace with another template" : "Attach an agreement template"} hint={published.length ? undefined : "No published template for this business type. Publish one under Agreements."}>
                    <Select value={v.templateId} onChange={set("templateId")}><option value="">{current ? "Keep as is" : "Attach later"}</option>{published.map((x) => <option key={x.id} value={x.id}>{x.name} (v{x.version})</option>)}</Select>
                  </Field>
                )}
              </section>

              <p className="text-sm text-muted">Services, team, bookings and the rest are on the <Link href={`/tenants/${t.id}`} className="text-primary hover:underline">full business page</Link>.</p>
            </>
          )}
          {(tenant.isError || terms.isError) && <Alert>{errorText(tenant.error ?? terms.error)}</Alert>}
          {error && <Alert>{error}</Alert>}
        </div>

        <div className="flex shrink-0 justify-between gap-2 border-t border-border pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={!ready || Object.keys(edit).length === 0}>Save changes</Button>
        </div>
      </form>
    </dialog>
  );
}
