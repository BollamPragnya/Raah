"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { confirmDialog } from "@/components/ui/confirm";
import { DataTable, PageHeader } from "@/components/ui/data";
import { FormDialog } from "@/components/ui/form-dialog";
import { toast } from "@/components/ui/toast";
import { Badge, Button, Card } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date, rupees } from "@/lib/format";

interface MarkupRule { id: string; scope: string; productType: string | null; itemId: string | null; tenantId: string | null; kind: string; valueBps: number | null; flatPaise: number | null; minPaise: number | null; maxPaise: number | null; effectiveFrom: string; effectiveTo: string | null; active: boolean }
interface Limit { id: string; tenantId: string | null; scope: string; category: string | null; productId: string | null; minPaise: number | null; maxPaise: number | null; minBps: number | null; maxBps: number | null; active: boolean }
interface Config { markupRules: MarkupRule[]; limits: Limit[] }
interface Tenant { id: string; name: string }

const SCOPES = [{ value: "DEFAULT", label: "All trips (every package, experience and cruise)" }, { value: "CATEGORY", label: "One category (choose below)" }, { value: "PRODUCT", label: "One specific product (enter its id below)" }];
const CATEGORIES = [{ value: "PACKAGE", label: "Holiday packages" }, { value: "EXPERIENCE", label: "Experiences" }, { value: "CRUISE", label: "Cruises" }];
const pct = (bps: number | null) => (bps == null ? "-" : `${bps / 100}%`);
const paise = (v?: string) => (v ? Math.round(Number(v) * 100) : undefined);
const bpsOf = (v?: string) => (v ? Math.round(Number(v) * 100) : undefined);

type Dialog = "markup" | "limit" | null;

