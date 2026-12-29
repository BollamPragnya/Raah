"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";

import { toast } from "@/components/ui/toast";
import { confirmDialog } from "@/components/ui/confirm";
interface Plan { id: string; code: string; name: string; monthlyPaise: number; quarterlyPaise: number; annualPaise: number; entitlements: { maxBranches?: number; maxEmployees?: number; maxDomains?: number; services?: string[] }; setupFeePaise: number; tier: string | null; gracePeriodDays: number | null; features: PlanFeatures; active: boolean }
interface PlanFeatures { branding?: boolean; customerManagement?: boolean; crm?: boolean; reports?: boolean; apiAccess?: boolean; support?: string; additional?: string[] }
const FEATURE_LABELS: Array<[keyof PlanFeatures, string]> = [["branding", "Branding"], ["customerManagement", "Customer management"], ["crm", "CRM"], ["reports", "Reports"], ["apiAccess", "API access"]];
interface Templates { services: { key: string; label: string }[]; templates: { code: string; name: string; description?: string; services: string[] }[]; tiers: Array<{ tier: string; name: string; description: string; maxBranches: number | null; maxEmployees: number | null; maxDomains: number | null; features: PlanFeatures }>; supportLevels: string[] }
const EMPTY = { code: "", name: "", monthly: "", quarterly: "", annual: "", maxBranches: "", maxEmployees: "", maxDomains: "", setup: "", grace: "", tier: "", support: "STANDARD", additional: "" };
const paise = (v: string) => Math.round(Number(v) * 100);

