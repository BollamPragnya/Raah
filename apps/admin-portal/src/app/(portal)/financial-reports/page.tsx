"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader, Stat } from "@/components/ui/data";
import { Badge, Card, Input, Select } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { rupees, statusLabel } from "@/lib/format";
import { TYPE_LABEL } from "@/lib/tenant";

interface Line { bookings: number; bookingValuePaise: number; supplierCostPaise: number; anytymflyGrossMarginPaise: number; partnerGrossMarginPaise: number; earnedPaise: number; pendingPaise: number; refundsPaise: number; cancellations: number }
interface FeeLine { revenuePaise: number; gstPaise: number; invoices: number }
interface Commercial {
  subscription: FeeLine; setupFees: FeeLine; additionalServices: FeeLine;
  franchiseJoiningFees: FeeLine & { refundedPaise: number; netRevenuePaise: number };
  feeRevenuePaise: number; gstCollectedPaise: number;
  deposits: { collectedPaise: number; refundedPaise: number; forfeitedPaise: number; adjustedPaise: number; heldPaise: number };
}
interface Report { commercial: Commercial; netFinancialPositionPaise: number; netFinancialPosition: { feeRevenuePaise: number; forfeitedDepositsPaise: number; anytymflyBookingMarginPaise: number; lessPartnerEarningsPaise: number }; totals: Line; byModel: Array<Line & { model: string }>; byPartner: Array<Line & { tenantId: string; name: string; model: string }>; subscriptionRevenuePaise: number; payoutsPaidPaise: number; owedToPartnersPaise: number }
interface Tenant { id: string; name: string }

