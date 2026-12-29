"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  CheckCircle2,
  Clock,
  History,
  RotateCcw,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { useEffect } from "react";
import { Alert, Badge, Button, Spinner, cx } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface Revision {
  id: string;
  action: string;
  actorName: string | null;
  changed: Record<string, { from: unknown; to: unknown }> | null;
  note: string | null;
  createdAt: string;
}

interface HistoricalRule {
  id: string;
  name: string;
  scope?: string;
  productType?: string | null;
  kind?: string;
  valueBps?: number | null;
  flatPaise?: number | null;
  code?: string;
  region?: string;
  rateBps?: number;
  effectiveFrom: string;
  effectiveTo: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  type: "markup" | "tax";
  canonicalName: string;
  currentRule: HistoricalRule;
  allVersions: HistoricalRule[];
}

function showValue(rule: HistoricalRule): string {
  if (rule.rateBps !== undefined) return `${rule.rateBps / 100}%`;
  if (rule.kind === "PERCENT") return `${(rule.valueBps ?? 0) / 100}%`;
  return rupees(rule.flatPaise ?? 0);
}

const ACTION_LABELS: Record<string, string> = {
  created: "Initial rule created",
  superseded: "Replaced by a newer version",
  ended: "Stopped / Deactivated",
  restored: "Restored to active service",
};

