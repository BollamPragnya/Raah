"use client";
import { useQuery } from "@tanstack/react-query";
import { Search, CreditCard, CircleCheck, RotateCcw, Clock3, ShieldCheck, ArrowDownLeft } from "lucide-react";
import { useState } from "react";
import { Reconcile } from "@/components/finance/reconcile";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Badge } from "@/components/ui/kit";
import { useValidatedSearch } from "@/hooks/use-validated-search";
import { api } from "@/lib/api";
import { dateTime, rupees, statusLabel } from "@/lib/format";
import "./payments.css";
interface Order { id: string; bookingId: string; gateway: string; purpose: string; amountPaise: number; status: string; createdAt: string; attempts: Array<{ id: string; status: string }>; refunds: Array<{ id: string; amountPaise: number; status: string }> }
const TONE: Record<string, "success" | "danger" | "warning" | "neutral"> = { CAPTURED: "success", PAID: "success", FAILED: "danger", CREATED: "neutral", REFUNDED: "warning", PARTIALLY_REFUNDED: "warning" };
export default function PaymentsPage() {
  const q = useQuery({ queryKey: ["payment-orders"], queryFn: () => api<Order[]>("admin/payments/orders") });
  const search = useValidatedSearch("payment");
  const [status, setStatus] = useState("");
  const orders = q.data ?? [];
  const captured = orders.filter(o => ["CAPTURED", "PAID", "REFUNDED", "PARTIALLY_REFUNDED"].includes(o.status));
  const refunded = orders.flatMap(o => o.refunds).filter(r => r.status === "PROCESSED").reduce((sum,r) => sum + r.amountPaise, 0);
  const pending = orders.filter(o => ["CREATED", "PENDING", "AUTHORIZED"].includes(o.status));
  const rows = orders.filter(o => (!status || o.status === status) && `${o.id} ${o.gateway} ${statusLabel(o.purpose)}`.toLowerCase().includes(search.applied.toLowerCase()));
  const stats = [
    { label: "Collected", value: rupees(captured.reduce((sum,o) => sum + o.amountPaise, 0)), hint: `${captured.length} captured orders, before refunds`, icon: CreditCard, tone: "blue" },
    { label: "Successful orders", value: String(captured.length), hint: "Captured or subsequently refunded", icon: CircleCheck, tone: "green" },
    { label: "Refunded", value: rupees(refunded), hint: "Processed refunds only", icon: RotateCcw, tone: "orange" },
    { label: "Awaiting payment", value: String(pending.length), hint: "Created, pending or authorized", icon: Clock3, tone: "purple" },
  ];
  return <div className="payments-page"><section><PageHeader title="Payments" /><div className="payments-overview-caption"><span>Overview of the latest 100 payment orders</span><span><ShieldCheck size={14} />Gateway payment tracking</span></div>
    <div className="payments-summary">{stats.map(stat => <article key={stat.label} className={`payments-stat payments-stat-${stat.tone}`}><div className="payments-stat-top"><span>{stat.label}</span><span className="payments-stat-icon"><stat.icon size={19} /></span></div><strong>{q.isLoading || q.error ? "—" : stat.value}</strong><p>{stat.hint}</p></article>)}</div>
    <section className="payments-transactions" aria-label="Payment transactions"><div className="payments-section-heading"><div><h2>Transactions</h2><p>Monitor payment activity and refund status.</p></div><span className="payments-count">{orders.length} orders</span></div><div className="payments-toolbar"><label className="payments-search"><Search size={17} /><input aria-label="Search payments" placeholder="Search by payment ID, purpose or gateway..." {...search.inputProps} /></label><select aria-label="Payment status" value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>{Array.from(new Set(orders.map(o => o.status))).sort().map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}</select></div>
    {search.error && <p className="admin-search-error" role="alert">{search.error}</p>}
    <DataTable rows={rows} loading={q.isLoading} error={q.error} rowKey={o => o.id} empty={orders.length ? "No payments match your search" : "No payments yet"} columns={[
      { header: "Created", cell: o => dateTime(o.createdAt) },
      { header: "Purpose", cell: o => <span className="payments-purpose"><span className="payments-order-icon"><ArrowDownLeft size={17} /></span><span>{statusLabel(o.purpose)}<small title={o.id}>ID · {o.id.slice(-8).toUpperCase()}</small></span></span> },
      { header: "Gateway", cell: o => <span className="payments-gateway">{statusLabel(o.gateway)}</span> },
      { header: "Attempts", cell: o => o.attempts.length },
      { header: "Refunded", cell: o => o.refunds.some(r => r.status === "PROCESSED") ? rupees(o.refunds.filter(r => r.status === "PROCESSED").reduce((sum,r) => sum + r.amountPaise, 0)) : "—" },
      { header: "Status", cell: o => <Badge tone={TONE[o.status] ?? "neutral"}>{statusLabel(o.status)}</Badge> },
      { header: "Amount", cell: o => <span className="font-semibold">{rupees(o.amountPaise)}</span>, className: "text-right" },
    ]} /><footer className="payments-table-footer">Showing {rows.length} of {orders.length} loaded orders<span>Manage refunds from the booking page.</span></footer></section></section><Reconcile /></div>;
}
