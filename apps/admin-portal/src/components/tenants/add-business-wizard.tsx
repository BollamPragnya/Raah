"use client";
import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import { toast } from "@/components/ui/toast";

type BizType = "FRANCHISE" | "WHITE_LABEL" | "LEAD_BASED";
interface Plan { code: string; name: string; active: boolean; entitlements: { maxBranches?: number; maxEmployees?: number; maxDomains?: number; services?: string[] } }
interface Template { id: string; kind: string; name: string; version: number; status: string }
interface Terms { commissionBps: number; markupShareBps: number; maxMarkupBps: number; payoutDelayDays: number; serviceCommissionBps: Record<string, number> }

const TYPES: Array<{ value: BizType; label: string; hint: string }> = [
  { value: "FRANCHISE", label: "Franchise", hint: "Raah brand, with its own website address and business portal. Assigned a territory." },
  { value: "WHITE_LABEL", label: "White-label", hint: "Own name, logo, website and domain, plus the business portal. Pays a subscription." },
  { value: "LEAD_BASED", label: "Lead-based agent", hint: "Own name, logo, website and domain, plus the business portal. No fee; earns the markup it adds." },
];
const STEPS = ["Business", "Plan and terms", "Agreement", "Services", "Review"];

interface State {
  type: BizType; name: string; ownerName: string; ownerEmail: string;
  planCode: string; interval: string; share: string; max: string; delay: string;
  templateId: string;
}
const EMPTY: State = { type: "LEAD_BASED", name: "", ownerName: "", ownerEmail: "", planCode: "", interval: "MONTHLY", share: "", max: "", delay: "", templateId: "" };

/**
 * "Add business" as a guided dialog: business and owner, plan and terms, agreement, portal screens, review. Nothing is
 * created until the last step, so the owner's invitation goes out only once everything else is chosen. Choices that
 * are left alone keep the model's defaults.
 */
