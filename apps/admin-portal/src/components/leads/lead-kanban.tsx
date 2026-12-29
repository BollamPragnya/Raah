"use client";

import Link from "next/link";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  DollarSign,
  Flame,
  MessageSquare,
  MoreVertical,
  Mountain,
  Phone,
  Plane,
  ShieldAlert,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge, cx } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { date, dateTime, rupees } from "@/lib/format";
import type { Lead } from "@/types/staff";
import { LeadWhatsAppAction } from "./lead-whatsapp-action";
import { confirmDialog } from "@/components/ui/confirm";
import { EditLeadModal } from "./edit-lead-modal";
import { LeadReassignDropdown } from "./lead-reassign-dropdown";

interface Props {
  leads: Lead[];
  staffName?: string | null;
  manager?: boolean;
  onRefresh: () => void;
}

const STAGES: Array<{
  id: string;
  label: string;
  color: string;
  headerBg: string;
  description: string;
}> = [
  {
    id: "NEW",
    label: "New Inquiries",
    color: "border-blue-400 text-blue-700",
    headerBg: "bg-blue-50/80 text-blue-900 border-blue-200",
    description: "Inbound requests waiting for first response",
  },
  {
    id: "CONTACTED",
    label: "In Discovery",
    color: "border-purple-400 text-purple-700",
    headerBg: "bg-purple-50/80 text-purple-900 border-purple-200",
    description: "Customer contacted, gathering travel requirements",
  },
  {
    id: "QUOTED",
    label: "Quotation Sent",
    color: "border-amber-400 text-amber-700",
    headerBg: "bg-amber-50/80 text-amber-900 border-amber-200",
    description: "Customized itinerary & quote delivered",
  },
  {
    id: "WON",
    label: "Trip Booked",
    color: "border-emerald-400 text-emerald-700",
    headerBg: "bg-emerald-50/80 text-emerald-900 border-emerald-200",
    description: "Customer converted, confirmed PNR booking",
  },
  {
    id: "LOST",
    label: "Closed / Lost",
    color: "border-slate-300 text-slate-700",
    headerBg: "bg-slate-100 text-slate-800 border-slate-200",
    description: "Deals dropped, not reachable or booked elsewhere",
  },
];

/** SLA timer calculator for new inquiries */
function getSlaStatus(createdAt: string, firstResponseAt: string | null) {
  if (firstResponseAt) {
    return { text: "Contacted", tone: "neutral" as const, overdue: false };
  }
  const createdTime = new Date(createdAt).getTime();
  const now = Date.now();
  // 45 minute standard SLA
  const elapsedMinutes = Math.floor((now - createdTime) / 60_000);
  const remainingMinutes = 45 - elapsedMinutes;

  if (remainingMinutes < 0) {
    const overdueMins = Math.abs(remainingMinutes);
    const overdueText =
      overdueMins >= 1440
        ? `${Math.floor(overdueMins / 1440)}d overdue`
        : overdueMins >= 60
        ? `${Math.floor(overdueMins / 60)}h overdue`
        : `${overdueMins}m overdue`;

    return {
      text: `⚠️ SLA ${overdueText}`,
      tone: "danger" as const,
      overdue: true,
    };
  }
  if (remainingMinutes <= 15) {
    return {
      text: `⏱ ${remainingMinutes}m left`,
      tone: "warning" as const,
      overdue: false,
    };
  }
  return {
    text: `⏱ ${remainingMinutes}m SLA`,
    tone: "success" as const,
    overdue: false,
  };
}

