"use client";

import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import {
  BarChart3,
  Download,
  Filter,
  House,
  LayoutGrid,
  List,
  MessageSquare,
  Mountain,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { DataTable, Pager } from "@/components/ui/data";
import { Select } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { useValidatedSearch } from "@/hooks/use-validated-search";
import { api, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";
import type { Lead } from "@/types/staff";
import { TEAM_LABEL } from "@/components/leads/labels";
import { NewLeadForm } from "@/components/leads/new-lead-form";
import { LeadKanban } from "@/components/leads/lead-kanban";
import { LeadWhatsAppAction } from "@/components/leads/lead-whatsapp-action";
import { LeadAnalytics } from "@/components/leads/lead-analytics";
import { EditLeadModal } from "@/components/leads/edit-lead-modal";
import { LeadReassignDropdown } from "@/components/leads/lead-reassign-dropdown";
import { AdminLeadsExecutive } from "@/components/leads/admin-leads-executive";
import "./leads.css";

const TABS = [
  { status: "", label: "All leads" },
  { status: "NEW", label: "New" },
  { status: "CONTACTED", label: "Contacted" },
  { status: "QUOTED", label: "Interested" },
  { status: "WON", label: "Converted" },
];

type LeadPage = { items: Lead[]; total: number; pageSize: number };
interface ConsultantItem {
  userId: string;
  name: string | null;
  email: string | null;
  openCount: number;
}
const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  return `"${(/^[=+@\-\t\r]/.test(text) ? "'" + text : text).replace(/"/g, '""')}"`;
};
const leadLabel = (status: string) =>
  TABS.find((t) => t.status === status)?.label ?? statusLabel(status);

export default function LeadsPage() {
  const { user, can } = useSession();
  const manager = can("ADMIN", "OPS_MANAGER");

  // View mode: 'executive' (default for admin/manager) vs 'kanban' (consultant pipeline) vs 'table' (audit ledger)
  const [displayMode, setDisplayMode] = useState<"executive" | "kanban" | "table">("executive");
  const [showAnalytics, setShowAnalytics] = useState(false);

  // Fall back to kanban for consultants without supervisory roles
  const activeDisplayMode = !manager && displayMode === "executive" ? "kanban" : displayMode;

  const [status, setStatus] = useState("");
  const [service, setService] = useState("");
  const [team, setTeam] = useState("");
  const [view, setView] = useState("all");
  const [triageScope, setTriageScope] = useState<"all" | "queue" | "sla" | "mine" | "due" | "later">("all");
  const [selectedConsultantId, setSelectedConsultantId] = useState("");
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);

  const [page, setPage] = useState(1);
  const search = useValidatedSearch("lead", "", () => setPage(1));
  const [filters, setFilters] = useState(false);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState("");

  // Consultant Pool query for supervisory triage & reassignments
  const { data: consultants = [] } = useQuery<ConsultantItem[]>({
    queryKey: ["consultants-pool"],
    queryFn: () => api<ConsultantItem[]>("ops/consultants"),
    staleTime: 60_000,
  });

  const scope = {
    q: search.applied || undefined,
    service: service && service !== "BOOKING_ENQUIRY" ? service : undefined,
    source: service === "BOOKING_ENQUIRY" ? service : undefined,
    team: team || undefined,
    mine: triageScope === "mine" || view === "mine" || undefined,
    queue: triageScope === "queue" || view === "queue" || undefined,
    slaOverdue: triageScope === "sla" ? true : undefined,
    assigneeId: selectedConsultantId || undefined,
    followUp:
      triageScope === "due" || triageScope === "later"
        ? triageScope
        : view === "due" || view === "later"
        ? view
        : undefined,
  };

  // Table view paginated query
  const query = useQuery({
    queryKey: ["leads", scope, status, page],
    queryFn: () =>
      api<LeadPage>("ops/leads", {
        query: { ...scope, status: status || undefined, page, pageSize: 8 },
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });

  // Kanban view query (loads up to 60 leads across stages)
  const kanbanQuery = useQuery({
    queryKey: ["leads-kanban", scope],
    queryFn: () =>
      api<LeadPage>("ops/leads", {
        query: { ...scope, pageSize: 60 },
      }),
    refetchInterval: 15_000,
  });

  const counts = useQueries({
    queries: TABS.map((tab) => ({
      queryKey: ["lead-counts", scope, tab.status],
      queryFn: () =>
        api<LeadPage>("ops/leads", {
          query: { ...scope, status: tab.status || undefined, pageSize: 1 },
        }),
      refetchInterval: 15_000,
    })),
  });

  const reset = () => setPage(1);

  const exportSpecificRows = (leadsToExport: Lead[]) => {
    const rows = [
      ["Reference", "Name", "Email", "Phone", "Enquiry", "Assignee", "Status", "Created"],
      ...leadsToExport.map((l) => [
        l.reference ?? "",
        l.name ?? "",
        l.email ?? "",
        l.phone,
        l.productTitle ?? l.destinationInterest ?? "",
        l.assigneeName ?? "Team Queue",
        leadLabel(l.status),
        l.createdAt,
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], {
        type: "text/csv;charset=utf-8",
      })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportRows = () => {
    exportSpecificRows(query.data?.items ?? []);
  };

  const handleRefresh = () => {
    query.refetch();
    kanbanQuery.refetch();
    counts.forEach((c) => c.refetch());
  };

  return (
    <div className="leads-dashboard">
      <title>Leads</title>
      <header className="leads-heading">
        <div>
          <h1>{activeDisplayMode === "executive" ? "Executive Sales Oversight" : "Travel Sales Pipeline & Inquiries"}</h1>
          <p>
            {activeDisplayMode === "executive"
              ? "Supervisory revenue telemetry, consultant workload distribution, and SLA monitoring."
              : "Track inquiries from first contact to confirmed trip."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Universal Search */}
          <label className="leads-search">
            <Search size={15} />
            <input
              aria-label="Search leads"
              maxLength={60}
              placeholder="Name, email or destination"
              {...search.inputProps}
            />
          </label>

          {/* View Mode Switcher */}
          <div className="flex items-center gap-1 p-1 bg-surface-2 border border-border rounded-xl">
            {manager && (
              <button
                type="button"
                onClick={() => setDisplayMode("executive")}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                  activeDisplayMode === "executive"
                    ? "bg-[#0c1f54] text-white shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <ShieldCheck size={14} />
                <span>Executive Command</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDisplayMode("kanban")}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                activeDisplayMode === "kanban"
                  ? "bg-[#0c1f54] text-white shadow-xs"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <LayoutGrid size={14} />
              <span>Pipeline (Kanban)</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode("table")}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                activeDisplayMode === "table"
                  ? "bg-[#0c1f54] text-white shadow-xs"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <List size={14} />
              <span>Audit Ledger (Table)</span>
            </button>

            {activeDisplayMode !== "executive" && (
              <button
                type="button"
                onClick={() => setShowAnalytics((s) => !s)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer border ${
                  showAnalytics
                    ? "bg-foreground text-white border-foreground"
                    : "bg-white text-muted border-border hover:text-foreground"
                }`}
              >
                <BarChart3 size={14} />
                <span>{showAnalytics ? "Hide Analytics" : "Analytics"}</span>
              </button>
            )}
          </div>

          <button
            className="leads-primary cursor-pointer"
            onClick={() => {
              setCreateError("");
              setCreating(true);
            }}
          >
            <Plus size={16} /> New lead
          </button>
        </div>
      </header>

      {search.error && (
        <p className="admin-search-error mb-3" role="alert">
          {search.error}
        </p>
      )}

      {/* Executive Command View vs Operational Kanban / Table */}
      {activeDisplayMode === "executive" ? (
        <AdminLeadsExecutive
          leads={kanbanQuery.data?.items ?? query.data?.items ?? []}
          totalLeadsCount={counts[0]?.data?.total ?? (kanbanQuery.data?.items?.length ?? 0)}
          consultants={consultants}
          onSwitchToKanban={({ assigneeId, scope } = {}) => {
            if (assigneeId) setSelectedConsultantId(assigneeId);
            if (scope) setTriageScope(scope as never);
            setDisplayMode("kanban");
          }}
          onSwitchToTable={({ status: newStatus, scope } = {}) => {
            if (newStatus) setStatus(newStatus);
            if (scope) setTriageScope(scope as never);
            setDisplayMode("table");
          }}
          onRefresh={handleRefresh}
        />
      ) : (
        <>
          {/* Consultant Conversion & Loss Intelligence Analytics */}
          {showAnalytics && (
            <LeadAnalytics leads={kanbanQuery.data?.items ?? query.data?.items ?? []} />
          )}

          {/* Summary KPI Meters (Table View Tabs) */}
          <div className="leads-summary">
            {TABS.map((tab, i) => (
              <button
                key={tab.status}
                className={`leads-stat leads-color-${i} ${status === tab.status ? "is-selected" : ""}`}
                aria-pressed={status === tab.status}
                onClick={() => {
                  setStatus(tab.status);
                  reset();
                }}
              >
                <span>
                  {tab.label}
                  <i />
                </span>
                <strong>{counts[i].data?.total ?? "—"}</strong>
                <div className="leads-meter">
                  <i
                    style={{
                      width: `${
                        counts[i].data && counts[0].data?.total
                          ? Math.max(4, (counts[i].data.total / counts[0].data.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </button>
            ))}
          </div>

          {/* Admin Supervisory Triage Bar */}
          {manager && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-surface-2/80 border border-border/80 rounded-2xl shadow-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-foreground/80 mr-1 flex items-center gap-1">
                  <ShieldCheck size={14} className="text-primary" /> Supervisory Triage:
                </span>
                {[
                  { id: "all", label: "All Inquiries" },
                  { id: "queue", label: "Unassigned Queue" },
                  { id: "sla", label: "Overdue SLA (< 45m)" },
                  { id: "mine", label: "Assigned to Me" },
                  { id: "due", label: "Call List Due" },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTriageScope(t.id as never);
                      reset();
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                      triageScope === t.id
                        ? "bg-foreground text-white border-foreground shadow-xs"
                        : "bg-white text-muted hover:text-foreground border-border hover:border-foreground/30"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Consultant Filter Dropdown */}
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-muted">Consultant:</label>
                <select
                  value={selectedConsultantId}
                  onChange={(e) => {
                    setSelectedConsultantId(e.target.value);
                    reset();
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold rounded-xl border border-border bg-white text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/20 cursor-pointer"
                >
                  <option value="">All Consultants ({consultants.length})</option>
                  {consultants.map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.name || c.email?.split("@")[0] || c.userId.slice(0, 8)} ({c.openCount} open)
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

      <section className="leads-panel" aria-label="Lead enquiries">
        {/* Toolbar */}
        <div className="leads-toolbar">
          <h2>{displayMode === "kanban" ? "Visual Sales Funnel" : leadLabel(status)}</h2>
          <div className="leads-tools">
            <button
              className="leads-secondary"
              aria-expanded={filters}
              onClick={() => setFilters(!filters)}
            >
              <Filter size={14} />
              <span>Filters</span>
            </button>
            <button
              className="leads-secondary"
              onClick={exportRows}
              disabled={!query.data?.items.length || query.isPlaceholderData}
              title="Export the current page"
            >
              <Download size={14} />
              Export
            </button>
          </div>
        </div>

        {filters && (
          <div className="leads-filters">
            <Select
              aria-label="Which requests"
              value={view}
              onChange={(e) => {
                setView(e.target.value);
                reset();
              }}
            >
              <option value="all">{manager ? "All requests" : "My requests"}</option>
              {manager && (
                <>
                  <option value="mine">Assigned to me</option>
                  <option value="queue">Team queue</option>
                </>
              )}
              <option value="due">Follow-ups due</option>
              <option value="later">Waiting on customer</option>
            </Select>

            {manager && (
              <Select
                aria-label="Team"
                value={team}
                onChange={(e) => {
                  setTeam(e.target.value);
                  reset();
                }}
              >
                <option value="">All teams</option>
                {Object.entries(TEAM_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}

            <Select
              aria-label="Service"
              value={service}
              onChange={(e) => {
                setService(e.target.value);
                reset();
              }}
            >
              <option value="">All enquiries</option>
              <option value="BOOKING_ENQUIRY">Booking requests (5 min)</option>
              {["Bus", "Cab", "Self-drive", "Insurance", "Flight", "Hotel", "Cruise", "Package"].map((s) => (
                <option key={s} value={s.toUpperCase()}>
                  {s}
                </option>
              ))}
            </Select>

            {displayMode === "table" && (
              <Select
                aria-label="Status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  reset();
                }}
              >
                <option value="">Every status</option>
                {["NEW", "CONTACTED", "QUOTED", "WON", "LOST", "CANCELLED"].map((s) => (
                  <option key={s} value={s}>
                    {leadLabel(s)}
                  </option>
                ))}
              </Select>
            )}
          </div>
        )}

        {/* View Mode: Kanban vs Table */}
        {displayMode === "kanban" ? (
          <LeadKanban
            leads={kanbanQuery.data?.items ?? []}
            staffName={user?.name}
            manager={manager}
            onRefresh={handleRefresh}
          />
        ) : (
          <>
            <DataTable
              rows={query.data?.items}
              loading={query.isLoading}
              error={query.error}
              rowKey={(l) => l.id}
              empty="No leads match your filters"
              columns={[
                ...(manager
                  ? [
                      {
                        header: "Select",
                        className: "w-10 text-center",
                        cell: (l: Lead) => (
                          <input
                            type="checkbox"
                            checked={selectedLeadIds.includes(l.id)}
                            onChange={(e) => {
                              e.stopPropagation();
                              if (e.target.checked) {
                                setSelectedLeadIds((prev) => [...prev, l.id]);
                              } else {
                                setSelectedLeadIds((prev) => prev.filter((id) => id !== l.id));
                              }
                            }}
                            className="size-4 rounded border-border text-primary focus:ring-primary/20 cursor-pointer accent-primary"
                            aria-label={`Select lead ${l.name || l.reference}`}
                          />
                        ),
                      },
                    ]
                  : []),
                {
                  header: "Lead",
                  cell: (l) => (
                    <Link className="leads-person" href={`/leads/${l.id}`}>
                      <span
                        className={`leads-avatar leads-avatar-${
                          (l.name ?? l.phone).charCodeAt(0) % 5
                        }`}
                      >
                        {(l.name ?? l.phone)
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((s) => s[0])
                          .join("")
                          .toUpperCase()}
                      </span>
                      <span>
                        <strong>{l.name ?? "Unknown customer"}</strong>
                        <small>{l.email ?? l.phone}</small>
                      </span>
                    </Link>
                  ),
                },
                {
                  header: "Enquiry",
                  cell: (l) => (
                    <Link className="leads-enquiry" href={`/leads/${l.id}`}>
                      <span
                        className={`leads-trip-icon ${
                          l.productType === "HOTEL" || l.productType === "STAY"
                            ? "is-stay"
                            : ""
                        }`}
                      >
                        {l.productType === "HOTEL" || l.productType === "STAY" ? (
                          <House size={19} />
                        ) : (
                          <Mountain size={23} />
                        )}
                      </span>
                      {l.productTitle ?? l.destinationInterest ?? statusLabel(l.source)}
                    </Link>
                  ),
                },
                {
                  header: "Assigned To",
                  cell: (l) =>
                    manager ? (
                      <LeadReassignDropdown
                        leadId={l.id}
                        currentAssigneeId={l.assigneeId}
                        currentAssigneeName={l.assigneeName}
                        onReassigned={handleRefresh}
                      />
                    ) : (
                      <span className="text-xs text-muted">
                        {l.assigneeName ? l.assigneeName.split(" ")[0] : "Team Queue"}
                      </span>
                    ),
                },
                {
                  header: "Status",
                  cell: (l) => (
                    <span className={`leads-badge leads-badge-${l.status.toLowerCase()}`}>
                      {leadLabel(l.status)}
                    </span>
                  ),
                },
                {
                  header: "Received",
                  cell: (l) => (
                    <time className="leads-time" dateTime={l.createdAt} title={dateTime(l.createdAt)}>
                      {dateTime(l.createdAt)}
                    </time>
                  ),
                },
                {
                  header: "Actions",
                  className: "leads-next",
                  cell: (l) => (
                    <div className="flex items-center gap-1.5">
                      <LeadWhatsAppAction
                        leadId={l.id}
                        phone={l.phone}
                        customerName={l.name}
                        destination={l.destinationInterest || l.productTitle}
                        compact
                        onActivityLogged={handleRefresh}
                      />
                      {manager && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingLead(l);
                          }}
                          className="leads-secondary cursor-pointer"
                          title="Edit lead details"
                        >
                          Edit
                        </button>
                      )}
                      <Link className="leads-secondary" href={`/leads/${l.id}`}>
                        <MessageSquare size={13} />
                        {l.followUpAt && new Date(l.followUpAt) <= new Date()
                          ? "Follow up"
                          : "Details"}
                      </Link>
                    </div>
                  ),
                },
              ]}
            />
            {query.data && (
              <Pager
                page={page}
                pageSize={query.data.pageSize}
                total={query.data.total}
                onPage={setPage}
              />
            )}
          </>
        )}
      </section>
        </>
      )}

      {/* Floating Bulk Actions Bar */}
      {manager && selectedLeadIds.length > 0 && (
        <aside
          aria-label="Bulk actions bar"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex flex-wrap items-center gap-3 px-5 py-3 rounded-2xl bg-foreground text-white shadow-2xl border border-white/10 animate-in slide-in-from-bottom-4 duration-200"
        >
          <div className="flex items-center gap-2 font-bold text-xs">
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-white text-[10px]">
              {selectedLeadIds.length}
            </span>
            <span>selected</span>
          </div>

          <div className="h-4 w-px bg-white/20 hidden sm:block" />

          {/* Bulk Reassign */}
          <div className="flex items-center gap-1.5">
            <label className="text-xs text-white/70">Reassign:</label>
            <select
              defaultValue=""
              onChange={async (e) => {
                const toUserId = e.target.value;
                if (!toUserId) return;
                try {
                  await api("ops/leads/bulk-reassign", {
                    method: "POST",
                    body: {
                      leadIds: selectedLeadIds,
                      toUserId: toUserId === "queue" ? undefined : toUserId,
                    },
                  });
                  setSelectedLeadIds([]);
                  handleRefresh();
                } catch (err: unknown) {
                  alert(errorText(err));
                }
              }}
              className="px-2.5 py-1 text-xs rounded-lg bg-white text-foreground font-semibold border-none focus:ring-2 focus:ring-primary cursor-pointer"
            >
              <option value="" disabled>Choose Consultant...</option>
              <option value="queue">Team Queue (Unassign)</option>
              {consultants.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.name || c.email?.split("@")[0] || c.userId.slice(0, 8)} ({c.openCount} open)
                </option>
              ))}
            </select>
          </div>

          <div className="h-4 w-px bg-white/20 hidden sm:block" />

          {/* Export Selected */}
          <button
            type="button"
            onClick={() => {
              const selected = (query.data?.items ?? []).filter((l) => selectedLeadIds.includes(l.id));
              exportSpecificRows(selected.length > 0 ? selected : (query.data?.items ?? []));
            }}
            className="flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-lg bg-white/15 hover:bg-white/25 transition cursor-pointer"
          >
            <Download size={13} /> Export
          </button>

          {/* Clear selection */}
          <button
            type="button"
            onClick={() => setSelectedLeadIds([])}
            className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/15 transition cursor-pointer ml-1"
            title="Deselect all"
          >
            <X size={15} />
          </button>
        </aside>
      )}

      {/* Admin Quick-Edit Modal */}
      <EditLeadModal
        lead={editingLead}
        isOpen={!!editingLead}
        onClose={() => setEditingLead(null)}
        onSaved={handleRefresh}
      />

      {/* New Lead Modal */}
      {creating && (
        <div className="leads-modal-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-lead-title"
            className="leads-modal"
          >
            <div className="leads-toolbar">
              <h2 id="new-lead-title">New lead</h2>
              <button
                className="leads-secondary"
                aria-label="Close"
                disabled={saving}
                onClick={() => setCreating(false)}
              >
                <X size={16} />
              </button>
            </div>
            <NewLeadForm
              saving={saving}
              error={createError}
              onSubmit={async (body) => {
                setSaving(true);
                setCreateError("");
                try {
                  await api("leads", { method: "POST", body });
                  setCreating(false);
                  reset();
                  handleRefresh();
                } catch (err) {
                  setCreateError(errorText(err));
                } finally {
                  setSaving(false);
                }
              }}
            />
          </section>
        </div>
      )}
    </div>
  );
}