export default function FinancialReportsPage() {
  const [f, setF] = useState({ from: "", to: "", model: "", tenantId: "", bookingStatus: "", paymentStatus: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const partners = useQuery({ queryKey: ["tenants", ""], queryFn: () => api<{ items: Tenant[] }>("admin/tenants") });
  const report = useQuery({ queryKey: ["financial-report", f], queryFn: () => api<Report>("admin/financial-reports/summary", { query: f }) });
  const t = report.data?.totals;
  const c = report.data?.commercial;
  const cols = (nameHeader: string) => [
    { header: nameHeader, cell: (r: Line & { name?: string; model: string }) => <span><span className="font-medium">{r.name ?? TYPE_LABEL[r.model]}</span>{r.name && <small className="block text-muted">{TYPE_LABEL[r.model]}</small>}</span> },
    { header: "Bookings", cell: (r: Line) => r.bookings },
    { header: "Booking value", cell: (r: Line) => rupees(r.bookingValuePaise) },
    { header: "Supplier cost", cell: (r: Line) => (r.supplierCostPaise ? rupees(r.supplierCostPaise) : "-") },
    { header: "Raah margin", cell: (r: Line) => (r.anytymflyGrossMarginPaise ? rupees(r.anytymflyGrossMarginPaise) : "-") },
    { header: "Partner margin", cell: (r: Line) => (r.partnerGrossMarginPaise ? rupees(r.partnerGrossMarginPaise) : "-") },
    { header: "Earned by partner", cell: (r: Line) => rupees(r.earnedPaise) },
    { header: "Pending", cell: (r: Line) => rupees(r.pendingPaise) },
    { header: "Refunds", cell: (r: Line) => rupees(r.refundsPaise) },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Financial reports" subtitle="Booking value, supplier cost and each side's margin, kept apart." actions={<div className="flex flex-wrap items-center justify-end gap-2 [&_select]:w-auto [&_select]:min-w-40">
        <Input type="date" aria-label="From" value={f.from} onChange={set("from")} />
        <Input type="date" aria-label="To" value={f.to} onChange={set("to")} />
        <Select aria-label="Business model" value={f.model} onChange={set("model")}><option value="">All models</option>{["FRANCHISE", "WHITE_LABEL", "LEAD_BASED"].map((m) => <option key={m} value={m}>{TYPE_LABEL[m]}</option>)}</Select>
        <Select aria-label="Partner" value={f.tenantId} onChange={set("tenantId")}><option value="">All partners</option>{partners.data?.items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        <Select aria-label="Booking status" value={f.bookingStatus} onChange={set("bookingStatus")}><option value="">Any booking status</option>{["CONFIRMED", "FULFILLED", "COMPLETED", "PAYMENT_PENDING", "CANCELLED", "REFUNDED"].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select>
        <Select aria-label="Payment status" value={f.paymentStatus} onChange={set("paymentStatus")}><option value="">Any payment status</option><option value="PAID">Fully paid</option><option value="PARTIAL">Part paid</option><option value="UNPAID">Unpaid</option></Select>
      </div>} />

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Fee revenue <small className="font-normal text-muted">(without GST, after refunds)</small></h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Subscriptions" value={c ? rupees(c.subscription.revenuePaise) : "-"} hint={c ? `${c.subscription.invoices} paid invoices` : undefined} tone="success" />
          <Stat label="Setup fees" value={c ? rupees(c.setupFees.revenuePaise) : "-"} hint="White-label onboarding" tone="success" />
          <Stat label="Franchise joining fees" value={c ? rupees(c.franchiseJoiningFees.netRevenuePaise) : "-"} hint={c && c.franchiseJoiningFees.refundedPaise ? `${rupees(c.franchiseJoiningFees.refundedPaise)} refunded` : undefined} tone="success" />
          <Stat label="Additional services" value={c ? rupees(c.additionalServices.revenuePaise) : "-"} tone="success" />
          <Stat label="Total fee revenue" value={c ? rupees(c.feeRevenuePaise) : "-"} />
          <Stat label="GST collected on fees" value={c ? rupees(c.gstCollectedPaise) : "-"} hint="Not revenue" tone="warning" />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Security deposits <small className="font-normal text-muted">(held for franchises: a liability, never revenue)</small></h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Held now" value={c ? rupees(c.deposits.heldPaise) : "-"} hint="Owed back to franchises" tone="accent" />
          <Stat label="Collected" value={c ? rupees(c.deposits.collectedPaise) : "-"} />
          <Stat label="Refunded" value={c ? rupees(c.deposits.refundedPaise) : "-"} tone="danger" />
          <Stat label="Forfeited" value={c ? rupees(c.deposits.forfeitedPaise) : "-"} hint="Becomes income" tone="success" />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Bookings</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Booking value" value={t ? rupees(t.bookingValuePaise) : "-"} hint={t ? `${t.bookings} bookings · customers' money, not revenue` : undefined} />
          <Stat label="Supplier cost" value={t ? rupees(t.supplierCostPaise) : "-"} tone="warning" />
          <Stat label="Raah booking margin" value={t ? rupees(t.anytymflyGrossMarginPaise) : "-"} hint="Lead-based bookings" tone="success" />
          <Stat label="Partner commission and margin" value={t ? rupees(t.earnedPaise) : "-"} hint={t ? `${rupees(t.pendingPaise)} still pending` : undefined} tone="accent" />
          <Stat label="Booking refunds" value={t ? rupees(t.refundsPaise) : "-"} hint={t ? `${t.cancellations} cancelled` : undefined} tone="danger" />
          <Stat label="Owed to partners now" value={report.data ? rupees(report.data.owedToPartnersPaise) : "-"} hint="Wallet balances, any date" />
          <Stat label="Paid out to partners" value={report.data ? rupees(report.data.payoutsPaidPaise) : "-"} />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Net financial position</h2>
        <Card className="space-y-2 p-5">
          <p className="text-3xl font-extrabold">{report.data ? rupees(report.data.netFinancialPositionPaise) : "-"}</p>
          {report.data && (
            <p className="text-sm text-muted">
              {rupees(report.data.netFinancialPosition.feeRevenuePaise)} fee revenue + {rupees(report.data.netFinancialPosition.forfeitedDepositsPaise)} forfeited deposits + {rupees(report.data.netFinancialPosition.anytymflyBookingMarginPaise)} booking margin − {rupees(report.data.netFinancialPosition.lessPartnerEarningsPaise)} earned by franchise and white-label partners.
              Booking value and held deposits are not in it, and the supplier cost of franchise and white-label sales is not recorded.
            </p>
          )}
        </Card>
      </section>

      <section className="space-y-3"><h2 className="text-lg font-bold">By business model</h2><DataTable rows={report.data?.byModel} loading={report.isLoading} error={report.error} rowKey={(r) => r.model} empty="No bookings match these filters" columns={cols("Model")} /></section>
      <section className="space-y-3"><h2 className="text-lg font-bold">By partner</h2><DataTable rows={report.data?.byPartner} loading={report.isLoading} error={report.error} rowKey={(r) => r.tenantId} empty="No bookings match these filters" columns={cols("Partner")} /></section>
      <p className="text-xs text-muted"><Badge tone="info">Note</Badge> Supplier cost and the two margins are recorded exactly for lead-based bookings. For franchise and white-label sales they show a dash.</p>
    </div>
  );
}