export function AddBusinessWizard({ onClose, onCreated }: { onClose: () => void; onCreated: (name: string, email: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [s, setS] = useState<State>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** Shown under the owner's email on step 1. */
  const [emailError, setEmailError] = useState<string>();
  /** Set when the business exists but a later setting failed, so the person can finish it on the business page. */
  const [partial, setPartial] = useState<{ id: string; message: string }>();

  const plans = useQuery({ queryKey: ["subscription-plans"], queryFn: () => api<Plan[]>("admin/subscription-plans") });
  const templates = useQuery({ queryKey: ["agreement-templates"], queryFn: () => api<{ items: Template[] }>("admin/agreement-templates") });
  const published = (templates.data?.items ?? []).filter((t) => t.status === "PUBLISHED" && (t.kind === s.type || t.kind === "GENERAL"));
  const lead = s.type === "LEAD_BASED";
  const chosenPlan = plans.data?.find((p) => p.code === s.planCode);
  const set = <K extends keyof State>(k: K, v: State[K]) => setS((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (typeof d.showModal === "function" && !d.open) d.showModal();
    else d.setAttribute("open", "");
  }, []);

  const step1Ok = s.name.trim().length >= 2 && s.ownerName.trim().length >= 2 && /^\S+@\S+\.\S+$/.test(s.ownerEmail.trim());

  async function create() {
    setBusy(true);
    setError(undefined);
    let id: string | undefined;
    try {
      const created = await api<{ tenant: { id: string } }>("admin/tenants", { method: "POST", body: { name: s.name.trim(), type: s.type, ownerName: s.ownerName.trim(), ownerEmail: s.ownerEmail.trim(), agreementTemplateId: s.templateId || undefined } });
      id = created.tenant.id;
      if (!lead && s.planCode) await api(`admin/tenants/${id}/subscription`, { method: "POST", body: { planCode: s.planCode, interval: s.interval } });
      if (s.share || s.max || s.delay) {
        const cur = await api<Terms>(`admin/tenants/${id}/terms`);
        const pct = (v: string, old: number) => (v.trim() === "" ? old : Math.round(Number(v) * 100));
        await api(`admin/tenants/${id}/terms`, { method: "PUT", body: { commissionBps: 0, markupShareBps: lead ? cur.markupShareBps : pct(s.share, cur.markupShareBps), maxMarkupBps: pct(s.max, cur.maxMarkupBps), payoutDelayDays: s.delay.trim() === "" ? cur.payoutDelayDays : Number(s.delay), serviceCommissionBps: cur.serviceCommissionBps } });
      }
      onCreated(s.name.trim(), s.ownerEmail.trim());
    } catch (e) {
      if (id) setPartial({ id, message: errorText(e) });
      else setError(errorText(e));
      setBusy(false);
    }
  }

  const next = async (e: FormEvent) => {
    e.preventDefault();
    if (step === 0) {
      // Check the owner's email now, so a taken address is caught here and not at the very end.
      setBusy(true);
      setEmailError(undefined);
      try {
        const r = await api<{ available: boolean }>("admin/tenant-owner-email", { query: { email: s.ownerEmail.trim() } });
        if (!r.available) { const m = "An account with this email already exists. Use a different email."; setEmailError(m); toast.error(m); return; }
      } catch (err) {
        setEmailError(errorText(err));
        toast.error(errorText(err));
        return;
      } finally {
        setBusy(false);
      }
    }
    if (step < STEPS.length - 1) setStep(step + 1);
    else void create();
  };

  return (
    <dialog ref={ref} aria-labelledby="wizard-title" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} className="m-auto h-[min(46rem,calc(100vh-2rem))] w-[min(52rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-surface p-0 text-foreground shadow-lift backdrop:bg-foreground/40">
      <form onSubmit={next} className="flex h-full flex-col gap-4 p-6">
        <div className="flex shrink-0 items-start justify-between gap-4">
          <div>
            <h2 id="wizard-title" className="text-lg font-bold">Add business</h2>
            <p className="mt-1 text-sm text-muted">Step {step + 1} of {STEPS.length}: {STEPS[step]}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} disabled={busy} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 disabled:opacity-50"><X className="size-5" aria-hidden /></button>
        </div>

        <ol className="flex shrink-0 items-start gap-1.5" aria-label="Progress">
          {STEPS.map((label, i) => (
            <li key={label} className="flex flex-1 flex-col gap-1" aria-current={i === step ? "step" : undefined}>
              <span className={`h-1.5 rounded-full ${i <= step ? "bg-primary" : "bg-surface-2"}`} />
              <span className={`hidden text-[11px] sm:block ${i === step ? "font-bold text-foreground" : "text-muted"}`}>{label}</span>
            </li>
          ))}
        </ol>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {partial ? (
          <div className="space-y-3">
            <Alert tone="warning">The business was created and the invitation was sent, but a later setting failed: {partial.message}</Alert>
            <p className="text-sm text-muted">Nothing is lost. Open the business to finish the rest.</p>
            <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Close</Button><Link href={`/tenants/${partial.id}`} className="inline-flex items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white">Open business</Link></div>
          </div>
        ) : (
          <>
            {step === 0 && (
              <div className="space-y-4">
                <div className="grid gap-2" role="radiogroup" aria-label="Type">
                  {TYPES.map((t) => (
                    <label key={t.value} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 ${s.type === t.value ? "border-primary bg-primary-soft" : "border-border"}`}>
                      <input type="radio" name="type" checked={s.type === t.value} onChange={() => set("type", t.value)} className="mt-1" />
                      <span className="text-sm"><b>{t.label}</b><small className="block text-muted">{t.hint}</small></span>
                    </label>
                  ))}
                </div>
                <Field label="Business name" required><Input autoFocus value={s.name} maxLength={120} autoComplete="off" onChange={(e) => set("name", e.target.value)} /></Field>
                <p className="border-t border-border pt-3 text-xs font-bold uppercase tracking-wider text-muted">Owner</p>
                <Field label="Owner's full name" required><Input value={s.ownerName} maxLength={120} autoComplete="off" onChange={(e) => set("ownerName", e.target.value)} /></Field>
                <Field label="Owner's email" required hint="The invitation link is sent here when you finish."><Input type="email" value={s.ownerEmail} maxLength={200} autoComplete="off" aria-invalid={!!emailError} onChange={(e) => { setEmailError(undefined); set("ownerEmail", e.target.value); }} /></Field>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                {lead ? <p className="text-sm text-muted">A lead-based agent has no subscription or joining fee. It earns the markup it adds to Raah&apos;s price.</p> : (
                  <div className="grid items-end gap-4 sm:grid-cols-2">
                    <Field label="Subscription plan"><Select value={s.planCode} onChange={(e) => set("planCode", e.target.value)}><option value="">Choose later</option>{plans.data?.filter((p) => p.active).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</Select></Field>
                    <Field label="Billing"><Select value={s.interval} onChange={(e) => set("interval", e.target.value)}><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="ANNUAL">Annual</option></Select></Field>
                  </div>
                )}
                {!lead && <p className="-mt-2 text-xs text-muted">A plan is needed before the business can be activated. You can also set it later from the business page.</p>}
                <p className="border-t border-border pt-3 text-xs font-bold uppercase tracking-wider text-muted">Commercial terms (leave blank for the defaults)</p>
                <div className="grid items-end gap-4 sm:grid-cols-3">
                  {!lead && <Field label="Markup share (%)"><Input type="number" step="0.01" min={0} max={100} value={s.share} onChange={(e) => set("share", e.target.value)} /></Field>}
                  <Field label={lead ? "Largest markup if no limit is set (%)" : "Max markup (%)"}><Input type="number" step="0.01" min={0} max={100} value={s.max} onChange={(e) => set("max", e.target.value)} /></Field>
                  <Field label="Payout delay (days)"><Input type="number" min={0} max={90} value={s.delay} onChange={(e) => set("delay", e.target.value)} /></Field>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <p className="text-sm text-muted">The agreement is attached to the owner&apos;s invitation email as a PDF, and shown on the invitation page where the owner reads and accepts it with their name. The business cannot be activated until they do.</p>
                <Field label="Agreement template">
                  <Select value={s.templateId} onChange={(e) => set("templateId", e.target.value)} disabled={templates.isLoading}><option value="">{templates.isLoading ? "Loading templates…" : "Attach later"}</option>{published.map((t) => <option key={t.id} value={t.id}>{t.name} (v{t.version}, {statusLabel(t.kind)})</option>)}</Select>
                </Field>
                {templates.isError && <Alert>{errorText(templates.error)}</Alert>}
                {templates.data && published.length === 0 && (() => {
                  const mine = templates.data.items.filter((t) => t.kind === s.type || t.kind === "GENERAL");
                  const drafts = mine.filter((t) => t.status === "DRAFT");
                  const others = [...new Set(templates.data.items.filter((t) => t.status === "PUBLISHED" && t.kind !== s.type && t.kind !== "GENERAL").map((t) => statusLabel(t.kind)))];
                  return (
                    <Alert tone="warning">
                      No published {statusLabel(s.type).toLowerCase()} template yet.
                      {drafts.length > 0 && ` ${drafts.length === 1 ? `"${drafts[0]!.name}" is` : `${drafts.length} templates are`} still a draft: publish ${drafts.length === 1 ? "it" : "them"} under Agreements.`}
                      {others.length > 0 && ` Published templates exist for ${others.join(", ")}. Go Back and choose that business type if that is the one you meant.`}
                    </Alert>
                  );
                })()}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <p className="text-sm text-muted">What this business can sell and use comes from its plan. Its portal menu follows the plan&apos;s travel services, so there is nothing to switch on here. To change it, choose a different plan.</p>
                {lead ? (
                  <Alert tone="info">A lead-based agent has no plan. It can offer all travel services, and earns the markup it adds.</Alert>
                ) : !chosenPlan ? (
                  <Alert tone="warning">No plan chosen yet. Go Back to step 2 and choose one, or assign it later from the business page. Until then no services are enabled.</Alert>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm font-semibold">{chosenPlan.name} includes</p>
                    <div className="flex flex-wrap gap-2">
                      {chosenPlan.entitlements.services?.length ? chosenPlan.entitlements.services.map((k) => <Badge key={k} tone="info">{statusLabel(k)}</Badge>) : <Badge tone="info">All travel services</Badge>}
                    </div>
                    <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                      {[["Branches", chosenPlan.entitlements.maxBranches ?? "Unlimited"], ["Team members", chosenPlan.entitlements.maxEmployees ?? "Unlimited"], ["Domains", chosenPlan.entitlements.maxDomains ?? "Unlimited"]].map(([k, v]) => <li key={k} className="flex justify-between px-3 py-2"><span className="text-muted">{k}</span><span className="font-medium">{v}</span></li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {step === 4 && (
              <div className="space-y-3 text-sm">
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {[
                    ["Type", TYPES.find((t) => t.value === s.type)?.label],
                    ["Business", s.name],
                    ["Owner", `${s.ownerName} · ${s.ownerEmail}`],
                    ...(lead ? [] : [["Plan", s.planCode ? `${plans.data?.find((p) => p.code === s.planCode)?.name ?? s.planCode} · ${statusLabel(s.interval)}` : "Choose later"]]),
                    ["Terms", [!lead && s.share && `share ${s.share}%`, s.max && `max markup ${s.max}%`, s.delay && `payout delay ${s.delay} days`].filter(Boolean).join(", ") || "Defaults"],
                    ["Agreement", published.find((t) => t.id === s.templateId)?.name ?? "Attach later"],
                    ["Services", lead ? "All travel services" : chosenPlan ? (chosenPlan.entitlements.services?.length ? chosenPlan.entitlements.services.map(statusLabel).join(", ") : "All travel services") : "Set by the plan, once chosen"],
                  ].map(([k, v]) => <li key={k} className="flex justify-between gap-4 px-3 py-2"><span className="text-muted">{k}</span><span className="text-right font-medium">{v}</span></li>)}
                </ul>
                <p className="text-muted">Creating the business emails the owner an invitation to set a password and accept the agreement. It stays pending until you activate it.{s.type === "FRANCHISE" && " A franchise also needs its joining fee, deposit and documents recorded on its page before it can be activated."}</p>
              </div>
            )}

            {error && <Alert>{error}</Alert>}
          </>
        )}
        </div>

            {!partial && <div className="flex shrink-0 justify-between gap-2 border-t border-border pt-4">
              <Button type="button" variant="secondary" onClick={step === 0 ? onClose : () => setStep(step - 1)} disabled={busy}>{step === 0 ? "Cancel" : "Back"}</Button>
              <Button type="submit" loading={busy} disabled={step === 0 && !step1Ok}>{step === STEPS.length - 1 ? <><Check className="size-4" aria-hidden /> Create and send invitation</> : "Next"}</Button>
            </div>}
      </form>
    </dialog>
  );
}
