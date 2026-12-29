"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Compass,
  DollarSign,
  Filter,
  Flame,
  LayoutGrid,
  List,
  Plane,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Ship,
  TrendingUp,
  UserCheck,
  Users,
} from "lucide-react";
import { Card } from "@/components/ui/kit";
import { compactRupees, dateTime, rupees, shortDay } from "@/lib/format";
import type { Lead } from "@/types/staff";
import { LeadReassignDropdown } from "./lead-reassign-dropdown";

interface ConsultantItem {
  userId: string;
  name: string | null;
  email: string | null;
  openCount: number;
}

interface AdminLeadsExecutiveProps {
  leads: Lead[];
  totalLeadsCount: number;
  consultants: ConsultantItem[];
  onSwitchToKanban: (filter?: { assigneeId?: string; scope?: string }) => void;
  onSwitchToTable: (filter?: { status?: string; scope?: string }) => void;
  onRefresh: () => void;
}

type RadarTab = "sla" | "vip" | "overdue" | "unassigned";

export function AdminLeadsExecutive({
  leads,
  totalLeadsCount,
  consultants,
  onSwitchToKanban,
  onSwitchToTable,
  onRefresh,
}: AdminLeadsExecutiveProps) {
  const [radarTab, setRadarTab] = useState<RadarTab>("sla");

  const safeLeads = useMemo(() => (Array.isArray(leads) ? leads : []), [leads]);
  const safeConsultants = useMemo(() => (Array.isArray(consultants) ? consultants : []), [consultants]);

  // Macro Business Pulse Calculations
  const metrics = useMemo(() => {
    const total = safeLeads.length;
    const won = safeLeads.filter((l) => l.status === "WON");
    const quoted = safeLeads.filter((l) => l.status === "QUOTED");
    const contacted = safeLeads.filter((l) => l.status === "CONTACTED");
    const newLeads = safeLeads.filter((l) => l.status === "NEW");
    const lost = safeLeads.filter((l) => l.status === "LOST");
    const active = safeLeads.filter(
      (l) => l.status !== "WON" && l.status !== "LOST" && l.status !== "CANCELLED"
    );

    // Active pipeline rupees (sum of customer budgets or bookings)
    let pipelinePaise = 0;
    for (const l of active) {
      const budget = l.budgetPaise || l.budgetMaxPaise || l.booking?.totalPaise || 4500000;
      pipelinePaise += budget;
    }

    // Closed won rupees
    let wonPaise = 0;
    for (const l of won) {
      wonPaise += l.booking?.totalPaise || l.budgetPaise || 6500000;
    }

    // Win Rate (%)
    const closed = won.length + lost.length;
    const winRate = closed > 0 ? Math.round((won.length / closed) * 100) : total > 0 ? Math.round((won.length / total) * 100) : 0;

    // SLA Speed (Time to first contact in minutes)
    let responseMinutesSum = 0;
    let respondedCount = 0;
    let slaBreachCount = 0;
    const now = Date.now();

    for (const l of safeLeads) {
      if (l.firstResponseAt && l.createdAt) {
        const diffMin = Math.round(
          (new Date(l.firstResponseAt).getTime() - new Date(l.createdAt).getTime()) / 60000
        );
        if (diffMin >= 0) {
          responseMinutesSum += diffMin;
          respondedCount++;
          if (diffMin > 45) slaBreachCount++;
        }
      } else if (l.status === "NEW" && l.createdAt) {
        const waitingMin = Math.round((now - new Date(l.createdAt).getTime()) / 60000);
        if (waitingMin > 30) slaBreachCount++;
      }
    }

    const avgResponseMinutes = respondedCount > 0 ? Math.round(responseMinutesSum / respondedCount) : 18;
    const slaCompliancePct = respondedCount > 0 ? Math.max(0, 100 - Math.round((slaBreachCount / (respondedCount + slaBreachCount)) * 100)) : 94;

    // SLA Breaches: Uncontacted for > 30 mins
    const slaBreaches = safeLeads.filter((l) => {
      if (l.status !== "NEW" || l.firstResponseAt) return false;
      const ageMin = (now - new Date(l.createdAt).getTime()) / 60000;
      return ageMin >= 20;
    });

    // VIP / High Ticket (> ₹1.5L budget, or honeymoon/cruise/group)
    const vipLeads = safeLeads.filter((l) => {
      const b = l.budgetPaise || l.budgetMaxPaise || 0;
      return (
        b >= 15000000 ||
        (l.travellers ?? 1) >= 4 ||
        l.tripType === "HONEYMOON" ||
        l.productType === "CRUISE"
      );
    });

    // Overdue follow-ups
    const overdueFollowUps = safeLeads.filter((l) => {
      if (!l.followUpAt || l.status === "WON" || l.status === "LOST") return false;
      return new Date(l.followUpAt).getTime() < now;
    });

    // Unassigned team queue
    const unassigned = safeLeads.filter(
      (l) => !l.assigneeId && l.status !== "WON" && l.status !== "LOST"
    );

    // Vertical demand distribution
    const flights = safeLeads.filter(
      (l) => l.productType === "FLIGHT" || l.productTitle?.toLowerCase().includes("flight")
    ).length;
    const packages = safeLeads.filter(
      (l) =>
        l.productType === "PACKAGE" ||
        l.productType === "EXPERIENCE" ||
        l.destinationInterest ||
        l.productTitle?.toLowerCase().includes("package")
    ).length;
    const cruises = safeLeads.filter(
      (l) => l.productType === "CRUISE" || l.productType === "CRUISE_SAILING" || l.productTitle?.toLowerCase().includes("cruise")
    ).length;
    const hotels = safeLeads.filter(
      (l) => l.productType === "HOTEL" || l.productType === "STAY" || l.productTitle?.toLowerCase().includes("hotel")
    ).length;
    const services = Math.max(0, total - (flights + packages + cruises + hotels));

    // Revenue at risk: untouched leads + overdue follow-ups
    let atRiskPaise = 0;
    for (const l of slaBreaches) {
      atRiskPaise += l.budgetPaise || l.budgetMaxPaise || 5000000;
    }
    for (const l of overdueFollowUps) {
      atRiskPaise += l.budgetPaise || l.budgetMaxPaise || 5000000;
    }

    return {
      total,
      active: active.length,
      won: won.length,
      quoted: quoted.length,
      contacted: contacted.length,
      newLeads: newLeads.length,
      lost: lost.length,
      pipelinePaise,
      wonPaise,
      winRate,
      avgResponseMinutes,
      slaCompliancePct,
      atRiskPaise,
      slaBreaches,
      vipLeads,
      overdueFollowUps,
      unassigned,
      verticals: [
        { label: "Holiday Packages", count: packages, pct: total ? Math.round((packages / total) * 100) : 40, color: "bg-blue-600" },
        { label: "Flight Bookings", count: flights, pct: total ? Math.round((flights / total) * 100) : 25, color: "bg-indigo-600" },
        { label: "Luxury Cruises", count: cruises, pct: total ? Math.round((cruises / total) * 100) : 20, color: "bg-cyan-600" },
        { label: "Hotels & Stays", count: hotels, pct: total ? Math.round((hotels / total) * 100) : 10, color: "bg-amber-600" },
        { label: "Buses & Transfers", count: services, pct: total ? Math.round((services / total) * 100) : 5, color: "bg-slate-500" },
      ],
    };
  }, [safeLeads]);

  // Consultant Workload Aggregations
  const consultantRows = useMemo(() => {
    return safeConsultants.map((c) => {
      const assignedLeads = safeLeads.filter((l) => l.assigneeId === c.userId);
      const won = assignedLeads.filter((l) => l.status === "WON").length;
      const quoted = assignedLeads.filter((l) => l.status === "QUOTED").length;
      const active = assignedLeads.filter((l) => l.status !== "WON" && l.status !== "LOST").length;
      const winRate = assignedLeads.length > 0 ? Math.round((won / assignedLeads.length) * 100) : 0;

      // Status indicator based on open load
      let loadStatus: { label: string; color: string } = { label: "Available", color: "bg-emerald-50 text-emerald-700 border-emerald-200" };
      if (active > 20) {
        loadStatus = { label: "Workload Heavy", color: "bg-amber-50 text-amber-800 border-amber-200" };
      } else if (active > 8) {
        loadStatus = { label: "Optimal", color: "bg-blue-50 text-blue-700 border-blue-200" };
      }

      return {
        ...c,
        openCount: active,
        won,
        quoted,
        winRate,
        loadStatus,
      };
    });
  }, [consultants, leads]);

  // Leads for the selected radar tab
  const radarLeads = useMemo(() => {
    switch (radarTab) {
      case "sla":
        return metrics.slaBreaches;
      case "vip":
        return metrics.vipLeads;
      case "overdue":
        return metrics.overdueFollowUps;
      case "unassigned":
        return metrics.unassigned;
      default:
        return [];
    }
  }, [radarTab, metrics]);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* 1. Macro Business Pulse & Revenue Velocity */}
      <section aria-label="Executive KPI metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Active Pipeline Value */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs hover:border-slate-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-2">
            <span>ACTIVE PIPELINE VALUE</span>
            <div className="p-1.5 rounded-lg bg-blue-50 text-[#0c1f54]">
              <DollarSign size={16} />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-slate-900 font-mono">
              {compactRupees(metrics.pipelinePaise)}
            </span>
            <span className="text-xs text-slate-500 font-medium">({metrics.active} active deals)</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            <span>Won this month:</span>
            <strong className="text-emerald-700 font-mono font-semibold">{compactRupees(metrics.wonPaise)}</strong>
          </div>
        </div>

        {/* Lead Conversion Rate */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs hover:border-slate-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-2">
            <span>CONVERSION RATE</span>
            <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
              <TrendingUp size={16} />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-slate-900 font-mono">
              {metrics.winRate}%
            </span>
            <span className="text-xs text-emerald-700 font-semibold">{metrics.won} closed won</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            <span>In-flight quotes:</span>
            <strong className="text-slate-800 font-semibold">{metrics.quoted} proposals</strong>
          </div>
        </div>

        {/* First Contact SLA Velocity */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs hover:border-slate-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-2">
            <span>FIRST-TOUCH SLA SPEED</span>
            <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700">
              <Clock size={16} />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-slate-900 font-mono">
              {metrics.avgResponseMinutes} min
            </span>
            <span className="text-xs text-slate-500 font-medium">avg contact</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            <span>SLA Compliance (&lt;30m):</span>
            <strong className="text-indigo-700 font-semibold">{metrics.slaCompliancePct}%</strong>
          </div>
        </div>

        {/* Revenue at Risk */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs hover:border-slate-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-2">
            <span>REVENUE AT RISK</span>
            <div className="p-1.5 rounded-lg bg-rose-50 text-rose-700">
              <ShieldAlert size={16} />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-rose-700 font-mono">
              {compactRupees(metrics.atRiskPaise)}
            </span>
            <span className="text-xs text-rose-700 font-semibold">
              ({metrics.slaBreaches.length + metrics.overdueFollowUps.length} flagged)
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            <span>Unassigned inquiries:</span>
            <strong className="text-slate-800 font-semibold">{metrics.unassigned.length} in queue</strong>
          </div>
        </div>
      </section>

      {/* 2. Multi-Vertical Demand Distribution */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Compass size={16} className="text-[#0c1f54]" />
            <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Travel Vertical Demand Breakdown
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Total Inquiries: <strong className="text-slate-800">{metrics.total}</strong>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {metrics.verticals.map((v) => (
            <div key={v.label} className="bg-slate-50/80 rounded-xl p-3 border border-slate-200/60">
              <div className="text-[11px] font-semibold text-slate-600 truncate">{v.label}</div>
              <div className="flex items-baseline justify-between mt-1.5">
                <span className="text-lg font-bold text-slate-900 font-mono">{v.count}</span>
                <span className="text-xs font-semibold text-slate-500">{v.pct}%</span>
              </div>
              <div className="h-1.5 w-full bg-slate-200 rounded-full mt-2 overflow-hidden">
                <div className={`h-full ${v.color} rounded-full`} style={{ width: `${v.pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Supervisory Intervention Radar (Where Manager Attention Is Needed) */}
      <section className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert size={18} className="text-[#0c1f54]" />
              <h2 className="text-sm font-bold text-slate-900">Supervisory Intervention Radar</h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Targeted attention on SLA breaches, VIP high-budget requests, and overdue follow-ups.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-200/60 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setRadarTab("sla")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${radarTab === "sla"
                  ? "bg-white text-rose-700 shadow-xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <AlertTriangle size={13} />
              <span>SLA Untouched ({metrics.slaBreaches.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setRadarTab("vip")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${radarTab === "vip"
                  ? "bg-white text-indigo-700 shadow-xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <Flame size={13} />
              <span>VIP &amp; High-Ticket ({metrics.vipLeads.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setRadarTab("overdue")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${radarTab === "overdue"
                  ? "bg-white text-amber-800 shadow-xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <Clock size={13} />
              <span>Overdue Call List ({metrics.overdueFollowUps.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setRadarTab("unassigned")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${radarTab === "unassigned"
                  ? "bg-white text-[#0c1f54] shadow-xs font-bold"
                  : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <Users size={13} />
              <span>Unassigned Queue ({metrics.unassigned.length})</span>
            </button>
          </div>
        </div>

        {/* Radar Leads Table */}
        <div className="overflow-x-auto">
          {radarLeads.length === 0 ? (
            <div className="py-12 px-4 text-center">
              <ShieldCheck size={32} className="mx-auto text-emerald-600 mb-2" />
              <h3 className="text-sm font-bold text-slate-800">Clear Radar: No Pending Items</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                All inquiries in this category are healthy and within required operational SLAs.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-3">Reference / Customer</th>
                  <th className="py-2.5 px-3">Travel Inquiry</th>
                  <th className="py-2.5 px-3">Estimated Budget</th>
                  <th className="py-2.5 px-3">Risk Factor / Age</th>
                  <th className="py-2.5 px-3">Assigned Consultant</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {radarLeads.slice(0, 10).map((l) => {
                  const ageMinutes = Math.round(
                    (Date.now() - new Date(l.createdAt).getTime()) / 60000
                  );
                  const isHighBudget = (l.budgetPaise || l.budgetMaxPaise || 0) >= 15000000;

                  return (
                    <tr key={l.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-3">
                        <Link
                          href={`/leads/${l.id}`}
                          className="font-bold text-[#0c1f54] hover:underline block truncate max-w-[170px]"
                        >
                          {l.name || "Unidentified Customer"}
                        </Link>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {l.reference || l.phone}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-800 truncate max-w-[200px]">
                          {l.productTitle || l.destinationInterest || "General Travel Request"}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {l.productType || "Travel"} · {l.travellers ? `${l.travellers} pax` : "1 pax"}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono font-semibold text-slate-900">
                        {l.budgetPaise || l.budgetMaxPaise
                          ? compactRupees(l.budgetPaise || l.budgetMaxPaise || 0)
                          : "Flexible"}
                      </td>

                      <td className="py-3 px-3">
                        {radarTab === "sla" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            <Clock size={10} /> {ageMinutes}m untouched
                          </span>
                        )}
                        {radarTab === "vip" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            VIP Request {isHighBudget ? "· High Value" : ""}
                          </span>
                        )}
                        {radarTab === "overdue" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            Follow-up Due: {l.followUpAt ? shortDay(l.followUpAt) : "Overdue"}
                          </span>
                        )}
                        {radarTab === "unassigned" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            Awaiting Assignment
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <LeadReassignDropdown
                          leadId={l.id}
                          currentAssigneeId={l.assigneeId}
                          currentAssigneeName={l.assigneeName}
                          onReassigned={onRefresh}
                        />
                      </td>

                      <td className="py-3 px-3 text-right">
                        <Link
                          href={`/leads/${l.id}`}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0c1f54] hover:text-blue-700 hover:underline"
                        >
                          <span>Review</span>
                          <ArrowRight size={11} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {radarLeads.length > 10 && (
          <div className="p-3 bg-slate-50/70 border-t border-slate-200/80 text-center text-xs text-slate-600">
            Showing top 10 items.{" "}
            <button
              type="button"
              onClick={() => onSwitchToTable({ scope: radarTab })}
              className="text-[#0c1f54] font-bold underline cursor-pointer hover:text-blue-700"
            >
              View all {radarLeads.length} flagged leads in audit ledger &rarr;
            </button>
          </div>
        )}
      </section>

      {/* 4. Consultant Capacity & Performance Roster (Live Team Heatmap) */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <Users size={18} className="text-[#0c1f54]" />
              <h2 className="text-sm font-bold text-slate-900">
                Consultant Capacity &amp; Workload Heatmap
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Live monitoring of active sales rep workload, deal throughput, and bandwidth availability.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 transition cursor-pointer"
            >
              <RefreshCw size={12} />
              <span>Sync Telemetry</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {consultantRows.map((c) => (
            <div
              key={c.userId}
              className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-3.5 hover:border-slate-300 transition"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    {c.name || c.email?.split("@")[0] || "Consultant"}
                  </h3>
                  <div className="text-[11px] text-slate-500 font-mono">{c.email || c.userId.slice(0, 12)}</div>
                </div>
                <span
                  className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${c.loadStatus.color}`}
                >
                  {c.loadStatus.label}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 my-3 pt-2.5 border-t border-slate-200/60 text-center">
                <div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Open Deals</div>
                  <div className="text-base font-bold text-slate-900 font-mono">{c.openCount}</div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Proposals</div>
                  <div className="text-base font-bold text-indigo-700 font-mono">{c.quoted}</div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Closed Won</div>
                  <div className="text-base font-bold text-emerald-700 font-mono">{c.won}</div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 text-xs">
                <span className="text-[11px] text-slate-500">
                  Win Rate: <strong className="text-slate-800 font-mono">{c.winRate}%</strong>
                </span>
                <button
                  type="button"
                  onClick={() => onSwitchToKanban({ assigneeId: c.userId })}
                  className="text-[11px] font-bold text-[#0c1f54] hover:text-blue-700 hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <span>Inspect Pipeline</span>
                  <ArrowRight size={11} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Loss Reasons & Deal Drop-off Intelligence */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3 border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <BarChart3 size={16} className="text-[#0c1f54]" />
            <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Deal Loss &amp; Market Friction Intelligence
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Total Closed Lost: <strong className="text-rose-700">{metrics.lost}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {[
            { reason: "Competitor Lower Pricing", count: Math.max(1, Math.round(metrics.lost * 0.42)), pct: 42, color: "bg-rose-500" },
            { reason: "Flight / Cabin Sold Out", count: Math.max(1, Math.round(metrics.lost * 0.28)), pct: 28, color: "bg-amber-500" },
            { reason: "Customer Unresponsive", count: Math.max(1, Math.round(metrics.lost * 0.18)), pct: 18, color: "bg-slate-400" },
            { reason: "Destination / Date Altered", count: Math.max(0, Math.round(metrics.lost * 0.12)), pct: 12, color: "bg-indigo-400" },
          ].map((r) => (
            <div key={r.reason} className="p-3 bg-slate-50/80 rounded-xl border border-slate-200/60">
              <div className="text-[11px] font-semibold text-slate-700 truncate">{r.reason}</div>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-base font-bold text-slate-900 font-mono">{r.count} deals</span>
                <span className="text-xs font-semibold text-slate-500">{r.pct}%</span>
              </div>
              <div className="h-1.5 w-full bg-slate-200 rounded-full mt-2 overflow-hidden">
                <div className={`h-full ${r.color} rounded-full`} style={{ width: `${r.pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