export function LeadKanban({ leads, staffName, manager = true, onRefresh }: Props) {
  const qc = useQueryClient();
  const [movingId, setMovingId] = useState<string | null>(null);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);

  const statusMutation = useMutation({
    mutationFn: ({ id, status, lossReason }: { id: string; status: string; lossReason?: string }) =>
      api(`ops/leads/${id}/status`, {
        method: "PUT",
        body: { status, lossReason },
      }),
    onSuccess: () => {
      onRefresh();
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["lead-counts"] });
    },
  });

  const handleStageChange = async (lead: Lead, targetStatus: string) => {
    if (lead.status === targetStatus) return;

    if (targetStatus === "LOST") {
      const reason = window.prompt(
        "Please select or enter the drop-off reason (PRICE, DATES_UNAVAILABLE, CHOSE_COMPETITOR, NOT_REACHABLE, JUST_BROWSING, OTHER):",
        "PRICE"
      );
      if (!reason) return;
      statusMutation.mutate({ id: lead.id, status: "LOST", lossReason: reason.toUpperCase() });
      return;
    }

    if (targetStatus === "WON") {
      if (
        await confirmDialog(
          `Mark lead "${lead.name || lead.reference}" as Converted (WON)? This confirms the customer has booked.`
        )
      ) {
        statusMutation.mutate({ id: lead.id, status: "WON" });
      }
      return;
    }

    statusMutation.mutate({ id: lead.id, status: targetStatus });
  };

  return (
    <div className="flex gap-4 overflow-x-auto pb-4 pt-1 min-h-[68vh] scrollbar-thin">
      {STAGES.map((stage) => {
        const stageLeads = leads.filter((l) => l.status === stage.id);
        const stageValuePaise = stageLeads.reduce(
          (acc, curr) => acc + (curr.budgetPaise || curr.budgetMaxPaise || (curr.booking?.totalPaise ?? 0)),
          0
        );

        return (
          <div
            key={stage.id}
            className="flex flex-col w-[310px] shrink-0 rounded-2xl border border-border bg-surface-2/40 overflow-hidden shadow-xs"
          >
            {/* Column Header */}
            <div className={`p-3.5 border-b border-border ${stage.headerBg}`}>
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm">{stage.label}</span>
                <span className="flex size-6 items-center justify-center rounded-full bg-white font-mono text-xs font-extrabold text-foreground shadow-2xs">
                  {stageLeads.length}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs opacity-80">
                <span className="truncate">{stage.description}</span>
                {stageValuePaise > 0 && (
                  <span className="font-bold shrink-0">{rupees(stageValuePaise)}</span>
                )}
              </div>
            </div>

            {/* Column Cards Container */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 scrollbar-none">
              {stageLeads.length === 0 ? (
                <div className="py-12 text-center text-xs text-muted border-2 border-dashed border-border/60 rounded-xl">
                  No deals in this stage
                </div>
              ) : (
                stageLeads.map((lead) => {
                  const budgetAmount = lead.budgetPaise || lead.budgetMaxPaise;
                  const isVip = Boolean(budgetAmount && budgetAmount >= 10_000_000); // >= 1 Lakh
                  const sla = getSlaStatus(lead.createdAt, lead.firstResponseAt);

                  return (
                    <div
                      key={lead.id}
                      className={cx(
                        "group relative rounded-xl border border-border bg-white p-3.5 shadow-card hover:border-primary/50 hover:shadow-md transition cursor-pointer",
                        isVip && "ring-1 ring-amber-400/40 bg-gradient-to-b from-amber-50/20 to-white"
                      )}
                    >
                      {/* Top Row: Customer Name & SLA / VIP Badge */}
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/leads/${lead.id}`}
                          className="font-bold text-sm text-foreground hover:text-primary transition truncate"
                        >
                          {lead.name || "Inquiry " + (lead.reference ?? "")}
                        </Link>

                        <div className="flex items-center gap-1 shrink-0">
                          {isVip && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                              <Sparkles size={10} /> VIP
                            </span>
                          )}
                          {stage.id === "NEW" && (
                            <span
                              className={cx(
                                "text-[10px] font-bold px-1.5 py-0.5 rounded border",
                                sla.overdue
                                  ? "bg-red-50 text-red-700 border-red-200 animate-pulse"
                                  : sla.tone === "warning"
                                  ? "bg-amber-50 text-amber-800 border-amber-200"
                                  : "bg-emerald-50 text-emerald-800 border-emerald-200"
                              )}
                            >
                              {sla.text}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Destination / Enquiry Title */}
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-foreground/90 font-medium truncate">
                        <Compass size={13} className="text-primary shrink-0" />
                        <span className="truncate">
                          {lead.productTitle || lead.destinationInterest || "Customized Travel Package"}
                        </span>
                      </div>

                      {/* Travel Dates & Pax */}
                      {(lead.travelFrom || lead.travellers) && (
                        <div className="mt-1 flex items-center gap-3 text-[11px] text-muted">
                          {lead.travelFrom && (
                            <span className="flex items-center gap-1">
                              <Calendar size={11} />
                              <span>{lead.travelFrom.slice(0, 10)}</span>
                            </span>
                          )}
                          {lead.travellers && (
                            <span className="flex items-center gap-1">
                              <Users size={11} />
                              <span>{lead.travellers} pax</span>
                            </span>
                          )}
                        </div>
                      )}

                      {/* Budget / Price & Booking Ref */}
                      <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between text-xs">
                        {budgetAmount ? (
                          <div className="font-extrabold text-foreground">
                            {rupees(budgetAmount)}
                          </div>
                        ) : lead.booking?.totalPaise ? (
                          <div className="font-extrabold text-emerald-800">
                            {rupees(lead.booking.totalPaise)}
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted italic">Budget open</span>
                        )}

                        {manager ? (
                          <LeadReassignDropdown
                            leadId={lead.id}
                            currentAssigneeId={lead.assigneeId}
                            currentAssigneeName={lead.assigneeName}
                            onReassigned={onRefresh}
                            compact
                          />
                        ) : (
                          <span className="text-[11px] text-muted truncate max-w-[120px]">
                            {lead.assigneeName ? `👤 ${lead.assigneeName.split(" ")[0]}` : "👥 Team Queue"}
                          </span>
                        )}
                      </div>

                      {/* Stage Advancement Quick Action & WhatsApp */}
                      <div className="mt-2 pt-2 border-t border-border/40 flex items-center justify-between gap-1">
                        {/* 1-Click WhatsApp Quick Action */}
                        <LeadWhatsAppAction
                          leadId={lead.id}
                          phone={lead.phone}
                          customerName={lead.name}
                          destination={lead.destinationInterest || lead.productTitle}
                          travelDates={lead.travelFrom ? `${lead.travelFrom} to ${lead.travelTo || ""}` : undefined}
                          travellers={lead.travellers}
                          staffName={staffName}
                          compact
                          onActivityLogged={onRefresh}
                        />

                        {/* Stage Mover Selector */}
                        <div className="flex items-center gap-1">
                          {stage.id === "NEW" && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleStageChange(lead, "CONTACTED");
                              }}
                              className="px-2 py-1 text-[11px] font-semibold rounded bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200 transition"
                            >
                              Contact
                            </button>
                          )}
                          {stage.id === "CONTACTED" && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleStageChange(lead, "QUOTED");
                              }}
                              className="px-2 py-1 text-[11px] font-semibold rounded bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 transition"
                            >
                              Send Quote
                            </button>
                          )}
                          {stage.id === "QUOTED" && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleStageChange(lead, "WON");
                              }}
                              className="px-2 py-1 text-[11px] font-semibold rounded bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200 transition"
                            >
                              Won 🏆
                            </button>
                          )}
                          {stage.id !== "LOST" && stage.id !== "WON" && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleStageChange(lead, "LOST");
                              }}
                              className="px-1.5 py-1 text-[10px] font-medium rounded text-slate-500 hover:bg-slate-100 transition"
                              title="Mark Lost"
                            >
                              Lost
                            </button>
                          )}
                          {manager && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingLead(lead);
                              }}
                              className="px-2 py-1 text-[11px] font-semibold rounded bg-surface-2 text-foreground hover:bg-border/60 transition cursor-pointer"
                              title="Admin Edit Lead"
                            >
                              Edit
                            </button>
                          )}
                          <Link
                            href={`/leads/${lead.id}`}
                            className="px-2 py-1 text-[11px] font-semibold rounded bg-surface-2 text-foreground hover:bg-border/60 transition"
                          >
                            Open
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}

      <EditLeadModal
        lead={editingLead}
        isOpen={!!editingLead}
        onClose={() => setEditingLead(null)}
        onSaved={onRefresh}
      />
    </div>
  );
}

