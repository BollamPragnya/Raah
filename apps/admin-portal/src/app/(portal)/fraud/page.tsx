"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  Globe,
  Info,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  User,
  Users,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, cx, Field, Input, Select, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees } from "@/lib/format";

interface RiskReason {
  rule: string;
  points: number;
  detail: string;
}

interface RiskScoreData {
  id: string;
  bookingId: string;
  userId: string;
  score: number;
  decision: "ALLOW" | "REVIEW" | "BLOCK";
  signals: RiskReason[];
  phone?: string | null;
  device?: string | null;
  ip?: string | null;
  amountPaise: number;
  createdAt: string;
}

interface BookingData {
  id: string;
  ref: string;
  status: string;
  totalPaise: number;
  paidPaise: number;
  tripStartDate?: string | null;
  tripEndDate?: string | null;
  category?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  createdAt: string;
  items?: Array<{ id: string; title: string; productType: string; totalPaise: number }>;
  travellers?: Array<{ id: string; firstName: string; lastName: string }>;
  user?: { id: string; name: string | null; email: string | null; phone: string | null; createdAt: string };
}

interface FraudReviewCase {
  id: string;
  bookingId: string;
  riskScoreId: string;
  status: "OPEN" | "APPROVED" | "REJECTED";
  reviewerId?: string | null;
  notes?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
  risk?: RiskScoreData;
  booking?: BookingData;
  reviewer?: { id: string; name: string | null; email: string | null };
}

interface FraudStats {
  openCount: number;
  urgentCount: number;
  criticalCount: number;
  totalAtRiskPaise: number;
  approvedToday: number;
  rejectedToday: number;
}

const reasonsOf = (r: unknown): RiskReason[] => {
  if (!r) return [];
  if (Array.isArray(r)) {
    return r.map((item) => {
      if (typeof item === "object" && item !== null && "rule" in item) {
        return item as RiskReason;
      }
      return { rule: "SIGNAL", points: 10, detail: String(item) };
    });
  }
  return [];
};

/** Formats departure urgency (e.g. "In 4 hours", "Tomorrow", "In 12 days") */
function formatUrgency(departureDate?: string | null): { text: string; urgent: boolean } {
  if (!departureDate) return { text: "Date not specified", urgent: false };
  const dep = new Date(departureDate).getTime();
  const diffHours = (dep - Date.now()) / (3600 * 1000);
  if (diffHours < 0) return { text: "Departed", urgent: false };
  if (diffHours <= 6) return { text: `Departs in ${Math.max(1, Math.round(diffHours))}h!`, urgent: true };
  if (diffHours <= 24) return { text: "Departs within 24h", urgent: true };
  if (diffHours <= 48) return { text: "Departs tomorrow", urgent: false };
  const days = Math.round(diffHours / 24);
  return { text: `Departs in ${days} days`, urgent: false };
}