function SectionTitle({ n, title, hint }: { n: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3">
      {n && <span className="grid size-6 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary-ink">{n}</span>}
      <h3 className="text-xs font-bold uppercase tracking-wider text-muted">{title}</h3>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

/** A toggle shown as a pill: filled when on. */
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${on ? "border-primary bg-primary-soft text-primary-ink" : "border-border bg-surface text-muted hover:border-primary/40"}`}>
      {on && <Check className="size-3.5" aria-hidden />}{children}
    </button>
  );
}

export default function PlansPage() {
  const qc = useQueryClient();
  const { can } = useSession();
  const [f, setF] = useState(EMPTY);
  const [services, setServices] = useState<string[]>([]);
  const [features, setFeatures] = useState<PlanFeatures>({});
  const [editing, setEditing] = useState<Plan | null>(null);
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState("");
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dlg.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  const tpl = useQuery({ queryKey: ["plan-templates"], queryFn: () => api<Templates>("admin/subscription-plan-templates") });
  const label = (k: string) => tpl.data?.services.find((x) => x.key === k)?.label ?? k;
  const everyKey = tpl.data?.services.map((x) => x.key) ?? [];
  const reset = () => { setF(EMPTY); setServices([]); setFeatures({}); setEditing(null); setSize(""); setOpen(false); };
  const startNew = () => { create.reset(); setF(EMPTY); setServices([]); setFeatures({}); setEditing(null); setSize(""); setOpen(true); };
  const startEdit = (p: Plan) => {
    setEditing(p);
    setServices(p.entitlements.services?.length ? p.entitlements.services : everyKey);
    setF({ code: p.code, name: p.name, monthly: String(p.monthlyPaise / 100), quarterly: String(p.quarterlyPaise / 100), annual: String(p.annualPaise / 100), maxBranches: p.entitlements.maxBranches != null ? String(p.entitlements.maxBranches) : "", maxEmployees: p.entitlements.maxEmployees != null ? String(p.entitlements.maxEmployees) : "", maxDomains: p.entitlements.maxDomains != null ? String(p.entitlements.maxDomains) : "", setup: String(p.setupFeePaise / 100), grace: p.gracePeriodDays != null ? String(p.gracePeriodDays) : "", tier: p.tier ?? "", support: p.features.support ?? "STANDARD", additional: (p.features.additional ?? []).join(", ") });
    setFeatures(p.features);
    create.reset();
    setOpen(true);
  };
  const plans = useQuery({ queryKey: ["subscription-plans"], queryFn: () => api<Plan[]>("admin/subscription-plans") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["subscription-plans"] });
  const create = useMutation({
    mutationFn: () => {
      const body = { name: f.name.trim(), monthlyPaise: paise(f.monthly), quarterlyPaise: paise(f.quarterly), annualPaise: paise(f.annual), maxBranches: f.maxBranches ? Number(f.maxBranches) : undefined, maxEmployees: f.maxEmployees ? Number(f.maxEmployees) : undefined, maxDomains: f.maxDomains ? Number(f.maxDomains) : undefined, setupFeePaise: paise(f.setup || "0"), gracePeriodDays: f.grace ? Number(f.grace) : undefined, tier: f.tier || undefined, features: { ...features, support: f.support, additional: f.additional.split(",").map((x) => x.trim()).filter(Boolean) }, services: services.length === everyKey.length ? [] : services };
      return editing ? api(`admin/subscription-plans/${editing.id}`, { method: "PUT", body }) : api("admin/subscription-plans", { method: "POST", body: { ...body, code: f.code.trim() } });
    },
    onSuccess: () => { const was = editing; reset(); void refresh(); toast.success(was ? "Plan updated." : "Plan created."); },
  });
  const toggle = useMutation({ mutationFn: (p: Plan) => api(`admin/subscription-plans/${p.id}`, { method: "PUT", body: { active: !p.active } }), onSuccess: (_r, p) => { void refresh(); toast.success(p.active ? `${p.name} is now hidden.` : `${p.name} is now offered.`); } });
  const remove = async (p: Plan) => {
    if (!(await confirmDialog({ title: `Delete ${p.name}?`, message: "This removes the plan for good. A plan any business is or was on cannot be deleted: hide it instead.", confirmLabel: "Delete", tone: "danger" }))) return;
    try { await api(`admin/subscription-plans/${p.id}`, { method: "DELETE" }); void refresh(); toast.success(`${p.name} was deleted.`); } catch (e) { toast.error(errorText(e)); }
  };
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="space-y-6">
      <PageHeader title="Subscription plans" subtitle="What franchise and white-label businesses pay, and what each plan allows." actions={can("ADMIN") ? <Button onClick={startNew}>New plan</Button> : undefined} />
      <DataTable rows={plans.data} loading={plans.isLoading} error={plans.error} rowKey={(p) => p.id} empty="No plans yet" columns={[
        { header: "Plan", cell: (p) => <span><span className="font-medium">{p.name}</span><small className="block text-muted">{p.code}</small></span> },
        { header: "Monthly", cell: (p) => rupees(p.monthlyPaise) },
        { header: "Quarterly", cell: (p) => rupees(p.quarterlyPaise) },
        { header: "Annual", cell: (p) => rupees(p.annualPaise) },
        { header: "Travel services", cell: (p) => p.entitlements.services?.length ? <span className="text-sm">{p.entitlements.services.map(label).join(", ")}</span> : <Badge tone="info">All services</Badge> },
        { header: "Setup fee", cell: (p) => p.setupFeePaise ? rupees(p.setupFeePaise) : "None" },
        { header: "Tier", cell: (p) => p.tier ? <Badge tone="info">{p.tier[0] + p.tier.slice(1).toLowerCase()}</Badge> : "-" },
        { header: "Branches", cell: (p) => p.entitlements.maxBranches ?? "Unlimited" },
        { header: "Team", cell: (p) => p.entitlements.maxEmployees ?? "Unlimited" },
        { header: "Status", cell: (p) => <Badge tone={p.active ? "success" : "neutral"}>{p.active ? "Offered" : "Hidden"}</Badge> },
        { header: "Actions", cell: (p) => can("ADMIN") && <span className="flex gap-2"><Button variant="secondary" onClick={() => startEdit(p)}>Edit</Button><Button variant="secondary" onClick={() => toggle.mutate(p)}>{p.active ? "Hide" : "Offer"}</Button><Button variant="danger" onClick={() => remove(p)}>Delete</Button></span> },
      ]} />
      {can("ADMIN") && (
        <dialog ref={dlg} onCancel={(e) => { e.preventDefault(); if (!create.isPending) reset(); }} onClick={(e) => { if (e.target === dlg.current && !create.isPending) reset(); }} className="m-auto w-[min(56rem,calc(100vw-2rem))] overflow-hidden rounded-3xl border border-border bg-surface p-0 text-foreground shadow-lift backdrop:bg-foreground/50 backdrop:backdrop-blur-[2px]">
          <form className="flex max-h-[92vh] flex-col" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <header className="flex items-start justify-between gap-4 border-b border-border bg-gradient-to-r from-primary-soft to-surface px-7 py-5">
              <div>
                <h2 className="text-xl font-extrabold">{editing ? `Edit ${editing.name}` : "New subscription plan"}</h2>
                <p className="mt-1 text-sm text-muted">Prices are per billing period, before GST. Changing a plan later never changes what existing subscribers pay.</p>
              </div>
              <button type="button" aria-label="Close" onClick={reset} className="rounded-lg p-1.5 text-muted hover:bg-surface-2"><X className="size-5" aria-hidden /></button>
            </header>

            <div className="flex-1 space-y-7 overflow-y-auto px-7 py-6">
              {!editing && tpl.data && (
                <section className="rounded-2xl border border-dashed border-border bg-surface-2/40 p-4">
                  <Field label="Quick fill: plan size (optional)" hint="Fills limits, features and support level. Sets no prices.">
                    <Select value={size} onChange={(e) => { setSize(e.target.value); const t = tpl.data!.tiers.find((x) => x.tier === e.target.value); if (!t) return; setF((x) => ({ ...x, tier: t.tier, code: x.code || t.tier, name: x.name || t.name, maxBranches: t.maxBranches != null ? String(t.maxBranches) : "", maxEmployees: t.maxEmployees != null ? String(t.maxEmployees) : "", maxDomains: t.maxDomains != null ? String(t.maxDomains) : "", support: t.features.support ?? "STANDARD" })); setFeatures(t.features); }}>
                      <option value="">Choose a size…</option>
                      {tpl.data.tiers.map((t) => <option key={t.tier} value={t.tier}>{t.name}: {t.description}</option>)}
                    </Select>
                  </Field>
                </section>
              )}
              {!editing && tpl.data && (
                <section className="space-y-2.5 rounded-2xl border border-dashed border-border bg-surface-2/40 p-4">
                  <SectionTitle n="" title="Quick fill: service bundle (optional)" hint="Adds the travel services a business of that kind sells (see section 5). Click again to remove them. You can combine several." />
                  <div className="flex flex-wrap gap-2">
                    {tpl.data.templates.map((t) => {
                      const want = t.services.length ? t.services : everyKey;
                      const on = want.every((k) => services.includes(k));
                      return <Chip key={t.code} on={on} onClick={() => { setServices(on ? (t.services.length ? services.filter((k) => !want.includes(k)) : []) : [...new Set([...services, ...want])]); setF((x) => ({ ...x, code: x.code || t.code, name: x.name || t.name })); }}>{t.name}</Chip>;
                    })}
                  </div>
                </section>
              )}

              <section className="space-y-3">
                <SectionTitle n="1" title="Plan details" />
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Code" required hint={editing ? "Cannot be changed" : "Short and unique, e.g. GROWTH"}><Input required disabled={!!editing} value={f.code} onChange={set("code")} /></Field>
                  <Field label="Name" required><Input required value={f.name} onChange={set("name")} /></Field>
                  <Field label="Tier label"><Select value={f.tier} onChange={set("tier")}><option value="">None</option><option value="STARTER">Starter</option><option value="PROFESSIONAL">Professional</option><option value="ENTERPRISE">Enterprise</option><option value="CUSTOM">Custom</option></Select></Field>
                </div>
              </section>

              <section className="space-y-3">
                <SectionTitle n="2" title="Pricing" hint="In rupees, before GST" />
                <div className="grid gap-4 sm:grid-cols-4">
                  <Field label="Monthly (₹)" required><Input required type="number" min={0} value={f.monthly} onChange={set("monthly")} /></Field>
                  <Field label="Quarterly (₹)" required><Input required type="number" min={0} value={f.quarterly} onChange={set("quarterly")} /></Field>
                  <Field label="Annual (₹)" required><Input required type="number" min={0} value={f.annual} onChange={set("annual")} /></Field>
                  <Field label="One-time setup fee (₹)" hint="White-label onboarding. 0 = none"><Input type="number" min={0} value={f.setup} onChange={set("setup")} /></Field>
                </div>
              </section>

              <section className="space-y-3">
                <SectionTitle n="3" title="Limits" hint="Leave blank for unlimited" />
                <div className="grid gap-4 sm:grid-cols-4">
                  <Field label="Branches"><Input type="number" min={0} value={f.maxBranches} onChange={set("maxBranches")} /></Field>
                  <Field label="Team members"><Input type="number" min={0} value={f.maxEmployees} onChange={set("maxEmployees")} /></Field>
                  <Field label="Custom domains"><Input type="number" min={0} value={f.maxDomains} onChange={set("maxDomains")} /></Field>
                  <Field label="Grace period (days)" hint="Blank = platform default"><Input type="number" min={0} max={90} value={f.grace} onChange={set("grace")} /></Field>
                </div>
              </section>

              <section className="space-y-3">
                <SectionTitle n="4" title="Features" hint="A feature that is switched off is hidden from businesses on this plan" />
                <div className="flex flex-wrap gap-2">
                  {FEATURE_LABELS.map(([k, label]) => <Chip key={k} on={features[k] !== false && Boolean(features[k] ?? true)} onClick={() => setFeatures({ ...features, [k]: !(features[k] !== false && Boolean(features[k] ?? true)) })}>{label}</Chip>)}
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Support level"><Select value={f.support} onChange={set("support")}>{(tpl.data?.supportLevels ?? ["STANDARD"]).map((l) => <option key={l} value={l}>{l[0] + l.slice(1).toLowerCase()}</option>)}</Select></Field>
                  <div className="sm:col-span-2"><Field label="Additional permissions" hint="Comma separated, shown to the business"><Input value={f.additional} onChange={set("additional")} placeholder="Priority onboarding, Custom reports" /></Field></div>
                </div>
              </section>

              <section className="space-y-3">
                <SectionTitle n="5" title="Travel services included" hint="Everything selected (or nothing) means all services, now and any added later" />
                <div className="flex flex-wrap gap-2">
                  {tpl.data?.services.map((sv) => <Chip key={sv.key} on={services.includes(sv.key)} onClick={() => setServices(services.includes(sv.key) ? services.filter((k) => k !== sv.key) : [...services, sv.key])}>{sv.label}</Chip>)}
                </div>
              </section>

              {create.isError && <Alert>{errorText(create.error)}</Alert>}
            </div>

            <footer className="flex items-center justify-end gap-2 border-t border-border bg-surface-2/60 px-7 py-4">
              <Button type="button" variant="secondary" onClick={reset} disabled={create.isPending}>Cancel</Button>
              <Button type="submit" loading={create.isPending}>{editing ? "Save changes" : "Create plan"}</Button>
            </footer>
          </form>
        </dialog>
      )}
    </div>
  );
}
