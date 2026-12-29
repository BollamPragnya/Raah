"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Globe, Link2, Plus, ShieldCheck, Sparkles } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Input, type Tone } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

import { toast } from "@/components/ui/toast";
interface Instructions { verify: { type: string; name: string; value: string }; route: { type: string; name: string; value: string; note?: string } | null; a: string[] | null }
interface Domain { id: string; hostname: string; kind: "SUBDOMAIN" | "CUSTOM"; status: "PENDING" | "VERIFIED" | "ACTIVE" | "SUSPENDED"; lastError: string | null; suspendReason?: string | null; instructions: Instructions | null }
const TONE: Record<Domain["status"], Tone> = { PENDING: "warning", VERIFIED: "info", ACTIVE: "success", SUSPENDED: "danger" };

function Steps({ d }: { d: Domain }) {
  const i = d.instructions;
  if (!i) return null;
  const mono = "rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs break-all";
  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface-2/50 p-4 text-sm">
      <p className="font-semibold">{d.status === "PENDING" ? "Step 1: prove you own the domain" : "Step 2: point the domain at Raah"}</p>
      {d.status === "PENDING" && <p>Add this record at your domain provider, then press <strong>Check ownership</strong>. DNS changes can take a while to spread.</p>}
      {d.status === "PENDING" && <p>{i.verify.type} record · name <code className={mono}>{i.verify.name}</code> · value <code className={mono}>{i.verify.value}</code></p>}
      {d.status === "VERIFIED" && (
        <>
          {i.route && <p>{i.route.type} record · name <code className={mono}>{i.route.name}</code> · value <code className={mono}>{i.route.value}</code></p>}
          {i.a && <p>Or A record(s) · value {i.a.map((ip) => <code key={ip} className={`${mono} mr-1`}>{ip}</code>)}</p>}
          <p className="text-muted">Then press <strong>Go live</strong>. Your HTTPS certificate is issued automatically the first time someone visits.</p>
        </>
      )}
    </div>
  );
}

export default function DomainsPage() {
  const qc = useQueryClient();
  const { active } = useTenantSession();
  const [host, setHost] = useState("");
  const list = useQuery({ queryKey: ["tenant-domains", active?.id], enabled: Boolean(active), queryFn: () => api<{ items: Domain[] }>("tenant/domains") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenant-domains"] });
  const add = useMutation({ mutationFn: () => api("tenant/domains", { method: "POST", body: { hostname: host.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase() } }), onSuccess: () => { setHost(""); void refresh(); toast.success("Domain added. Follow the steps below to verify it."); } });
  const act = useMutation({ mutationFn: (v: { id: string; what: "verify" | "activate" }) => api<{ status: string }>(`tenant/domains/${v.id}/${v.what}`, { method: "POST" }), onSuccess: (r, v) => { void refresh(); if (v.what === "verify") { if (r.status === "VERIFIED") toast.success("Ownership verified. Now point the domain at Raah, then go live."); else toast.info("Not verified yet. DNS changes can take a while to spread."); } else if (r.status === "ACTIVE") toast.success("Your website is live on this domain."); else toast.info("The domain does not point at Raah yet."); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`tenant/domains/${id}`, { method: "DELETE" }), onSuccess: () => { void refresh(); toast.success("Domain removed."); } });
  const looksLikeDomain = /^(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,}$/i.test(host.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, ""));
  const valid = host.trim().length > 0 && looksLikeDomain;
  const showError = host.trim().length > 2 && !looksLikeDomain;
  const err = add.error ?? act.error ?? remove.error;

  return (
    <div className="space-y-6">
      <PageHeader title="Domains" subtitle="The web addresses your travel website answers on." />
      {err && <Alert>{errorText(err)}</Alert>}
      <div className="space-y-4">
        {list.data?.items.map((d) => (
          <Card key={d.id} className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3.5">
                <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${d.status === "ACTIVE" ? "bg-success-soft text-success" : "bg-primary-soft text-primary-ink"}`}>{d.kind === "SUBDOMAIN" ? <Sparkles className="size-5" aria-hidden /> : <Globe className="size-5" aria-hidden />}</span>
                <div className="min-w-0">
                  <p className="truncate text-base font-bold">{d.hostname}</p>
                  <p className="text-xs text-muted">{d.kind === "SUBDOMAIN" ? "Your free Raah address" : "Your own domain"}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={TONE[d.status]}>{statusLabel(d.status)}</Badge>
                {d.status === "PENDING" && <Button loading={act.isPending && act.variables?.id === d.id} onClick={() => act.mutate({ id: d.id, what: "verify" })}>Check ownership</Button>}
                {d.status === "VERIFIED" && <Button loading={act.isPending && act.variables?.id === d.id} onClick={() => act.mutate({ id: d.id, what: "activate" })}>Go live</Button>}
                {d.kind === "CUSTOM" && <Button variant="secondary" onClick={async () => (await confirmDialog(`Remove ${d.hostname}? Your website stops answering on it.`)) && remove.mutate(d.id)}>Remove</Button>}
              </div>
            </div>
            {d.status === "SUSPENDED" && <Alert>This domain is suspended by Raah{d.suspendReason ? `: ${d.suspendReason}` : ""}. Contact support.</Alert>}
            {d.lastError && d.status !== "ACTIVE" && <Alert tone="warning">{d.lastError}</Alert>}
            <Steps d={d} />
          </Card>
        ))}
        {list.data && list.data.items.length === 0 && <p className="text-sm text-muted">Your free address appears here once your business is live.</p>}
      </div>
      <Card className="space-y-5 p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Link2 className="size-5" aria-hidden /></span>
          <div>
            <h2 className="text-lg font-bold">Use your own domain</h2>
            <p className="mt-0.5 text-sm text-muted">Show your travel website on an address you own, like <span className="font-semibold text-foreground">www.abctravels.com</span>. Your free address keeps working.</p>
          </div>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (valid) add.mutate(); }} noValidate>
          <label htmlFor="new-domain" className="mb-1.5 block text-[13px] font-semibold">Domain <span className="text-danger" aria-hidden>*</span></label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Globe className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input id="new-domain" required value={host} placeholder="www.abctravels.com" inputMode="url" autoCapitalize="none" spellCheck={false} autoComplete="off" className="input-icon" aria-invalid={showError || undefined} onChange={(e) => setHost(e.target.value)} />
            </div>
            <Button type="submit" className="sm:w-auto" loading={add.isPending} disabled={!valid}><Plus className="size-4" aria-hidden />Add domain</Button>
          </div>
          <p className={`mt-1.5 text-xs ${showError ? "text-danger" : "text-muted"}`}>{showError ? "Enter the full address including the ending, for example www.abctravels.com." : "Type the address without https://. You will add one DNS record next."}</p>
        </form>

        <ol className="grid gap-3 border-t border-border pt-5 sm:grid-cols-3">
          {[
            { icon: Plus, title: "Add your domain", text: "Enter the address you own." },
            { icon: ShieldCheck, title: "Verify ownership", text: "Add one DNS record at your domain provider." },
            { icon: CheckCircle2, title: "Go live", text: "Point the domain at Raah. HTTPS is automatic." },
          ].map(({ icon: Icon, title, text }, n) => (
            <li key={title} className="flex gap-3 rounded-xl bg-surface-2/70 p-3.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-extrabold text-primary-ink">{n + 1}</span>
              <span className="text-sm"><b className="flex items-center gap-1.5"><Icon className="size-3.5 text-primary-ink" aria-hidden />{title}</b><span className="text-xs text-muted">{text}</span></span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
