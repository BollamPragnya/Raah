"use client";

import { useState } from "react";
import {
  computeFieldDiffs,
  formatAuditNarrative,
  getAuditActionMeta,
  CATEGORY_LABELS,
  SEVERITY_CONFIG,
} from "@/lib/audit-dictionary";
import { Button, Card, cx } from "@/components/ui/kit";
import { dateTime } from "@/lib/format";
import { Shield, AlertTriangle, Info, ArrowRight, Code, Eye, Laptop, Clock, CheckCircle } from "lucide-react";

export interface AuditRecord {
  id: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  ip: string | null;
  correlationId: string | null;
  createdAt: string;
}

interface AuditDiffViewerProps {
  record: AuditRecord;
  actorName: string;
  onClose: () => void;
}

export function AuditDiffViewer({ record, actorName, onClose }: AuditDiffViewerProps) {
  const [viewMode, setViewMode] = useState<"visual" | "json">("visual");
  const meta = getAuditActionMeta(record.action);
  const categoryConfig = CATEGORY_LABELS[meta.category] || CATEGORY_LABELS.SYSTEM;
  const severityConfig = SEVERITY_CONFIG[meta.severity] || SEVERITY_CONFIG.INFO;
  const diffs = computeFieldDiffs(record.before, record.after);
  const narrative = formatAuditNarrative(
    record.action,
    actorName,
    record.entityType,
    record.entityId,
    record.before,
    record.after
  );

  return (
    <Card className="overflow-hidden border-2 border-border shadow-xl">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-surface-2 px-6 py-4">
        <div className="flex items-center gap-3">
          <div
            className={cx(
              "flex size-10 items-center justify-center rounded-xl border",
              categoryConfig.bg
            )}
          >
            {meta.severity === "CRITICAL" ? (
              <AlertTriangle className="size-5 text-red-600" />
            ) : meta.severity === "WARNING" ? (
              <Shield className="size-5 text-amber-600" />
            ) : (
              <Info className="size-5 text-blue-600" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-foreground">{meta.title}</h2>
              <span
                className={cx(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                  categoryConfig.bg,
                  categoryConfig.color
                )}
              >
                {categoryConfig.label}
              </span>
              <span
                className={cx(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                  severityConfig.badge
                )}
              >
                <span className={cx("size-1.5 rounded-full", severityConfig.dot)} />
                {severityConfig.label}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-xs text-muted">Action code: {record.action}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-border bg-surface p-0.5 text-xs">
            <button
              onClick={() => setViewMode("visual")}
              className={cx(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition",
                viewMode === "visual"
                  ? "bg-primary text-primary-fg shadow-sm"
                  : "text-muted hover:text-foreground"
              )}
            >
              <Eye className="size-3.5" />
              Human View
            </button>
            <button
              onClick={() => setViewMode("json")}
              className={cx(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition",
                viewMode === "json"
                  ? "bg-primary text-primary-fg shadow-sm"
                  : "text-muted hover:text-foreground"
              )}
            >
              <Code className="size-3.5" />
              Raw JSON
            </button>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      <div className="space-y-6 p-6">
        {/* Human Narrative Explanation Card */}
        <div className="rounded-xl border border-sky/30 bg-sky/5 p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-sky-800">
            What happened (Plain-English Summary)
          </h3>
          <p className="mt-1 text-sm font-medium leading-relaxed text-foreground">{narrative}</p>
        </div>

        {/* Audit Metadata Context Bar */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl border border-border bg-surface-2 p-3 text-xs">
          <div>
            <span className="text-muted block flex items-center gap-1">
              <Clock className="size-3.5" /> When
            </span>
            <span className="mt-0.5 font-semibold text-foreground block">
              {dateTime(record.createdAt)}
            </span>
          </div>
          <div>
            <span className="text-muted block">Performed By</span>
            <span className="mt-0.5 font-semibold text-foreground block truncate" title={record.actorId}>
              {actorName}
            </span>
          </div>
          <div>
            <span className="text-muted block">Target Record</span>
            <span className="mt-0.5 font-semibold text-foreground block truncate">
              {record.entityType} ({record.entityId.slice(0, 8)}...)
            </span>
          </div>
          <div>
            <span className="text-muted block flex items-center gap-1">
              <Laptop className="size-3.5" /> Origin IP
            </span>
            <span className="mt-0.5 font-mono text-foreground block truncate">
              {record.ip ?? "Internal System"}
            </span>
          </div>
        </div>

        {/* Change Content View */}
        {viewMode === "visual" ? (
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">
                Specific Field Changes ({diffs.length})
              </h3>
              {diffs.length === 0 && (
                <span className="text-xs text-muted">No state changes recorded</span>
              )}
            </div>

            {diffs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted">
                <CheckCircle className="mx-auto mb-2 size-6 text-emerald-500" />
                This event represents an instantaneous security or notification trigger (e.g. session revocation or export).
              </div>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border">
                {diffs.map((diff) => (
                  <div key={diff.field} className="p-4 transition hover:bg-surface-2/50">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-xs font-bold text-foreground">{diff.label}</span>
                      <span
                        className={cx(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          diff.type === "added"
                            ? "bg-emerald-100 text-emerald-800"
                            : diff.type === "removed"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-blue-100 text-blue-800"
                        )}
                      >
                        {diff.type === "added"
                          ? "+ Newly Set"
                          : diff.type === "removed"
                          ? "- Cleared"
                          : "Modified"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:items-center">
                      <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-2.5 text-xs text-rose-900">
                        <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-rose-600">
                          Previous Value
                        </span>
                        <div className="font-mono font-medium">{diff.oldValue}</div>
                      </div>

                      <div className="flex items-center gap-2">
                        <ArrowRight className="hidden sm:block size-4 shrink-0 text-muted" />
                        <div className="flex-1 rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5 text-xs text-emerald-900">
                          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                            New Value
                          </span>
                          <div className="font-mono font-bold">{diff.newValue}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-muted">
                  Before (Raw State)
                </span>
              </div>
              <pre className="max-h-96 overflow-auto rounded-xl border border-border bg-surface-2 p-3.5 font-mono text-xs text-foreground">
                {record.before == null ? "null" : JSON.stringify(record.before, null, 2)}
              </pre>
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-muted">
                  After (Resulting State)
                </span>
              </div>
              <pre className="max-h-96 overflow-auto rounded-xl border border-border bg-surface-2 p-3.5 font-mono text-xs text-foreground">
                {record.after == null ? "null" : JSON.stringify(record.after, null, 2)}
              </pre>
            </div>
          </div>
        )}

        {/* Security Traceability Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted">
          <span>Security Audit ID: {record.id}</span>
          <span>System Trace: {record.correlationId ?? "none"}</span>
        </div>
      </div>
    </Card>
  );
}

