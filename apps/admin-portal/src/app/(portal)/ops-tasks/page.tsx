"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Filter,
  Layers,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Ticket,
  UserCheck,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select, Skeleton, Textarea, cx } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";
import type { OpsTask } from "@/types/staff";

const TASK_KINDS = [
  { id: "ALL", label: "All Workflows" },
  { id: "SUPPLIER_CONFIRMATION", label: "Supplier Confirmation" },
  { id: "VISA_CHECK", label: "Visa & Docs" },
  { id: "VOUCHER_ISSUANCE", label: "Voucher Dispatch" },
  { id: "SCHEDULE_CHANGE", label: "Flight / Schedule Change" },
  { id: "OTHER", label: "General Ops" },
];

export default function OpsTasksPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<"OPEN" | "DONE">("OPEN");
  const [kindFilter, setKindFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create Task Form State
  const [newTask, setNewTask] = useState({
    title: "",
    kind: "SUPPLIER_CONFIRMATION",
    bookingRef: "",
    phone: "",
    dueAt: "",
    notes: "",
  });

  const tasks = useQuery({
    queryKey: ["ops-tasks", status],
    queryFn: () => api<OpsTask[]>("ops/tasks", { query: { status } }),
    refetchInterval: 30_000,
  });

  const done = useMutation({
    mutationFn: (id: string) =>
      api(`ops/tasks/${id}/done`, {
        method: "POST",
        body: { note: notes[id] || undefined },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ops-tasks"] });
    },
  });

  const create = useMutation({
    mutationFn: (taskData: typeof newTask) =>
      api("ops/tasks", {
        method: "POST",
        body: {
          title: taskData.title,
          kind: taskData.kind,
          bookingRef: taskData.bookingRef.trim().toUpperCase() || undefined,
          phone: taskData.phone.trim() || undefined,
          dueAt: taskData.dueAt ? new Date(taskData.dueAt).toISOString() : undefined,
          notes: taskData.notes.trim() || undefined,
        },
      }),
    onSuccess: () => {
      setShowCreateModal(false);
      setNewTask({
        title: "",
        kind: "SUPPLIER_CONFIRMATION",
        bookingRef: "",
        phone: "",
        dueAt: "",
        notes: "",
      });
      qc.invalidateQueries({ queryKey: ["ops-tasks"] });
    },
  });

  // Filtered Tasks
  const filteredTasks = useMemo(() => {
    let list = tasks.data ?? [];

    if (kindFilter !== "ALL") {
      list = list.filter((t) => t.kind === kindFilter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.bookingRef && t.bookingRef.toLowerCase().includes(q)) ||
          (t.phone && t.phone.toLowerCase().includes(q)) ||
          (t.notes && t.notes.toLowerCase().includes(q))
      );
    }

    return list;
  }, [tasks.data, kindFilter, searchQuery]);

  // Operational Metrics
  const metrics = useMemo(() => {
    const all = tasks.data ?? [];
    const now = new Date();
    const overdue = all.filter((t) => t.status === "OPEN" && t.dueAt && new Date(t.dueAt) < now).length;
    const dueSoon = all.filter((t) => {
      if (t.status !== "OPEN" || !t.dueAt) return false;
      const due = new Date(t.dueAt);
      const diffHours = (due.getTime() - now.getTime()) / (1000 * 60 * 60);
      return diffHours >= 0 && diffHours <= 24;
    }).length;
    const supplierTasks = all.filter((t) => t.kind === "SUPPLIER_CONFIRMATION" && t.status === "OPEN").length;

    return {
      total: all.length,
      overdue,
      dueSoon,
      supplierTasks,
    };
  }, [tasks.data]);

  return (
    <div className="space-y-6">
      {/* Header with Title and Create Action */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted mb-1">
            <Link href="/" className="hover:text-foreground">Home</Link>
            <span>/</span>
            <span>Operations</span>
            <span>/</span>
            <span className="font-semibold text-primary">Ops Tasks</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Operations Task Center</h1>
          <p className="text-sm text-muted">
            Manage post-booking fulfillment, supplier confirmations, ticket dispatch, and itinerary escalations.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            onClick={() => qc.invalidateQueries({ queryKey: ["ops-tasks"] })}
            className="flex items-center gap-2"
          >
            <RefreshCw size={14} className={tasks.isFetching ? "animate-spin" : ""} />
            Refresh
          </Button>

          <Button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 shadow-sm"
          >
            <Plus size={16} />
            Create Ops Task
          </Button>
        </div>
      </div>

      {/* KPI Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4 bg-white border-border shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted uppercase tracking-wider">
              {status === "OPEN" ? "Pending Tasks" : "Completed Tasks"}
            </span>
            <Layers size={16} className="text-primary" />
          </div>
          <div className="mt-2 text-2xl font-black text-foreground">
            {tasks.isLoading ? "—" : metrics.total}
          </div>
          <div className="mt-1 text-xs text-muted">
            Active in current queue
          </div>
        </Card>

        <Card className="p-4 bg-white border-border shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted uppercase tracking-wider">Critical / Overdue</span>
            <AlertTriangle size={16} className="text-danger" />
          </div>
          <div className="mt-2 text-2xl font-black text-danger">
            {tasks.isLoading ? "—" : metrics.overdue}
          </div>
          <div className="mt-1 text-xs text-muted">
            SLA breached (needs immediate action)
          </div>
        </Card>

        <Card className="p-4 bg-white border-border shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted uppercase tracking-wider">Due in &lt;24h</span>
            <Clock size={16} className="text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-black text-amber-600">
            {tasks.isLoading ? "—" : metrics.dueSoon}
          </div>
          <div className="mt-1 text-xs text-muted">
            Approaching deadline
          </div>
        </Card>

        <Card className="p-4 bg-white border-border shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted uppercase tracking-wider">Supplier Pending</span>
            <ShieldAlert size={16} className="text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-black text-indigo-600">
            {tasks.isLoading ? "—" : metrics.supplierTasks}
          </div>
          <div className="mt-1 text-xs text-muted">
            Awaiting hotel/airline lock-in
          </div>
        </Card>
      </div>

      {/* Filter and Control Bar */}
      <Card className="p-4 bg-white border-border shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status Switcher Tabs */}
          <div className="flex items-center gap-1 bg-surface-2 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setStatus("OPEN")}
              className={cx(
                "px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer",
                status === "OPEN"
                  ? "bg-white text-primary shadow-xs"
                  : "text-muted hover:text-foreground"
              )}
            >
              To Do (Open)
            </button>
            <button
              type="button"
              onClick={() => setStatus("DONE")}
              className={cx(
                "px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer",
                status === "DONE"
                  ? "bg-white text-primary shadow-xs"
                  : "text-muted hover:text-foreground"
              )}
            >
              Completed History
            </button>
          </div>

          {/* Quick Search */}
          <div className="relative flex-1 max-w-md min-w-[240px]">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by booking ref, phone, or task title..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-surface-2 border border-border rounded-lg outline-none focus:border-primary transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-foreground"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Workflow / Kind Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none pt-1 border-t border-border/50">
          <span className="text-[11px] font-semibold text-muted uppercase tracking-wider mr-2 shrink-0">
            Workflow:
          </span>
          {TASK_KINDS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setKindFilter(tab.id)}
              className={cx(
                "shrink-0 px-3 py-1 text-xs font-medium rounded-lg transition cursor-pointer border",
                kindFilter === tab.id
                  ? "bg-foreground text-white border-foreground"
                  : "bg-white text-muted border-border hover:border-foreground/30 hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </Card>

      {/* Task Error Message */}
      {done.error && <Alert tone="danger">{errorText(done.error)}</Alert>}

      {/* Task List Rendering */}
      {tasks.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : tasks.error ? (
        <Alert tone="danger">{errorText(tasks.error)}</Alert>
      ) : filteredTasks.length === 0 ? (
        <Card className="p-12 text-center border-border shadow-xs">
          <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center mb-3">
            <CheckCircle2 size={24} />
          </div>
          <h3 className="font-bold text-base text-foreground">
            {status === "OPEN" ? "All Operations Queues Clear" : "No Completed Tasks Found"}
          </h3>
          <p className="text-xs text-muted max-w-sm mx-auto mt-1">
            {searchQuery || kindFilter !== "ALL"
              ? "No tasks match your selected filter or search term. Try resetting filters."
              : status === "OPEN"
              ? "There are no open fulfillment or supplier confirmation tasks requiring attention right now."
              : "Completed task archives will appear here once finalized."}
          </p>
          {(searchQuery || kindFilter !== "ALL") && (
            <Button
              variant="secondary"
              onClick={() => {
                setSearchQuery("");
                setKindFilter("ALL");
              }}
              className="mt-4"
            >
              Reset Filters
            </Button>
          )}
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredTasks.map((t) => {
            const isLate = t.status === "OPEN" && t.dueAt && new Date(t.dueAt) < new Date();
            const isDueSoon =
              t.status === "OPEN" &&
              t.dueAt &&
              !isLate &&
              new Date(t.dueAt).getTime() - new Date().getTime() <= 86_400_000;

            return (
              <Card
                key={t.id}
                className={cx(
                  "p-4 border transition hover:shadow-sm space-y-3",
                  isLate
                    ? "border-danger/40 bg-rose-50/20"
                    : isDueSoon
                    ? "border-amber-400/40 bg-amber-50/15"
                    : "border-border bg-white"
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-foreground">{t.title}</span>
                      <Badge tone={isLate ? "danger" : isDueSoon ? "warning" : "neutral"}>
                        {statusLabel(t.kind)}
                      </Badge>

                      {isLate && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-danger/10 text-danger border border-danger/20">
                          <AlertTriangle size={11} /> Overdue SLA
                        </span>
                      )}

                      {isDueSoon && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-amber-500/10 text-amber-700 border border-amber-500/20">
                          <Clock size={11} /> Due Today
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs text-muted flex-wrap">
                      <span>Raised: {dateTime(t.createdAt)}</span>

                      {t.bookingRef && (
                        <span className="flex items-center gap-1">
                          Booking:{" "}
                          <Link
                            href={`/bookings/${t.bookingRef}`}
                            className="font-mono font-semibold text-primary hover:underline"
                          >
                            {t.bookingRef}
                          </Link>
                        </span>
                      )}

                      {t.phone && (
                        <span className="flex items-center gap-1">
                          <Phone size={11} />
                          <a href={`tel:${t.phone}`} className="text-foreground hover:underline font-medium">
                            {t.phone}
                          </a>
                        </span>
                      )}

                      {t.dueAt && t.status === "OPEN" && (
                        <span className="flex items-center gap-1 font-medium text-foreground">
                          <Calendar size={11} /> Due: {dateTime(t.dueAt)}
                        </span>
                      )}

                      {t.doneAt && (
                        <span className="flex items-center gap-1 text-emerald-600 font-medium">
                          <CheckCircle2 size={11} /> Done {dateTime(t.doneAt)}
                          {t.doneByName ? ` by ${t.doneByName}` : ""}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {t.notes && (
                  <div className="p-3 bg-surface-2 rounded-xl text-xs text-foreground/90 whitespace-pre-line border border-border/50">
                    {t.notes}
                  </div>
                )}

                {/* Resolution Action Row */}
                {t.status === "OPEN" && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
                    <div className="flex-1 min-w-[200px]">
                      <Input
                        aria-label="Resolution note"
                        placeholder="Resolution note (e.g. Confirmed with airline ref ABC123, vouchers dispatched)"
                        value={notes[t.id] ?? ""}
                        onChange={(e) => setNotes((s) => ({ ...s, [t.id]: e.target.value }))}
                        className="text-xs"
                      />
                    </div>
                    <Button
                      loading={done.isPending && done.variables === t.id}
                      onClick={() => done.mutate(t.id)}
                      className="text-xs shrink-0"
                    >
                      <CheckCircle2 size={13} className="mr-1" />
                      Mark Done
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Operations Task Slide-over / Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-border overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between p-5 border-b border-border bg-surface-1">
              <div>
                <h3 className="font-bold text-base text-foreground">Create Operations Task</h3>
                <p className="text-xs text-muted">
                  Assign post-booking fulfillment, flight ticket issue, or hotel reconfirmation.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 rounded-lg hover:bg-surface-2 text-muted hover:text-foreground cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate(newTask);
              }}
              className="p-5 space-y-4 text-xs"
            >
              <Field label="Task Title *">
                <Input
                  required
                  placeholder="e.g. Reconfirm interconnecting rooms with hotel partner"
                  value={newTask.title}
                  onChange={(e) => setNewTask((s) => ({ ...s, title: e.target.value }))}
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Workflow Kind *">
                  <Select
                    value={newTask.kind}
                    onChange={(e) => setNewTask((s) => ({ ...s, kind: e.target.value }))}
                  >
                    <option value="SUPPLIER_CONFIRMATION">Supplier Confirmation</option>
                    <option value="VISA_CHECK">Visa & Documents Verification</option>
                    <option value="VOUCHER_ISSUANCE">Voucher Issuance & Dispatch</option>
                    <option value="SCHEDULE_CHANGE">Schedule / Flight Change</option>
                    <option value="OTHER">General Operations</option>
                  </Select>
                </Field>

                <Field label="Booking Ref (Optional)">
                  <Input
                    placeholder="e.g. BK-77492"
                    value={newTask.bookingRef}
                    onChange={(e) => setNewTask((s) => ({ ...s, bookingRef: e.target.value }))}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Customer Contact Phone">
                  <Input
                    type="tel"
                    placeholder="e.g. +91 9876543210"
                    value={newTask.phone}
                    onChange={(e) => setNewTask((s) => ({ ...s, phone: e.target.value }))}
                  />
                </Field>

                <Field label="SLA Deadline / Due Time">
                  <Input
                    type="datetime-local"
                    value={newTask.dueAt}
                    onChange={(e) => setNewTask((s) => ({ ...s, dueAt: e.target.value }))}
                  />
                </Field>
              </div>

              <Field label="Operational Instructions & Notes">
                <Textarea
                  rows={3}
                  placeholder="Detail supplier contact details, voucher codes, or guest special requests..."
                  value={newTask.notes}
                  onChange={(e) => setNewTask((s) => ({ ...s, notes: e.target.value }))}
                />
              </Field>

              {create.error && <Alert tone="danger">{errorText(create.error)}</Alert>}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  loading={create.isPending}
                  disabled={!newTask.title.trim()}
                >
                  Create &amp; Dispatch Task
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