export default function FraudPage() {
  const qc = useQueryClient();

  // Filters & Search
  const [status, setStatus] = useState<"OPEN" | "APPROVED" | "REJECTED">("OPEN");
  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<"ALL" | "CRITICAL" | "HIGH" | "MODERATE">("ALL");

  // Slide-over Drawer
  const [activeCase, setActiveCase] = useState<FraudReviewCase | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [copiedRef, setCopiedRef] = useState(false);

  // Queries
  const queueQuery = useQuery({
    queryKey: ["fraud", "queue", status],
    queryFn: () => api<FraudReviewCase[]>("admin/fraud/queue", { query: { status } }),
  });

  const statsQuery = useQuery({
    queryKey: ["fraud", "stats"],
    queryFn: () => api<FraudStats>("admin/fraud/stats"),
  });

  // Resolve Mutation
  const resolveMutation = useMutation({
    mutationFn: ({ bookingId, decision, notes }: { bookingId: string; decision: "approve" | "reject"; notes?: string }) =>
      api(`admin/fraud/queue/${bookingId}/resolve`, {
        method: "POST",
        body: { decision, notes: notes?.trim() || undefined },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fraud"] });
      setActiveCase(null);
      setResolutionNotes("");
    },
  });

  // Filtered Queue
  const filteredCases = useMemo(() => {
    if (!queueQuery.data) return [];
    const q = search.trim().toLowerCase();

    return queueQuery.data.filter((item) => {
      const score = item.risk?.score ?? 0;

      // Tier Filter
      if (tierFilter === "CRITICAL" && score < 80) return false;
      if (tierFilter === "HIGH" && (score < 65 || score >= 80)) return false;
      if (tierFilter === "MODERATE" && (score < 50 || score >= 65)) return false;

      // Search Filter
      if (q) {
        const matchesRef = item.booking?.ref.toLowerCase().includes(q) || item.bookingId.toLowerCase().includes(q);
        const matchesName = item.booking?.user?.name?.toLowerCase().includes(q) || false;
        const matchesEmail =
          item.booking?.contactEmail?.toLowerCase().includes(q) ||
          item.booking?.user?.email?.toLowerCase().includes(q) ||
          false;
        const matchesPhone =
          item.booking?.contactPhone?.includes(q) ||
          item.booking?.user?.phone?.includes(q) ||
          item.risk?.phone?.includes(q) ||
          false;
        const matchesRules =
          reasonsOf(item.risk?.signals).some(
            (r) => r.rule.toLowerCase().includes(q) || r.detail.toLowerCase().includes(q)
          );

        if (!matchesRef && !matchesName && !matchesEmail && !matchesPhone && !matchesRules) {
          return false;
        }
      }

      return true;
    });
  }, [queueQuery.data, search, tierFilter]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* PAGE HEADER */}
      <PageHeader
        title="Fraud review"
        subtitle="Forensic transaction analysis, anti-chargeback risk assessment, and manual ticketing authorization."
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              qc.invalidateQueries({ queryKey: ["fraud"] });
            }}
            className="gap-1.5 !px-3 !py-1.5 text-xs"
          >
            <RefreshCw className={cx("size-3.5", queueQuery.isFetching && "animate-spin")} />
            Sync Queue
          </Button>
        }
      />

      {/* RISK EXPOSURE HUD (METRICS BANNER) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Cases Needing Review */}
        <Card className="flex items-center gap-4 p-4 border border-border shadow-xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Clock className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-2xl font-bold text-foreground">
                {statsQuery.data?.openCount ?? queueQuery.data?.length ?? 0}
              </span>
              {(statsQuery.data?.urgentCount ?? 0) > 0 && (
                <span className="rounded-full bg-rose-500/10 text-rose-600 px-1.5 py-0.2 text-[10px] font-bold border border-rose-500/20">
                  {statsQuery.data?.urgentCount} urgent
                </span>
              )}
            </div>
            <div className="text-xs font-medium text-muted">Awaiting Investigation</div>
          </div>
        </Card>

        {/* Capital on Hold */}
        <Card className="flex items-center gap-4 p-4 border border-border shadow-xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <CreditCard className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="text-2xl font-bold text-foreground">
              {rupees(statsQuery.data?.totalAtRiskPaise ?? 0)}
            </div>
            <div className="text-xs font-medium text-muted">Protected Value on Hold</div>
          </div>
        </Card>

        {/* Critical Threat Level */}
        <Card className="flex items-center gap-4 p-4 border border-border shadow-xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
            <ShieldAlert className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="text-2xl font-bold text-foreground">
              {statsQuery.data?.criticalCount ?? 0}
            </div>
            <div className="text-xs font-medium text-muted">Critical Threats (Score ≥ 80)</div>
          </div>
        </Card>

        {/* 24h Resolutions */}
        <Card className="flex items-center gap-4 p-4 border border-border shadow-xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-2xl font-bold text-foreground">
              <span>{statsQuery.data?.approvedToday ?? 0}</span>
              <span className="text-xs font-normal text-muted">appr</span>
              <span className="text-muted/40">/</span>
              <span className="text-rose-600">{statsQuery.data?.rejectedToday ?? 0}</span>
              <span className="text-xs font-normal text-muted">blkd</span>
            </div>
            <div className="text-xs font-medium text-muted">Resolved Today</div>
          </div>
        </Card>
      </div>

      {/* WORKFLOW BANNER */}
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5 text-xs text-muted flex items-start gap-3">
        <Shield className="size-4 shrink-0 text-primary mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-foreground">Ticketing Hold Protocol & Fraud Mitigation</p>
          <p>
            Bookings flagged with risk scores between <strong>50 and 89</strong> are temporarily halted before supplier ticketing.
            Approving a case releases tickets to the customer. Rejecting a case terminates holds and triggers automated payment reversal.
          </p>
        </div>
      </div>

      {/* STATUS TABS & SEARCH TOOLBAR */}
      <Card className="space-y-3 p-4 border border-border shadow-card">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Status Tabs */}
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "OPEN" as const, label: "Needs Review", count: statsQuery.data?.openCount },
                { id: "APPROVED" as const, label: "Approved Cases", count: undefined },
                { id: "REJECTED" as const, label: "Blocked & Refunded", count: undefined },
              ]
            ).map((tab) => {
              const active = status === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setStatus(tab.id);
                    setTierFilter("ALL");
                  }}
                  className={cx(
                    "inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition border",
                    active
                      ? "bg-primary text-primary-fg border-primary shadow-xs"
                      : "bg-surface border-border text-muted hover:text-foreground"
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && tab.count > 0 && (
                    <span
                      className={cx(
                        "rounded-full px-1.5 py-0.2 text-[10px] font-bold",
                        active ? "bg-white/20 text-white" : "bg-amber-500/10 text-amber-600"
                      )}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Search input */}
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, customer, phone, rule..."
              className="pl-9 pr-8 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>

        {/* TIER FILTER PILLS */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
          <span className="text-xs font-semibold text-muted mr-1.5 flex items-center gap-1">
            <Filter className="size-3.5" /> Risk Severity:
          </span>
          {[
            { id: "ALL", label: "All Tiers" },
            { id: "CRITICAL", label: "Critical (80–100)" },
            { id: "HIGH", label: "High (65–79)" },
            { id: "MODERATE", label: "Moderate (50–64)" },
          ].map((tab) => {
            const active = tierFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTierFilter(tab.id as typeof tierFilter)}
                className={cx(
                  "px-2.5 py-1 rounded-lg text-xs font-medium transition border",
                  active
                    ? "bg-surface text-foreground font-semibold border-2 border-primary shadow-xs"
                    : "bg-surface border-border text-muted hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </Card>

      {/* MAIN INVESTIGATION QUEUE TABLE */}
      {queueQuery.isLoading ? (
        <div className="space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
          <Skeleton className="h-8" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : queueQuery.error ? (
        <Alert tone="danger">{errorText(queueQuery.error)}</Alert>
      ) : filteredCases.length === 0 ? (
        <Card className="p-12 text-center border border-border shadow-card">
          <ShieldCheck className="mx-auto size-12 text-emerald-500 mb-3" />
          <h3 className="font-semibold text-foreground text-base">
            {status === "OPEN" ? "No Fraud Review Cases Pending" : `No ${status.toLowerCase()} cases`}
          </h3>
          <p className="text-xs text-muted mt-1 max-w-md mx-auto">
            {status === "OPEN"
              ? "All recent checkouts have cleared automated risk scoring without requiring human intervention."
              : "No transactions match your current search and risk tier filters."}
          </p>
        </Card>
      ) : (
        <div className="admin-data-table overflow-x-auto rounded-2xl border border-border bg-surface shadow-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-surface-2/70 text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-bold">
                  Booking & Customer
                </th>
                <th scope="col" className="px-4 py-3 font-bold">
                  Trip / Route
                </th>
                <th scope="col" className="px-4 py-3 font-bold">
                  Amount
                </th>
                <th scope="col" className="px-4 py-3 font-bold">
                  Risk Score
                </th>
                <th scope="col" className="px-4 py-3 font-bold">
                  Triggered Signals
                </th>
                <th scope="col" className="px-4 py-3 font-bold">
                  Urgency / Departure
                </th>
                <th scope="col" className="px-4 py-3 font-bold text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filteredCases.map((item) => {
                const score = item.risk?.score ?? 0;
                const reasons = reasonsOf(item.risk?.signals);
                const urgency = formatUrgency(item.booking?.tripStartDate);
                const isCritical = score >= 80;
                const isHigh = score >= 65 && score < 80;

                return (
                  <tr key={item.id} className="transition-colors hover:bg-primary-soft/40">
                    {/* Booking & Customer */}
                    <td className="px-4 py-3.5">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-foreground">
                          <span>{item.booking?.ref || item.bookingId.slice(0, 8)}</span>
                        </div>
                        <div className="font-semibold text-foreground text-xs">
                          {item.booking?.user?.name || "Customer Account"}
                        </div>
                        <div className="text-[11px] text-muted">
                          {item.booking?.contactPhone || item.booking?.contactEmail || item.risk?.phone || "No contact"}
                        </div>
                      </div>
                    </td>

                    {/* Trip / Route */}
                    <td className="px-4 py-3.5">
                      <div className="space-y-0.5 max-w-xs">
                        <div className="font-medium text-xs text-foreground truncate">
                          {item.booking?.items?.[0]?.title || item.booking?.category || "Travel Service"}
                        </div>
                        <div className="text-[11px] text-muted">
                          {item.booking?.travellers?.length
                            ? `${item.booking.travellers.length} traveller(s)`
                            : "Standard booking"}
                        </div>
                      </div>
                    </td>

                    {/* Amount */}
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-xs text-foreground">
                        {rupees(item.risk?.amountPaise ?? item.booking?.totalPaise ?? 0)}
                      </div>
                      <div className="text-[10px] text-emerald-600 font-medium">Payment authorized</div>
                    </td>

                    {/* Risk Score */}
                    <td className="px-4 py-3.5">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cx(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold",
                              isCritical
                                ? "bg-rose-500/10 text-rose-600 border border-rose-500/20"
                                : isHigh
                                ? "bg-amber-500/10 text-amber-600 border border-amber-500/20"
                                : "bg-yellow-500/10 text-yellow-700 border border-yellow-500/20"
                            )}
                          >
                            <ShieldAlert className="size-3" />
                            {score} / 100
                          </span>
                        </div>
                        {/* Mini score meter */}
                        <div className="h-1.5 w-20 rounded-full bg-surface-2 overflow-hidden">
                          <div
                            className={cx(
                              "h-full rounded-full",
                              isCritical ? "bg-rose-500" : isHigh ? "bg-amber-500" : "bg-yellow-500"
                            )}
                            style={{ width: `${Math.min(100, score)}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Triggered Signals */}
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap gap-1 max-w-sm">
                        {reasons.slice(0, 2).map((r, idx) => (
                          <span
                            key={idx}
                            title={r.detail}
                            className="inline-block rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-foreground border border-border"
                          >
                            {r.rule.replace(/_/g, " ")} (+{r.points})
                          </span>
                        ))}
                        {reasons.length > 2 && (
                          <span
                            className="text-[10px] text-muted font-semibold self-center"
                            title={reasons.map((x) => x.rule).join(", ")}
                          >
                            +{reasons.length - 2} more
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Departure Urgency */}
                    <td className="px-4 py-3.5">
                      <div className="space-y-0.5">
                        <div
                          className={cx(
                            "text-xs font-semibold flex items-center gap-1",
                            urgency.urgent ? "text-rose-600 animate-pulse font-bold" : "text-foreground"
                          )}
                        >
                          <Clock className="size-3" />
                          {urgency.text}
                        </div>
                        <div className="text-[10px] text-muted">Flagged {dateTime(item.createdAt)}</div>
                      </div>
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3.5 text-right">
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setActiveCase(item);
                          setResolutionNotes(item.notes || "");
                        }}
                        className="gap-1 !px-3 !py-1.5 text-xs font-semibold"
                      >
                        <Eye className="size-3.5" />
                        Inspect Case
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* FORENSIC EVIDENCE SLIDE-OVER DRAWER */}
      {activeCase && (
        <div className="fixed inset-0 z-50 overflow-hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity"
            onClick={() => setActiveCase(null)}
          />

          {/* Slide-over panel */}
          <div className="fixed inset-y-0 right-0 flex max-w-full pl-10">
            <div className="w-screen max-w-2xl bg-surface border-l border-border shadow-2xl flex flex-col">
              {/* Drawer Header */}
              <div className="flex items-center justify-between border-b border-border p-5 bg-surface-2/40">
                <div className="flex items-center gap-3">
                  <div
                    className={cx(
                      "flex size-11 items-center justify-center rounded-xl",
                      (activeCase.risk?.score ?? 0) >= 80
                        ? "bg-rose-500/10 text-rose-600"
                        : "bg-amber-500/10 text-amber-600"
                    )}
                  >
                    <ShieldAlert className="size-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-foreground text-base">
                        Case #{activeCase.id.slice(0, 8)}
                      </h3>
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-surface border border-border">
                        {activeCase.booking?.ref || activeCase.bookingId.slice(0, 8)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(activeCase.booking?.ref || activeCase.bookingId)}
                        className="text-muted hover:text-foreground"
                        title="Copy reference"
                      >
                        {copiedRef ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                      </button>
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                      Flagged on {dateTime(activeCase.createdAt)} · Risk Score {activeCase.risk?.score ?? "?"} / 100
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCase(null)}
                  className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
                >
                  <X className="size-5" />
                </button>
              </div>

              {/* Drawer Content */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* 1. Transaction Overview Banner */}
                <div className="rounded-xl border border-border bg-surface-2/50 p-4 grid grid-cols-3 gap-3 text-center">
                  <div>
                    <div className="text-[11px] font-medium text-muted uppercase">Authorized Amount</div>
                    <div className="text-base font-bold text-foreground mt-0.5">
                      {rupees(activeCase.risk?.amountPaise ?? activeCase.booking?.totalPaise ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-muted uppercase">Trip Departure</div>
                    <div className="text-xs font-bold text-foreground mt-1">
                      {formatUrgency(activeCase.booking?.tripStartDate).text}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-muted uppercase">Case Status</div>
                    <div className="mt-0.5">
                      <Badge
                        tone={
                          activeCase.status === "APPROVED"
                            ? "success"
                            : activeCase.status === "REJECTED"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {activeCase.status === "OPEN" ? "Awaiting Review" : activeCase.status}
                      </Badge>
                    </div>
                  </div>
                </div>

                {/* 2. Triggered Risk Rules & Evidence Points */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                      <Zap className="size-3.5 text-amber-500" /> Risk Signals & Evidence Breakdown
                    </label>
                    <span className="text-xs font-bold text-foreground">
                      Total Points: {activeCase.risk?.score ?? 0}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {reasonsOf(activeCase.risk?.signals).map((reason, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-border bg-surface p-3.5 flex items-start gap-3 shadow-xs"
                      >
                        <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 font-bold text-xs mt-0.5">
                          +{reason.points}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-foreground uppercase tracking-wide">
                            {reason.rule.replace(/_/g, " ")}
                          </div>
                          <p className="text-xs text-muted mt-0.5">{reason.detail}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Forensic Side-by-Side Comparison */}
                <div className="space-y-3 pt-2 border-t border-border">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <Info className="size-3.5 text-primary" /> Forensic Identity & Network Attributes
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    {/* Device & IP */}
                    <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <Smartphone className="size-3.5 text-muted" /> Device & Geolocation
                      </div>
                      <div className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="text-muted">Client IP:</span>
                          <span className="font-mono font-semibold">{activeCase.risk?.ip || "Masked / VPN"}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">Device Fingerprint:</span>
                          <span className="font-mono font-semibold text-[11px]">
                            {activeCase.risk?.device ? activeCase.risk.device.slice(0, 10) + "..." : "Unknown"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Contact & Account */}
                    <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <User className="size-3.5 text-muted" /> Customer Account Profile
                      </div>
                      <div className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="text-muted">Account Name:</span>
                          <span className="font-semibold truncate">{activeCase.booking?.user?.name || "Customer"}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">Phone:</span>
                          <span className="font-mono">{activeCase.booking?.contactPhone || activeCase.risk?.phone || "-"}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">Registered:</span>
                          <span>
                            {activeCase.booking?.user?.createdAt ? date(activeCase.booking.user.createdAt) : "Today"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Passenger Manifest */}
                  {activeCase.booking?.travellers && activeCase.booking.travellers.length > 0 && (
                    <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                        <span className="flex items-center gap-1.5">
                          <Users className="size-3.5 text-muted" /> Passenger Manifest
                        </span>
                        <span className="text-muted font-normal text-[11px]">
                          {activeCase.booking.travellers.length} traveller(s)
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {activeCase.booking.travellers.map((pax) => (
                          <span
                            key={pax.id}
                            className="inline-flex items-center gap-1 rounded bg-surface-2 px-2 py-1 text-xs font-medium text-foreground border border-border"
                          >
                            {pax.firstName} {pax.lastName}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Investigation Decision & Notes */}
                <div className="space-y-3 pt-2 border-t border-border">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <FileText className="size-3.5 text-primary" /> Investigator Notes & Decision Audit
                  </label>

                  {activeCase.status === "OPEN" ? (
                    <div className="space-y-2">
                      <Field
                        label="Resolution Notes (Recommended for Audit)"
                        hint="Record reasons, customer verification calls, or bank confirmation."
                      >
                        <textarea
                          rows={3}
                          value={resolutionNotes}
                          onChange={(e) => setResolutionNotes(e.target.value)}
                          placeholder="e.g. Verified Aadhaar and passport copy with customer on phone. Card belongs to spouse travelling together."
                          className="w-full rounded-xl border border-border bg-surface p-3 text-xs text-foreground focus:border-primary focus:outline-none"
                        />
                      </Field>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border bg-surface-2/40 p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between font-semibold text-foreground">
                        <span>Resolved by: {activeCase.reviewer?.name || activeCase.reviewer?.email || "Reviewer"}</span>
                        <span>{activeCase.resolvedAt ? dateTime(activeCase.resolvedAt) : ""}</span>
                      </div>
                      <p className="text-muted italic">
                        {activeCase.notes ? `"${activeCase.notes}"` : "No investigation notes recorded."}
                      </p>
                    </div>
                  )}
                </div>

                {resolveMutation.error && <Alert tone="danger">{errorText(resolveMutation.error)}</Alert>}
              </div>

              {/* Drawer Footer Actions */}
              <div className="flex items-center justify-between border-t border-border p-4 bg-surface-2/30">
                <Button variant="ghost" onClick={() => setActiveCase(null)}>
                  Close
                </Button>

                {activeCase.status === "OPEN" && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="danger"
                      loading={resolveMutation.isPending && resolveMutation.variables?.decision === "reject"}
                      onClick={() =>
                        resolveMutation.mutate({
                          bookingId: activeCase.bookingId,
                          decision: "reject",
                          notes: resolutionNotes,
                        })
                      }
                      className="gap-1.5 !px-4 !py-2 text-xs font-bold"
                    >
                      <XCircle className="size-4" />
                      Decline & Refund
                    </Button>
                    <Button
                      variant="primary"
                      loading={resolveMutation.isPending && resolveMutation.variables?.decision === "approve"}
                      onClick={() =>
                        resolveMutation.mutate({
                          bookingId: activeCase.bookingId,
                          decision: "approve",
                          notes: resolutionNotes,
                        })
                      }
                      className="gap-1.5 !px-4 !py-2 text-xs font-bold"
                    >
                      <CheckCircle2 className="size-4" />
                      Authorize & Issue Tickets
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