export function VersionHistoryDrawer({
  open,
  onClose,
  type,
  canonicalName,
  currentRule,
  allVersions,
}: Props) {
  const qc = useQueryClient();

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  // Query audit revision logs for the active rule
  const auditQuery = useQuery({
    queryKey: ["pricing-history", type, currentRule?.id],
    queryFn: () =>
      currentRule?.id
        ? api<Revision[]>(`admin/pricing/${type}/${currentRule.id}/history`)
        : Promise.resolve([]),
    enabled: open && !!currentRule?.id,
  });

  const restoreMutation = useMutation({
    mutationFn: (id: string) =>
      api(`admin/pricing/markup-rules/${id}/restore`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["pricing-rules"] });
      onClose();
    },
  });

  if (!open || !currentRule) return null;

  const isCurrentActive =
    !currentRule.effectiveTo || new Date(currentRule.effectiveTo) > new Date();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-foreground/40 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-border p-5 bg-surface-2/50">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-primary-soft text-primary font-bold text-xs uppercase">
                {type === "markup" ? "Markup" : "Tax"} Rule
              </span>
              <h2 id="drawer-title" className="text-lg font-bold text-foreground">
                {canonicalName}
              </h2>
            </div>
            <p className="mt-1 text-xs text-muted">
              {currentRule.scope ? `${currentRule.scope} • ` : ""}
              {currentRule.productType ? `${currentRule.productType} • ` : ""}
              {allVersions.length} total revision{allVersions.length > 1 ? "s" : ""} on record
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history drawer"
            className="p-1.5 rounded-lg text-muted hover:bg-surface-2 hover:text-foreground transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6 scrollbar-thin">
          {/* Active Version Card */}
          <div className="rounded-2xl border-2 border-emerald-500/20 bg-emerald-50/40 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-full bg-emerald-600 text-white">
                  <CheckCircle2 size={16} />
                </span>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                    Currently In Force (Active)
                  </div>
                  <div className="text-base font-extrabold text-foreground">
                    Value: {showValue(currentRule)}
                  </div>
                </div>
              </div>
              <Badge tone={isCurrentActive ? "success" : "neutral"}>
                {isCurrentActive ? "Active" : "Archived"}
              </Badge>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted border-t border-emerald-200/60 pt-3">
              <div>
                <span className="block font-medium text-foreground">Effective From:</span>
                {dateTime(currentRule.effectiveFrom)}
              </div>
              <div>
                <span className="block font-medium text-foreground">Effective Until:</span>
                {currentRule.effectiveTo ? dateTime(currentRule.effectiveTo) : "Present (Ongoing)"}
              </div>
            </div>
          </div>

          {/* Timeline of Revisions */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <History size={16} className="text-primary" />
                <span>Version Timeline &amp; Replaced History</span>
              </h3>
              <span className="text-xs text-muted">Chronological order</span>
            </div>

            <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-border">
              {allVersions.map((v, index) => {
                const isLatest = index === 0;
                const isLive = !v.effectiveTo || new Date(v.effectiveTo) > new Date();

                return (
                  <div key={v.id} className="relative group">
                    {/* Timeline Node Dot */}
                    <div
                      className={cx(
                        "absolute -left-6 top-1.5 size-5 rounded-full border-2 bg-white flex items-center justify-center transition",
                        isLive
                          ? "border-emerald-500 text-emerald-600 ring-4 ring-emerald-50"
                          : "border-border text-muted"
                      )}
                    >
                      <div
                        className={cx(
                          "size-2 rounded-full",
                          isLive ? "bg-emerald-600" : "bg-muted/60"
                        )}
                      />
                    </div>

                    {/* Revision Card */}
                    <div
                      className={cx(
                        "rounded-xl border p-3.5 transition",
                        isLive
                          ? "border-emerald-200 bg-emerald-50/30"
                          : "border-border bg-surface-2/40 hover:bg-surface-2"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-foreground bg-white px-2 py-0.5 rounded border border-border">
                            v{allVersions.length - index}
                          </span>
                          <span className="font-semibold text-sm text-foreground">
                            Rate: {showValue(v)}
                          </span>
                        </div>
                        <Badge tone={isLive ? "success" : "neutral"}>
                          {isLive ? "In force" : "Replaced"}
                        </Badge>
                      </div>

                      <div className="mt-2 text-xs text-muted flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="flex items-center gap-1">
                          <Calendar size={12} />
                          <span>From: {date(v.effectiveFrom)}</span>
                        </span>
                        {v.effectiveTo && (
                          <span className="flex items-center gap-1">
                            <Clock size={12} />
                            <span>Replaced: {date(v.effectiveTo)}</span>
                          </span>
                        )}
                      </div>

                      {/* Action buttons if replaced */}
                      {!isLive && type === "markup" && (
                        <div className="mt-3 pt-2.5 border-t border-border/60 flex items-center justify-between">
                          <span className="text-[11px] text-muted italic">
                            Superseded historical version
                          </span>
                          <Button
                            variant="secondary"
                            onClick={async () => {
                              if (
                                await confirmDialog(
                                  `Rollback to version ${allVersions.length - index} (${showValue(v)})? This will restore this rate for all new bookings immediately.`
                                )
                              ) {
                                restoreMutation.mutate(v.id);
                              }
                            }}
                            className="text-xs h-7 px-2.5"
                          >
                            <RotateCcw size={12} className="mr-1" />
                            Rollback to this
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Audit Logs / Who Changed What */}
          {auditQuery.data && auditQuery.data.length > 0 && (
            <div className="border-t border-border pt-5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-2">
                Detailed Change Audit Logs
              </h4>
              <div className="space-y-2">
                {auditQuery.data.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-lg border border-border/80 bg-white p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-foreground">
                        {ACTION_LABELS[rev.action] ?? rev.action}
                      </span>
                      <span className="text-muted">{dateTime(rev.createdAt)}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-muted">
                      <User size={12} />
                      <span>{rev.actorName ?? "Staff Administrator"}</span>
                    </div>
                    {rev.note && (
                      <p className="mt-1.5 text-[11px] bg-surface-2 p-1.5 rounded text-foreground italic">
                        &ldquo;{rev.note}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {restoreMutation.error && (
            <Alert>{errorText(restoreMutation.error)}</Alert>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-border p-4 bg-surface-2/60 flex items-center justify-between">
          <span className="text-xs text-muted">
            All prices on issued quotes stay locked forever.
          </span>
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}