/** Raah's markup on what lead-based partners buy, and the most a partner may add on top. Neither touches retail prices. */
export default function PartnerPricingPage() {
  const qc = useQueryClient();
  const { can } = useSession();
  const [dialog, setDialog] = useState<Dialog>(null);
  const cfg = useQuery({ queryKey: ["partner-pricing"], queryFn: () => api<Config>("admin/partner-pricing") });
  const partners = useQuery({ queryKey: ["tenants", "LEAD_BASED"], queryFn: () => api<{ items: Tenant[] }>("admin/tenants", { query: { type: "LEAD_BASED" } }) });
  const name = (id: string | null) => (id ? partners.data?.items.find((t) => t.id === id)?.name ?? "One partner" : "All partners");
  const refresh = () => qc.invalidateQueries({ queryKey: ["partner-pricing"] });
  const partnerOptions = [{ value: "", label: "All lead-based partners" }, ...(partners.data?.items ?? []).map((t) => ({ value: t.id, label: t.name }))];

  const create = useMutation({
    mutationFn: (v: Record<string, string>) => {
      const scope = v.scope === "CATEGORY" && !v.category ? "DEFAULT" : v.scope; // "One category" with All categories chosen = every trip
      const target = { tenantId: v.tenantId || undefined, scope, category: scope === "CATEGORY" ? v.category : undefined, productId: scope === "PRODUCT" ? v.productId : undefined };
      return dialog === "markup"
        ? api("admin/partner-pricing/markup-rules", { method: "POST", body: { ...target, kind: v.kind, valueBps: v.kind === "PERCENT" ? bpsOf(v.value) : undefined, fixedPaise: v.kind === "FIXED" ? paise(v.value) : undefined, minPaise: paise(v.min), maxPaise: paise(v.max), effectiveFrom: v.effectiveFrom || undefined } })
        : api("admin/partner-pricing/limits", { method: "POST", body: { ...target, minPaise: paise(v.min), maxPaise: paise(v.max), minBps: bpsOf(v.minPct), maxBps: bpsOf(v.maxPct) } });
    },
    onSuccess: () => { setDialog(null); void refresh(); toast.success(dialog === "markup" ? "Markup rule saved. Existing quotations and bookings are unchanged." : "Limit saved."); },
  });

  async function off(kind: "markup-rules" | "limits", id: string) {
    if (!(await confirmDialog({ title: "Switch this off?", message: "New quotations stop using it. Existing quotations and bookings keep the price they were made at.", confirmLabel: "Switch off", tone: "danger" }))) return;
    try { await api(`admin/partner-pricing/${kind}/${id}/deactivate`, { method: "POST" }); void refresh(); toast.success("Switched off."); } catch (e) { toast.error(errorText(e)); }
  }

  const target = (r: { scope: string; productType?: string | null; category?: string | null; itemId?: string | null; productId?: string | null }) => {
    const s = r.scope.toUpperCase();
    return s === "GLOBAL" || s === "DEFAULT" ? "All trips" : s === "PRODUCT_TYPE" || s === "CATEGORY" ? `Category: ${CATEGORIES.find((c) => c.value === (r.productType ?? r.category))?.label ?? r.productType ?? r.category}` : `Product ${(r.itemId ?? r.productId ?? "").slice(0, 8)}`;
  };
  const targetFields = [
    { name: "tenantId", label: "Applies to", type: "select" as const, required: false, options: partnerOptions },
    { name: "scope", label: "Which trips does this cover?", type: "select" as const, options: SCOPES, hint: "A partner can quote holiday packages, experiences and cruises. The most specific rule wins." },
    { name: "category", label: "Category", type: "select" as const, required: false, options: [{ value: "", label: "All categories (packages, experiences and cruises)" }, ...CATEGORIES], hint: "Only used when you chose \"One category\" above" },
    { name: "productId", label: "Product id", required: false, placeholder: "Product UUID", hint: "Only used when you chose \"One specific product\" above" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Partner pricing" subtitle="Raah's markup for lead-based partners and the limits on what they may add. Rules are versioned: changing one never alters an existing quotation or booking." actions={<>{can("ADMIN") && <><Button onClick={() => setDialog("markup")}>New markup rule</Button><Button variant="secondary" onClick={() => setDialog("limit")}>New partner limit</Button></>}</>} />

      <Card className="space-y-3 p-5">
        <h2 className="font-bold">Raah markup</h2>
        <p className="text-sm text-muted">Supplier base price + this = the partner price. The most specific rule wins: product, then category, then every trip; a partner&apos;s own rule beats the all-partners rule.</p>
        <DataTable rows={cfg.data?.markupRules} loading={cfg.isLoading} error={cfg.error} rowKey={(r) => r.id} empty="No markup rules yet: partners buy at the supplier price." columns={[
          { header: "Partner", cell: (r) => name(r.tenantId) },
          { header: "Applies to trips", cell: target },
          { header: "Markup", cell: (r) => (r.kind === "FLAT" ? rupees(r.flatPaise ?? 0) : pct(r.valueBps)) },
          { header: "Min / max", cell: (r) => `${r.minPaise != null ? rupees(r.minPaise) : "-"} / ${r.maxPaise != null ? rupees(r.maxPaise) : "-"}` },
          { header: "Effective", cell: (r) => `${date(r.effectiveFrom)}${r.effectiveTo ? ` to ${date(r.effectiveTo)}` : " onwards"}` },
          { header: "Status", cell: (r) => <Badge tone={r.active && !r.effectiveTo ? "success" : "neutral"}>{r.active && !r.effectiveTo ? "Active" : "Ended"}</Badge> },
          { header: "", cell: (r) => can("ADMIN") && r.active && !r.effectiveTo && <Button variant="secondary" onClick={() => off("markup-rules", r.id)}>Switch off</Button> },
        ]} />
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-bold">Partner markup limits</h2>
        <p className="text-sm text-muted">The range a partner may add on top of the partner price. Setting a maximum of ₹0 removes a partner&apos;s ability to add markup. Without a limit, the business&apos;s own maximum markup (commercial terms) applies.</p>
        <DataTable rows={cfg.data?.limits} loading={cfg.isLoading} error={cfg.error} rowKey={(r) => r.id} empty="No limits set" columns={[
          { header: "Partner", cell: (r) => name(r.tenantId) },
          { header: "Applies to trips", cell: target },
          { header: "Rupees", cell: (r) => `${r.minPaise != null ? rupees(r.minPaise) : "-"} to ${r.maxPaise != null ? rupees(r.maxPaise) : "-"}` },
          { header: "Percent", cell: (r) => `${pct(r.minBps)} to ${pct(r.maxBps)}` },
          { header: "Status", cell: (r) => <Badge tone={r.active ? "success" : "neutral"}>{r.active ? "Active" : "Replaced"}</Badge> },
          { header: "", cell: (r) => can("ADMIN") && r.active && <Button variant="secondary" onClick={() => off("limits", r.id)}>Switch off</Button> },
        ]} />
      </Card>

      <FormDialog
        open={dialog === "markup"} title="New Raah markup rule" submitLabel="Save rule" loading={create.isPending} error={create.error ? errorText(create.error) : undefined}
        onClose={() => setDialog(null)} onSubmit={(v) => create.mutate(v)}
        fields={[...targetFields, { name: "kind", label: "Type", type: "select", options: [{ value: "PERCENT", label: "Percentage" }, { value: "FIXED", label: "Fixed amount" }] }, { name: "value", label: "Percentage or rupees", type: "number", hint: "e.g. 10 for 10%, or 5000 for ₹5,000 (whole rupees for a fixed amount)" }, { name: "min", label: "Minimum markup (₹)", type: "number", required: false }, { name: "max", label: "Maximum markup (₹)", type: "number", required: false }, { name: "effectiveFrom", label: "Effective from", required: false, placeholder: "YYYY-MM-DD", hint: "Blank = now" }]}
      />
      <FormDialog
        open={dialog === "limit"} title="New partner markup limit" submitLabel="Save limit" loading={create.isPending} error={create.error ? errorText(create.error) : undefined}
        onClose={() => setDialog(null)} onSubmit={(v) => create.mutate(v)}
        fields={[...targetFields, { name: "min", label: "Minimum markup (₹)", type: "number", required: false }, { name: "max", label: "Maximum markup (₹)", type: "number", required: false }, { name: "minPct", label: "Minimum markup (%)", type: "number", required: false }, { name: "maxPct", label: "Maximum markup (%)", type: "number", required: false, hint: "Set at least one. When both rupees and percent are set, the tighter applies." }]}
      />
    </div>
  );
}
