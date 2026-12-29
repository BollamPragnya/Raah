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
import { date, rupees, statusLabel } from "@/lib/format";

interface Rule { id: string; tenantId: string | null; service: string | null; kind: string; valueBps: number | null; fixedPaise: number | null; basis: string; settlementDelayDays: number | null; effectiveFrom: string; effectiveTo: string | null; active: boolean }
const SERVICE_LABEL: Record<string, string> = { PACKAGE: "Holiday packages", EXPERIENCE: "Experiences", CRUISE: "Cruises", FLIGHT: "Flights", HOTEL: "Hotels", bus: "Bus", cabs: "Cabs", self_drive: "Self-drive" };
const BASIS: Record<string, string> = { PARTNER_PRICE: "Raah price", CUSTOMER_PRICE: "Customer price", MARGIN: "Margin (customer − Raah price)" };

/** What franchise and white-label businesses earn on their bookings. Rules are versioned: a booking keeps the rule it was made under. */
export default function CommissionRulesPage() {
  const qc = useQueryClient();
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  const list = useQuery({ queryKey: ["commission-rules"], queryFn: () => api<{ items: Rule[] }>("admin/commission-rules", { query: { all: "true" } }) });
  const tenants = useQuery({ queryKey: ["tenants", "commission"], queryFn: () => api<{ items: Array<{ id: string; name: string; type: string }> }>("admin/tenants") });
  const biz = (tenants.data?.items ?? []).filter((t) => t.type === "FRANCHISE" || t.type === "WHITE_LABEL" || t.type === "LEAD_BASED");
  const name = (id: string | null) => (id ? biz.find((t) => t.id === id)?.name ?? "One business" : "Every business");
  const create = useMutation({
    mutationFn: (v: Record<string, string>) => api("admin/commission-rules", { method: "POST", body: { tenantId: v.tenantId || undefined, service: v.service || undefined, kind: v.kind, valueBps: v.kind === "PERCENT" ? Math.round(Number(v.value) * 100) : undefined, fixedPaise: v.kind === "FIXED" ? Math.round(Number(v.value) * 100) : undefined, basis: v.kind === "PERCENT" ? v.basis : undefined, settlementDelayDays: v.delay ? Number(v.delay) : undefined, effectiveFrom: v.from || undefined } }),
    onSuccess: () => { setOpen(false); void qc.invalidateQueries({ queryKey: ["commission-rules"] }); toast.success("Commission rule saved. Bookings already made keep their commission."); },
  });
  async function off(id: string) {
    if (!(await confirmDialog({ title: "Switch this rule off?", message: "New bookings stop using it. Bookings already made keep the commission they were made under.", confirmLabel: "Switch off", tone: "danger" }))) return;
    try { await api(`admin/commission-rules/${id}/deactivate`, { method: "POST" }); void qc.invalidateQueries({ queryKey: ["commission-rules"] }); toast.success("Switched off."); } catch (e) { toast.error(errorText(e)); }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Commission rules" subtitle="The commission franchise, white-label and lead-based businesses earn on bookings made through their own website. The most specific rule wins: a business's own, then a service's, then the default." actions={<>{can("ADMIN") && <Button onClick={() => setOpen(true)}>New rule</Button>}</>} />
      <Card className="p-5">
        <DataTable rows={list.data?.items} loading={list.isLoading} error={list.error} rowKey={(r) => r.id} empty="No rules yet: businesses earn according to their own commercial terms." columns={[
          { header: "Business", cell: (r) => name(r.tenantId) },
          { header: "Service", cell: (r) => (r.service ? (SERVICE_LABEL[r.service] ?? statusLabel(r.service)) : "Every service") },
          { header: "Commission", cell: (r) => (r.kind === "FIXED" ? `${rupees(r.fixedPaise ?? 0)} per booking` : `${(r.valueBps ?? 0) / 100}% of ${BASIS[r.basis]?.toLowerCase()}`) },
          { header: "Settles after", cell: (r) => (r.settlementDelayDays == null ? "Business payout delay" : `${r.settlementDelayDays} days`) },
          { header: "Effective", cell: (r) => `${date(r.effectiveFrom)}${r.effectiveTo ? ` to ${date(r.effectiveTo)}` : " onwards"}` },
          { header: "Status", cell: (r) => <Badge tone={r.active && !r.effectiveTo ? "success" : "neutral"}>{r.active && !r.effectiveTo ? "In force" : "Ended"}</Badge> },
          { header: "", cell: (r) => can("ADMIN") && r.active && !r.effectiveTo && <Button variant="secondary" onClick={() => off(r.id)}>Switch off</Button> },
        ]} />
      </Card>
      {open && (
        <FormDialog open title="New commission rule" submitLabel="Save rule" loading={create.isPending} error={create.error ? errorText(create.error) : undefined} onClose={() => setOpen(false)} onSubmit={(v) => create.mutate(v)}
          fields={[
            { name: "tenantId", label: "Business", type: "select", required: false, options: [{ value: "", label: "Every business (default)" }, ...biz.map((t) => ({ value: t.id, label: t.name }))] },
            { name: "service", label: "Service", type: "select", required: false, options: [{ value: "", label: "Every service" }, { value: "PACKAGE", label: "Holiday packages" }, { value: "EXPERIENCE", label: "Experiences" }, { value: "CRUISE", label: "Cruises" }, { value: "FLIGHT", label: "Flights" }, { value: "HOTEL", label: "Hotels" }, { value: "bus", label: "Bus" }, { value: "cabs", label: "Cabs" }, { value: "self_drive", label: "Self-drive" }] },
            { name: "kind", label: "Type", type: "select", options: [{ value: "PERCENT", label: "Percentage" }, { value: "FIXED", label: "Fixed amount per booking" }] },
            { name: "value", label: "Percentage, or rupees if fixed", type: "number" },
            { name: "basis", label: "Percentage applies to", type: "select", required: false, options: Object.entries(BASIS).map(([value, label]) => ({ value, label })) },
            { name: "delay", label: "Settlement delay (days after the trip)", type: "number", required: false, hint: "Blank = the business's payout delay" },
            { name: "from", label: "Effective from", required: false, placeholder: "YYYY-MM-DD", hint: "Blank = now" },
          ]} />
      )}
    </div>
  );
}
