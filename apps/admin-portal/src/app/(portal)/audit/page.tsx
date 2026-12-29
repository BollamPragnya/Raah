"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Button, Card, Field, Input } from "@/components/ui/kit";
import { useStaff } from "@/hooks/use-staff";
import { api, errorText } from "@/lib/api";
import { auditParams, EMPTY_AUDIT_FILTERS } from "@/lib/audit-query";
import { dateTime } from "@/lib/format";
import { tabFetch } from "@/lib/tab-fetch";
import {
  AuditCategory,
  AuditSeverity,
  CATEGORY_LABELS,
  SEVERITY_CONFIG,
  getAuditActionMeta,
  formatAuditNarrative,
} from "@/lib/audit-dictionary";
import { AuditDiffViewer, AuditRecord } from "@/components/audit/audit-diff-viewer";
import { Download, Filter, RotateCcw, ShieldAlert, Sparkles, User, Layers, Calendar } from "lucide-react";

interface AuditRow {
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

interface AuditPage {
  items: AuditRow[];
  nextCursor: string | null;
}

const PAGE_SIZE = 50;

const CATEGORY_PREFIX_MAP: Record<string, string> = {
  ALL: "",
  SECURITY: "identity",
  BOOKINGS: "booking",
  PAYMENTS: "payment",
  CATALOGUE: "catalogue",
  PRICING: "pricing",
  CRM: "crm",
  OFFERS: "offers",
  TENANTS: "tenant",
  PARTNERS: "partner",
};

export default function AuditPage() {
  const staff = useStaff();
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [selectedSeverity, setSelectedSeverity] = useState<string>("ALL");
  const [datePreset, setDatePreset] = useState<string>("ALL");
  const [filters, setFilters] = useState(EMPTY_AUDIT_FILTERS);
  const [applied, setApplied] = useState(filters);
  const [open, setOpen] = useState<AuditRecord | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const q = useInfiniteQuery({
    queryKey: ["audit", applied],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<AuditPage>(`admin/audit?${auditParams(applied, { cursor: pageParam, limit: PAGE_SIZE })}`),
    getNextPageParam: (last) => last.nextCursor,
  });

  const rawRows = q.data?.pages.flatMap((p) => p.items) ?? [];

  // Filter client-side by severity if requested
  const rows = rawRows.filter((r) => {
    if (selectedSeverity === "ALL") return true;
    const meta = getAuditActionMeta(r.action);
    return meta.severity === selectedSeverity;
  });

  function applyCategory(cat: string) {
    setSelectedCategory(cat);
    const prefix = CATEGORY_PREFIX_MAP[cat] ?? "";
    const updated = { ...filters, action: prefix };
    setFilters(updated);
    setApplied(updated);
  }

  function applyDatePreset(preset: string) {
    setDatePreset(preset);
    const now = new Date();
    let from = "";
    let to = "";

    if (preset === "TODAY") {
      from = now.toISOString().slice(0, 10);
      to = from;
    } else if (preset === "7D") {
      const past = new Date(now.getTime() - 7 * 86_400_000);
      from = past.toISOString().slice(0, 10);
      to = now.toISOString().slice(0, 10);
    } else if (preset === "30D") {
      const past = new Date(now.getTime() - 30 * 86_400_000);
      from = past.toISOString().slice(0, 10);
      to = now.toISOString().slice(0, 10);
    }

    const updated = { ...filters, from, to };
    setFilters(updated);
    setApplied(updated);
  }

  function resetFilters() {
    setSelectedCategory("ALL");
    setSelectedSeverity("ALL");
    setDatePreset("ALL");
    setFilters(EMPTY_AUDIT_FILTERS);
    setApplied(EMPTY_AUDIT_FILTERS);
  }

  async function exportCsv() {
    setExporting(true);
    setExportError(null);
    try {
      const res = await tabFetch(`/api/bff/admin/audit/export?${auditParams(applied)}`, {
        credentials: "same-origin",
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : errorText(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit trail"
        subtitle="Immutable, plain-English record of every employee action, security event, and financial modification across Raah."
      >
        <Button variant="secondary" onClick={exportCsv} disabled={exporting}>
          <Download className="mr-1.5 size-4" />
          {exporting ? "Exporting..." : "Export CSV"}
        </Button>
      </PageHeader>

      {exportError && (
        <p role="alert" className="text-sm font-semibold text-red-600">
          {exportError}
        </p>
      )}

      {/* Guided Category Filter Ribbon */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-muted mr-1">
          Categories:
        </span>
        <button
          type="button"
          onClick={() => applyCategory("ALL")}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            selectedCategory === "ALL"
              ? "bg-primary text-primary-fg shadow-sm"
              : "border border-border bg-surface text-foreground hover:bg-surface-2"
          }`}
        >
          All Events
        </button>
        {Object.entries(CATEGORY_LABELS).map(([catKey, cat]) => (
          <button
            key={catKey}
            type="button"
            onClick={() => applyCategory(catKey)}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              selectedCategory === catKey
                ? "bg-primary text-primary-fg shadow-sm"
                : `border border-border bg-surface text-foreground hover:bg-surface-2`
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Comprehensive Guided Filter Controls */}
      <Card className="p-5">
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setApplied({ ...filters });
          }}
        >
          {/* Actor / Staff Picker */}
          <Field label="Performed By">
            <select
              className="admin-form-control w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              value={filters.actor}
              onChange={(e) => {
                const actor = e.target.value;
                setFilters((s) => ({ ...s, actor }));
                setApplied((s) => ({ ...s, actor }));
              }}
            >
              <option value="">Everyone (All Staff & System)</option>
              {staff.list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || s.email} ({s.roles.join(", ")})
                </option>
              ))}
            </select>
          </Field>

          {/* Severity Filter */}
          <Field label="Severity Level">
            <select
              className="admin-form-control w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              value={selectedSeverity}
              onChange={(e) => setSelectedSeverity(e.target.value)}
            >
              <option value="ALL">All Severities</option>
              <option value="CRITICAL">🔴 Critical Only (Deletions, Suspensions)</option>
              <option value="WARNING">🟡 Warnings & Changes (Passwords, Markups)</option>
              <option value="INFO">🔵 Info & Routine Updates</option>
            </select>
          </Field>

          {/* Date Presets */}
          <Field label="Timeframe">
            <select
              className="admin-form-control w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              value={datePreset}
              onChange={(e) => applyDatePreset(e.target.value)}
            >
              <option value="ALL">All Time</option>
              <option value="TODAY">Today Only</option>
              <option value="7D">Last 7 Days</option>
              <option value="30D">Last 30 Days</option>
            </select>
          </Field>

          {/* Entity Search (Optional) */}
          <Field label="Record ID / Entity">
            <Input
              placeholder="e.g. user, booking"
              spellCheck={false}
              value={filters.entity}
              onChange={(e) => setFilters((s) => ({ ...s, entity: e.target.value }))}
            />
          </Field>

          {/* Action Buttons */}
          <div className="flex gap-2">
            <Button type="submit" className="flex-1">
              <Filter className="mr-1 size-3.5" /> Filter
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={resetFilters}
              title="Reset all filters"
            >
              <RotateCcw className="size-4" />
            </Button>
          </div>
        </form>
      </Card>

      {/* Main Audit Trail Data Table */}
      <DataTable
        rows={rows}
        loading={q.isLoading}
        error={q.error}
        rowKey={(r) => r.id}
        empty="No audit entries match the selected filters"
        onRow={(r) => setOpen(r as AuditRecord)}
        columns={[
          {
            header: "When",
            cell: (r) => (
              <div>
                <span className="block font-semibold text-xs text-foreground">
                  {dateTime(r.createdAt)}
                </span>
                <span className="block text-[11px] text-muted">
                  {r.ip ? `IP: ${r.ip}` : "System Task"}
                </span>
              </div>
            ),
          },
          {
            header: "Who Did It",
            cell: (r) => {
              const name = staff.nameOf(r.actorId);
              return (
                <div className="flex items-center gap-2">
                  <div className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                    {name.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <span className="block font-medium text-xs text-foreground truncate max-w-40">
                      {name}
                    </span>
                    <span className="block font-mono text-[10px] text-muted truncate max-w-32">
                      {r.actorId.slice(0, 8)}...
                    </span>
                  </div>
                </div>
              );
            },
          },
          {
            header: "Event & Domain",
            cell: (r) => {
              const meta = getAuditActionMeta(r.action);
              const cat = CATEGORY_LABELS[meta.category] || CATEGORY_LABELS.SYSTEM;
              const sev = SEVERITY_CONFIG[meta.severity] || SEVERITY_CONFIG.INFO;

              return (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-xs text-foreground">{meta.title}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${cat.bg} ${cat.color}`}
                    >
                      {cat.label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${sev.badge}`}
                    >
                      <span className={`size-1.5 rounded-full ${sev.dot}`} />
                      {sev.label}
                    </span>
                  </div>
                </div>
              );
            },
          },
          {
            header: "Target Record",
            cell: (r) => (
              <div className="space-y-0.5">
                <span className="inline-block rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                  {r.entityType}
                </span>
                <span className="block font-mono text-[11px] text-muted">
                  {r.entityId.length > 12 ? `${r.entityId.slice(0, 8)}...` : r.entityId}
                </span>
              </div>
            ),
          },
          {
            header: "Plain-English Summary",
            cell: (r) => {
              const narrative = formatAuditNarrative(
                r.action,
                staff.nameOf(r.actorId),
                r.entityType,
                r.entityId,
                r.before,
                r.after
              );
              return (
                <p className="max-w-md text-xs leading-relaxed text-foreground truncate" title={narrative}>
                  {narrative}
                </p>
              );
            },
          },
          {
            header: "Action",
            cell: (r) => (
              <Button
                variant="secondary"
                className="text-xs px-2.5 py-1.5"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(r as AuditRecord);
                }}
              >
                Inspect Change
              </Button>
            ),
          },
        ]}
      />

      {q.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            onClick={() => q.fetchNextPage()}
            disabled={q.isFetchingNextPage}
          >
            {q.isFetchingNextPage ? "Loading more..." : "Load more entries"}
          </Button>
        </div>
      )}

      {/* Visual Diff Drawer / Detail Modal */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto">
            <AuditDiffViewer
              record={open}
              actorName={staff.nameOf(open.actorId)}
              onClose={() => setOpen(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
