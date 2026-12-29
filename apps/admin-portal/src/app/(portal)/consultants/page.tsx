"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Filter,
  Globe,
  Languages as LanguagesIcon,
  Layers,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  Users,
  UserX,
  X,
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";
import { DAYS, TEAM_LABEL, hhmm, minutes } from "@/components/leads/labels";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, cx, Field, Input, Skeleton } from "@/components/ui/kit";
import { MultiDatePicker } from "@/components/ui/multi-date-picker";
import { useStaff } from "@/hooks/use-staff";
import { holidaysError, teamErrors, type TeamErrors, teamTimesError } from "@/lib/admin-settings-validation";
import { api, errorText } from "@/lib/api";
import type { CrmTeam } from "@/types/staff";

interface Profile {
  userId: string;
  destinations: string[];
  languages: string[];
  workDays: number[];
  workStartMin: number;
  workEndMin: number;
  active: boolean;
  teams: string[];
  maxOpen: number;
  openCount?: number;
}

const SHIFT_PRESETS = [
  { label: "General", desc: "09:00 - 18:00", start: "09:00", end: "18:00" },
  { label: "Extended", desc: "09:00 - 21:00", start: "09:00", end: "21:00" },
  { label: "Morning", desc: "07:00 - 16:00", start: "07:00", end: "16:00" },
  { label: "Evening", desc: "13:00 - 22:00", start: "13:00", end: "22:00" },
  { label: "Night", desc: "21:00 - 06:00", start: "21:00", end: "06:00" },
  { label: "24/7 Open", desc: "Round the clock", start: "00:00", end: "23:59" },
] as const;

const POPULAR_DESTINATIONS = [
  "Dubai",
  "Goa",
  "Kerala",
  "Maldives",
  "Bali",
  "Thailand",
  "Singapore",
  "Europe",
  "Himachal",
  "Rajasthan",
  "Kashmir",
  "Andaman",
  "Vietnam",
  "Sri Lanka",
] as const;

const CURATED_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
  { code: "kn", label: "Kannada" },
  { code: "ml", label: "Malayalam" },
  { code: "mr", label: "Marathi" },
  { code: "bn", label: "Bengali" },
  { code: "ar", label: "Arabic" },
] as const;

const DAY_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Calculates whether a consultant is on-duty right now in Asia/Kolkata (IST) */
function isOnDutyNow(profile: Profile): boolean {
  if (!profile.active) return false;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour12: false,
      weekday: "short",
      hour: "numeric",
      minute: "numeric",
    }).formatToParts(new Date());

    const weekdayStr = parts.find((p) => p.type === "weekday")?.value ?? "";
    const hour = parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);
    const minute = parseInt(parts.find((p) => p.type === "minute")?.value ?? "0", 10);

    const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const currentDay = dayMap[weekdayStr] ?? new Date().getDay();
    if (!profile.workDays.includes(currentDay)) return false;

    const currentMin = hour * 60 + minute;
    if (profile.workStartMin <= profile.workEndMin) {
      return currentMin >= profile.workStartMin && currentMin <= profile.workEndMin;
    } else {
      // Overnight shift
      return currentMin >= profile.workStartMin || currentMin <= profile.workEndMin;
    }
  } catch {
    return profile.active;
  }
}

const toggle = (list: number[] | string[], v: number | string, on: boolean) =>
  on ? [...(list as Array<typeof v>), v] : (list as Array<typeof v>).filter((x) => x !== v);

export default function ConsultantsPage() {
  const qc = useQueryClient();
  const staff = useStaff();
  const profiles = useQuery({ queryKey: ["consultants"], queryFn: () => api<Profile[]>("ops/consultants") });
  const teams = useQuery({ queryKey: ["crm-teams"], queryFn: () => api<CrmTeam[]>("ops/crm/teams") });

  // Filter & Search states
  const [search, setSearch] = useState("");
  const [teamFilter, setTeamFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ON_DUTY" | "AVAILABLE" | "PAUSED">("ALL");

  // Selection state for bulk operations
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkShiftOpen, setIsBulkShiftOpen] = useState(false);
  const [bulkShift, setBulkShift] = useState({ start: "09:00", end: "18:00", workDays: [1, 2, 3, 4, 5, 6] });

  // Edit Drawer state
  const [editingConsultant, setEditingConsultant] = useState<{
    id: string;
    name: string;
    email?: string;
    profile: Profile;
  } | null>(null);

  // Edit form state
  const [editForm, setEditForm] = useState<{
    destinations: string[];
    customDestInput: string;
    languages: string[];
    customLangInput: string;
    workDays: number[];
    start: string;
    end: string;
    active: boolean;
    teams: string[];
    maxOpen: number;
  }>({
    destinations: [],
    customDestInput: "",
    languages: [],
    customLangInput: "",
    workDays: [1, 2, 3, 4, 5, 6],
    start: "09:00",
    end: "21:00",
    active: true,
    teams: [],
    maxOpen: 1,
  });

  const [activeTab, setActiveTab] = useState<"consultants" | "teams">("consultants");

  // Filter consultants list
  const consultantStaff = useMemo(() => {
    return staff.list.filter((s) => s.roles.includes("CONSULTANT"));
  }, [staff.list]);

  // Combined consultants with profiles
  const consultantsWithProfiles = useMemo(() => {
    return consultantStaff.map((c) => {
      const p = profiles.data?.find((prof) => prof.userId === c.id) ?? {
        userId: c.id,
        destinations: [],
        languages: [],
        workDays: [1, 2, 3, 4, 5, 6],
        workStartMin: 540,
        workEndMin: 1260,
        active: true,
        teams: [],
        maxOpen: 1,
        openCount: 0,
      };
      const onDuty = isOnDutyNow(p);
      return {
        id: c.id,
        name: c.name || c.email?.split("@")[0] || "Consultant",
        email: c.email || "",
        phone: c.phone || "",
        profile: p,
        onDuty,
      };
    });
  }, [consultantStaff, profiles.data]);

  // Filtered List
  const filteredConsultants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return consultantsWithProfiles.filter((item) => {
      // Search match
      if (q) {
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesEmail = item.email.toLowerCase().includes(q);
        const matchesDest = item.profile.destinations.some((d) => d.toLowerCase().includes(q));
        const matchesLang = item.profile.languages.some((l) => l.toLowerCase().includes(q));
        if (!matchesName && !matchesEmail && !matchesDest && !matchesLang) return false;
      }
      // Team filter
      if (teamFilter !== "ALL") {
        if (item.profile.teams.length > 0 && !item.profile.teams.includes(teamFilter)) {
          return false;
        }
      }
      // Status filter
      if (statusFilter === "ON_DUTY" && !item.onDuty) return false;
      if (statusFilter === "AVAILABLE" && !item.profile.active) return false;
      if (statusFilter === "PAUSED" && item.profile.active) return false;

      return true;
    });
  }, [consultantsWithProfiles, search, teamFilter, statusFilter]);

  // Workforce KPI calculations
  const totalConsultants = consultantsWithProfiles.length;
  const onDutyCount = consultantsWithProfiles.filter((c) => c.onDuty).length;
  const acceptingCount = consultantsWithProfiles.filter((c) => c.profile.active).length;
  const totalOpenLeads = consultantsWithProfiles.reduce((sum, c) => sum + (c.profile.openCount || 0), 0);
  const totalCapacity = consultantsWithProfiles.reduce((sum, c) => sum + (c.profile.active ? c.profile.maxOpen : 0), 0);

  // Quick Inline Toggle Mutation
  const toggleActiveMutation = useMutation({
    mutationFn: ({ userId, nextActive, currentProfile }: { userId: string; nextActive: boolean; currentProfile: Profile }) =>
      api(`ops/consultants/${userId}`, {
        method: "PUT",
        body: {
          destinations: currentProfile.destinations,
          languages: currentProfile.languages,
          workDays: currentProfile.workDays,
          workStartMin: currentProfile.workStartMin,
          workEndMin: currentProfile.workEndMin,
          active: nextActive,
          teams: currentProfile.teams,
          maxOpen: currentProfile.maxOpen,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["consultants"] });
    },
  });

  // Edit Drawer Save Mutation
  const saveProfileMutation = useMutation({
    mutationFn: (userId: string) =>
      api(`ops/consultants/${userId}`, {
        method: "PUT",
        body: {
          destinations: editForm.destinations,
          languages: editForm.languages,
          workDays: editForm.workDays,
          workStartMin: minutes(editForm.start),
          workEndMin: minutes(editForm.end),
          active: editForm.active,
          teams: editForm.teams,
          maxOpen: editForm.maxOpen,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["consultants"] });
      setEditingConsultant(null);
    },
  });

  // Bulk Apply Shift Mutation
  const bulkApplyMutation = useMutation({
    mutationFn: async () => {
      const promises = selectedIds.map((id) => {
        const existing = consultantsWithProfiles.find((c) => c.id === id)?.profile;
        if (!existing) return Promise.resolve();
        return api(`ops/consultants/${id}`, {
          method: "PUT",
          body: {
            destinations: existing.destinations,
            languages: existing.languages,
            workDays: bulkShift.workDays,
            workStartMin: minutes(bulkShift.start),
            workEndMin: minutes(bulkShift.end),
            active: existing.active,
            teams: existing.teams,
            maxOpen: existing.maxOpen,
          },
        });
      });
      await Promise.all(promises);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["consultants"] });
      setSelectedIds([]);
      setIsBulkShiftOpen(false);
    },
  });

  // Bulk Toggle Availability
  const bulkToggleActive = async (setAvailable: boolean) => {
    const promises = selectedIds.map((id) => {
      const existing = consultantsWithProfiles.find((c) => c.id === id)?.profile;
      if (!existing) return Promise.resolve();
      return api(`ops/consultants/${id}`, {
        method: "PUT",
        body: {
          destinations: existing.destinations,
          languages: existing.languages,
          workDays: existing.workDays,
          workStartMin: existing.workStartMin,
          workEndMin: existing.workEndMin,
          active: setAvailable,
          teams: existing.teams,
          maxOpen: existing.maxOpen,
        },
      });
    });
    await Promise.all(promises);
    qc.invalidateQueries({ queryKey: ["consultants"] });
    setSelectedIds([]);
  };

  // Open Edit Drawer
  const openEditDrawer = (item: (typeof consultantsWithProfiles)[0]) => {
    setEditingConsultant({
      id: item.id,
      name: item.name,
      email: item.email,
      profile: item.profile,
    });
    setEditForm({
      destinations: [...item.profile.destinations],
      customDestInput: "",
      languages: [...item.profile.languages],
      customLangInput: "",
      workDays: [...item.profile.workDays],
      start: hhmm(item.profile.workStartMin),
      end: hhmm(item.profile.workEndMin),
      active: item.profile.active,
      teams: [...item.profile.teams],
      maxOpen: item.profile.maxOpen,
    });
  };

  // Add custom destination tag
  const addCustomDest = () => {
    const val = editForm.customDestInput.trim();
    if (!val) return;
    const items = val
      .split(/[,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const updated = Array.from(new Set([...editForm.destinations, ...items]));
    setEditForm((s) => ({ ...s, destinations: updated, customDestInput: "" }));
  };

  // Add custom language tag
  const addCustomLang = () => {
    const val = editForm.customLangInput.trim().toLowerCase();
    if (!val) return;
    const items = val
      .split(/[,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const updated = Array.from(new Set([...editForm.languages, ...items]));
    setEditForm((s) => ({ ...s, languages: updated, customLangInput: "" }));
  };

  // Select all or toggle single selection
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(filteredConsultants.map((c) => c.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6">
      {/* PAGE HEADER */}
      <PageHeader
        title="Consultant shifts"
        subtitle="Configure workforce shifts, destination skill tags, team dispatch desks, and real-time lead routing capacity."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                qc.invalidateQueries({ queryKey: ["consultants"] });
                qc.invalidateQueries({ queryKey: ["crm-teams"] });
              }}
              className="gap-1.5 !px-3 !py-1.5 text-xs"
            >
              <RefreshCw className={cx("size-3.5", profiles.isFetching && "animate-spin")} />
              Sync Status
            </Button>
          </div>
        }
      />

      {/* TOP WORKFORCE HUD (METRICS BANNER) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total Consultants */}
        <Card className="flex items-center gap-4 p-4 border border-border shadow-xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Users className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="text-2xl font-bold text-foreground">{totalConsultants}</div>
            <div className="text-xs font-medium text-muted">Total Sales Consultants</div>
          </div>
        </Card>

        {/* On Duty Now */}
        <Card className="flex items-center gap-4 p-4 border border-border shadow-xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Clock className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-2xl font-bold text-foreground">{onDutyCount}</span>
              <span className="inline-flex size-2 rounded-full bg-emerald-500 animate-pulse" />
            </div>
            <div className="text-xs font-medium text-muted">On Shift Right Now (IST)</div>
          </div>
        </Card>

        {/* Accepting Requests */}
        <Card className="flex items-center gap-4 p-4 border border-border shadow-xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <UserCheck className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="text-2xl font-bold text-foreground">{acceptingCount}</div>
            <div className="text-xs font-medium text-muted">Active for Auto-Routing</div>
          </div>
        </Card>

        {/* Fleet Workload / Concurrency */}
        <Card className="flex items-center gap-4 p-4 border border-border shadow-xs">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Zap className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-bold text-foreground">{totalOpenLeads}</span>
              <span className="text-xs text-muted">/ {totalCapacity} cap</span>
            </div>
            <div className="text-xs font-medium text-muted">Active Concurrent Leads</div>
            <div className="mt-1 h-1.5 w-full rounded-full bg-surface-2 overflow-hidden">
              <div
                className="h-full rounded-full bg-amber-500 transition-all"
                style={{ width: `${totalCapacity > 0 ? Math.min(100, Math.round((totalOpenLeads / totalCapacity) * 100)) : 0}%` }}
              />
            </div>
          </div>
        </Card>
      </div>

      {/* DISPATCH EXPLANATION BANNER */}
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5 text-xs text-muted flex items-start gap-3">
        <Sparkles className="size-4 shrink-0 text-primary mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-foreground">Intelligent Lead Routing & Shift Engine</p>
          <p>
            Inbound customer requests (calls, web forms, customizers) are automatically matched to the first available consultant on shift
            (Asia/Kolkata). Priority is awarded to <strong>returning customers&apos; previous consultants</strong>, followed by matching{" "}
            <strong>spoken language</strong> and <strong>destination coverage</strong>.
          </p>
        </div>
      </div>

      {/* VIEW TABS: CONSULTANTS ROSTER VS TEAM DESKS */}
      <div className="flex items-center justify-between border-b border-border pb-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("consultants")}
            className={cx(
              "flex items-center gap-2 px-3.5 py-2 text-sm font-semibold border-b-2 transition -mb-[5px]",
              activeTab === "consultants"
                ? "border-primary text-primary"
                : "border-transparent text-muted hover:text-foreground"
            )}
          >
            <Users className="size-4" />
            <span>Consultant Roster & Shifts</span>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">{consultantStaff.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("teams")}
            className={cx(
              "flex items-center gap-2 px-3.5 py-2 text-sm font-semibold border-b-2 transition -mb-[5px]",
              activeTab === "teams"
                ? "border-primary text-primary"
                : "border-transparent text-muted hover:text-foreground"
            )}
          >
            <Building2 className="size-4" />
            <span>Team Operating Desks & Hours</span>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">{teams.data?.length ?? 3}</span>
          </button>
        </div>
      </div>

      {activeTab === "consultants" && (
        <div className="space-y-4">
          {/* SEARCH & FILTERS TOOLBAR */}
          <Card className="space-y-3 p-4 border border-border">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              {/* Search input */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by consultant name, email, destination, or language..."
                  className="pl-9 pr-8"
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

              {/* Status filter pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-medium text-muted mr-1">Status:</span>
                {(
                  [
                    { id: "ALL", label: "All" },
                    { id: "ON_DUTY", label: "On Shift Now" },
                    { id: "AVAILABLE", label: "Accepting Requests" },
                    { id: "PAUSED", label: "Paused" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStatusFilter(s.id)}
                    className={cx(
                      "px-2.5 py-1 text-xs rounded-lg font-medium transition",
                      statusFilter === s.id
                        ? "bg-primary text-primary-fg shadow-xs font-semibold"
                        : "bg-surface-2 text-muted hover:text-foreground border border-border/60"
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Team desk filter tabs */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
              <span className="text-xs font-semibold text-muted mr-1.5 flex items-center gap-1">
                <Filter className="size-3.5" /> Desk:
              </span>
              {[
                { id: "ALL", label: "All Desks" },
                { id: "booking-desk", label: "Booking Desk" },
                { id: "holidays", label: "Holidays" },
                { id: "services", label: "Services" },
              ].map((tab) => {
                const active = teamFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTeamFilter(tab.id)}
                    className={cx(
                      "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition",
                      active
                        ? "bg-surface text-foreground font-semibold border-2 border-primary shadow-xs"
                        : "bg-surface border border-border text-muted hover:text-foreground"
                    )}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* BULK ACTION BAR (VISIBLE WHEN ROWS ARE SELECTED) */}
          {selectedIds.length > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 shadow-sm animate-in fade-in">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
                  {selectedIds.length}
                </span>
                <span className="text-xs font-medium text-foreground">consultants selected</span>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setIsBulkShiftOpen(true)} className="gap-1.5 !px-3 !py-1.5 text-xs">
                  <Clock className="size-3.5" />
                  Set Shift Hours
                </Button>
                <Button variant="secondary" onClick={() => bulkToggleActive(true)} className="gap-1.5 !px-3 !py-1.5 text-xs">
                  <UserCheck className="size-3.5 text-emerald-600" />
                  Set Available
                </Button>
                <Button variant="secondary" onClick={() => bulkToggleActive(false)} className="gap-1.5 !px-3 !py-1.5 text-xs">
                  <UserX className="size-3.5 text-rose-500" />
                  Set Paused
                </Button>
                <Button variant="ghost" onClick={() => setSelectedIds([])} className="!px-3 !py-1.5 text-xs text-muted hover:text-foreground">
                  Deselect all
                </Button>
              </div>
            </div>
          )}

          {/* MAIN DATA TABLE */}
          {staff.isLoading || profiles.isLoading ? (
            <div className="space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
              <Skeleton className="h-8" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : consultantStaff.length === 0 ? (
            <Alert tone="warning">No staff member has the Consultant role yet. Add one on the Staff page.</Alert>
          ) : filteredConsultants.length === 0 ? (
            <Card className="p-8 text-center border border-border">
              <Users className="mx-auto size-8 text-muted mb-2" />
              <p className="font-semibold text-foreground">No consultants found</p>
              <p className="text-xs text-muted mt-1">Try adjusting your search query or filters.</p>
            </Card>
          ) : (
            <div className="admin-data-table overflow-x-auto rounded-2xl border border-border bg-surface shadow-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-surface-2/70 text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th scope="col" className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.length > 0 && selectedIds.length === filteredConsultants.length}
                        onChange={(e) => handleSelectAll(e.target.checked)}
                        className="rounded border-border"
                        aria-label="Select all consultants"
                      />
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Consultant
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Shift Schedule (IST)
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Desks
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Specializations & Skills
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Load / Cap
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Auto-Routing
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {filteredConsultants.map((c) => {
                    const initials = c.name
                      .split(" ")
                      .map((x) => x[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase();
                    const isSelected = selectedIds.includes(c.id);

                    return (
                      <tr
                        key={c.id}
                        className={cx(
                          "transition-colors hover:bg-primary-soft/40",
                          isSelected && "bg-primary/5"
                        )}
                      >
                        {/* Checkbox */}
                        <td className="px-4 py-3.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelect(c.id)}
                            className="rounded border-border"
                            aria-label={`Select ${c.name}`}
                          />
                        </td>

                        {/* Consultant Info */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary font-bold text-xs uppercase shadow-xs">
                              {initials}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground truncate">{c.name}</div>
                              <div className="text-xs text-muted truncate">{c.email}</div>
                            </div>
                          </div>
                        </td>

                        {/* Shift Schedule */}
                        <td className="px-4 py-3.5">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-foreground">
                                {hhmm(c.profile.workStartMin)} – {hhmm(c.profile.workEndMin)}
                              </span>
                              {c.onDuty ? (
                                <Badge tone="success" className="text-[10px] px-1.5 py-0 font-medium gap-1">
                                  <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                  On Duty
                                </Badge>
                              ) : (
                                <Badge tone="neutral" className="text-[10px] px-1.5 py-0 font-medium">
                                  Off Shift
                                </Badge>
                              )}
                            </div>
                            {/* Days capsules */}
                            <div className="flex items-center gap-0.5">
                              {DAY_ABBR.map((d, idx) => {
                                const activeDay = c.profile.workDays.includes(idx);
                                return (
                                  <span
                                    key={d}
                                    title={d}
                                    className={cx(
                                      "inline-flex size-4.5 items-center justify-center rounded text-[9px] font-bold",
                                      activeDay
                                        ? "bg-primary/15 text-primary"
                                        : "bg-surface-2 text-muted/40"
                                    )}
                                  >
                                    {d[0]}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        </td>

                        {/* Desks */}
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap gap-1">
                            {c.profile.teams.length === 0 ? (
                              <Badge tone="neutral" className="text-[10px]">
                                All Desks
                              </Badge>
                            ) : (
                              c.profile.teams.map((t) => (
                                <Badge key={t} tone="info" className="text-[10px]">
                                  {TEAM_LABEL[t] || t}
                                </Badge>
                              ))
                            )}
                          </div>
                        </td>

                        {/* Destinations & Languages */}
                        <td className="px-4 py-3.5">
                          <div className="space-y-1 max-w-xs">
                            {/* Destinations */}
                            <div className="flex flex-wrap items-center gap-1">
                              <MapPin className="size-3 text-muted shrink-0" />
                              {c.profile.destinations.length === 0 ? (
                                <span className="text-xs text-muted italic">Any destination</span>
                              ) : (
                                <>
                                  {c.profile.destinations.slice(0, 2).map((d) => (
                                    <span
                                      key={d}
                                      className="inline-block capitalize rounded bg-surface-2 px-1.5 py-0.2 text-[10px] text-foreground border border-border"
                                    >
                                      {d}
                                    </span>
                                  ))}
                                  {c.profile.destinations.length > 2 && (
                                    <span
                                      className="text-[10px] text-muted font-medium"
                                      title={c.profile.destinations.slice(2).join(", ")}
                                    >
                                      +{c.profile.destinations.length - 2} more
                                    </span>
                                  )}
                                </>
                              )}
                            </div>

                            {/* Languages */}
                            <div className="flex flex-wrap items-center gap-1">
                              <LanguagesIcon className="size-3 text-muted shrink-0" />
                              {c.profile.languages.length === 0 ? (
                                <span className="text-xs text-muted italic">Any language</span>
                              ) : (
                                c.profile.languages.map((l) => (
                                  <span
                                    key={l}
                                    className="uppercase font-mono rounded bg-primary/10 px-1 text-[9px] text-primary font-bold"
                                  >
                                    {l}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Concurrency / Max Open */}
                        <td className="px-4 py-3.5">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-xs text-foreground">
                                {c.profile.openCount ?? 0}
                              </span>
                              <span className="text-xs text-muted">/ {c.profile.maxOpen} max</span>
                            </div>
                            <div className="h-1.5 w-16 rounded-full bg-surface-2 overflow-hidden">
                              <div
                                className={cx(
                                  "h-full rounded-full transition-all",
                                  (c.profile.openCount ?? 0) >= c.profile.maxOpen
                                    ? "bg-rose-500"
                                    : (c.profile.openCount ?? 0) > 0
                                    ? "bg-amber-500"
                                    : "bg-emerald-500"
                                )}
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.round(((c.profile.openCount ?? 0) / Math.max(1, c.profile.maxOpen)) * 100)
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Inline Auto-Routing Toggle */}
                        <td className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() =>
                              toggleActiveMutation.mutate({
                                userId: c.id,
                                nextActive: !c.profile.active,
                                currentProfile: c.profile,
                              })
                            }
                            disabled={toggleActiveMutation.isPending}
                            className={cx(
                              "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition border",
                              c.profile.active
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20"
                                : "bg-neutral-500/10 text-neutral-600 dark:text-neutral-400 border-neutral-500/20 hover:bg-neutral-500/20"
                            )}
                            title="Click to toggle lead routing"
                          >
                            <span
                              className={cx(
                                "size-1.5 rounded-full",
                                c.profile.active ? "bg-emerald-500" : "bg-neutral-400"
                              )}
                            />
                            {c.profile.active ? "Accepting" : "Paused"}
                          </button>
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-3.5 text-right">
                          <Button
                            variant="secondary"
                            onClick={() => openEditDrawer(c)}
                            className="gap-1 !px-3 !py-1.5 text-xs"
                          >
                            <Pencil className="size-3.5" />
                            Edit Shift
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TEAM DESKS TAB */}
      {activeTab === "teams" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
            <h2 className="text-base font-semibold text-foreground">Team Working Hours & SLA Windows</h2>
            <p className="text-xs text-muted mt-1">
              Customer response clocks and SLA breach timers run only during a team&apos;s active working hours. Booking desk
              requests are serviced around the clock (24/7).
            </p>
          </div>

          {teams.isLoading ? (
            <Skeleton className="h-32" />
          ) : teams.error ? (
            <Alert>{errorText(teams.error)}</Alert>
          ) : (
            <div className="grid gap-4 lg:grid-cols-3">
              {teams.data?.map((t) => (
                <TeamForm key={t.key} team={t} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* EDIT CONSULTANT SHIFT & SKILLS DRAWER */}
      {editingConsultant && (
        <div className="fixed inset-0 z-50 overflow-hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity"
            onClick={() => setEditingConsultant(null)}
          />

          {/* Slide-over panel */}
          <div className="fixed inset-y-0 right-0 flex max-w-full pl-10">
            <div className="w-screen max-w-xl bg-surface border-l border-border shadow-2xl flex flex-col">
              {/* Drawer Header */}
              <div className="flex items-center justify-between border-b border-border p-5">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary font-bold">
                    {editingConsultant.name
                      .split(" ")
                      .map((x) => x[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase()}
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground">{editingConsultant.name}</h3>
                    <p className="text-xs text-muted">{editingConsultant.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingConsultant(null)}
                  className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
                >
                  <X className="size-5" />
                </button>
              </div>

              {/* Drawer Scrollable Content */}
              <div className="flex-1 overflow-y-auto p-5 space-y-6">
                {/* 1. Shift Schedule & Presets */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                      <Clock className="size-3.5" /> Shift Working Hours (IST)
                    </label>
                  </div>

                  {/* Preset Pills */}
                  <div className="grid grid-cols-3 gap-2">
                    {SHIFT_PRESETS.map((preset) => {
                      const isSelected = editForm.start === preset.start && editForm.end === preset.end;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setEditForm((s) => ({ ...s, start: preset.start, end: preset.end }))}
                          className={cx(
                            "rounded-xl border p-2.5 text-left transition",
                            isSelected
                              ? "border-primary bg-primary/5 shadow-xs"
                              : "border-border bg-surface hover:bg-surface-2"
                          )}
                        >
                          <div className={cx("text-xs font-semibold", isSelected ? "text-primary" : "text-foreground")}>
                            {preset.label}
                          </div>
                          <div className="text-[11px] text-muted font-mono">{preset.desc}</div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom Start & End Inputs */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <Field label="Shift Starts (IST)">
                      <Input
                        type="time"
                        value={editForm.start}
                        onChange={(e) => setEditForm((s) => ({ ...s, start: e.target.value }))}
                      />
                    </Field>
                    <Field label="Shift Ends (IST)">
                      <Input
                        type="time"
                        value={editForm.end}
                        onChange={(e) => setEditForm((s) => ({ ...s, end: e.target.value }))}
                      />
                    </Field>
                  </div>

                  {/* Working Days */}
                  <div className="space-y-1.5 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-foreground">Working Days</span>
                      <div className="flex items-center gap-2 text-[11px] text-primary">
                        <button
                          type="button"
                          onClick={() => setEditForm((s) => ({ ...s, workDays: [1, 2, 3, 4, 5] }))}
                          className="hover:underline"
                        >
                          Mon–Fri
                        </button>
                        <span>•</span>
                        <button
                          type="button"
                          onClick={() => setEditForm((s) => ({ ...s, workDays: [1, 2, 3, 4, 5, 6] }))}
                          className="hover:underline"
                        >
                          Mon–Sat
                        </button>
                        <span>•</span>
                        <button
                          type="button"
                          onClick={() => setEditForm((s) => ({ ...s, workDays: [0, 1, 2, 3, 4, 5, 6] }))}
                          className="hover:underline"
                        >
                          All 7 Days
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {DAYS.map((d, i) => {
                        const checked = editForm.workDays.includes(i);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() =>
                              setEditForm((s) => ({ ...s, workDays: toggle(s.workDays, i, !checked) as number[] }))
                            }
                            className={cx(
                              "px-3 py-1.5 rounded-lg text-xs font-medium transition border",
                              checked
                                ? "bg-primary text-primary-fg border-primary shadow-xs font-semibold"
                                : "bg-surface-2 text-muted border-border hover:text-foreground"
                            )}
                          >
                            {d}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 2. Team Desks Assignment */}
                <div className="space-y-2 pt-2 border-t border-border">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <Layers className="size-3.5" /> Assigned Routing Desks
                  </label>
                  <p className="text-xs text-muted">
                    Leave all unticked if this consultant handles leads across <strong>every desk</strong>.
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {Object.entries(TEAM_LABEL).map(([key, label]) => {
                      const checked = editForm.teams.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            setEditForm((s) => ({ ...s, teams: toggle(s.teams, key, !checked) as string[] }))
                          }
                          className={cx(
                            "flex items-center gap-2 p-2.5 rounded-xl border text-left transition text-xs font-medium",
                            checked
                              ? "bg-primary/10 border-primary text-primary font-semibold"
                              : "bg-surface border-border text-foreground hover:bg-surface-2"
                          )}
                        >
                          <div
                            className={cx(
                              "flex size-4 items-center justify-center rounded border",
                              checked ? "bg-primary border-primary text-white" : "border-border"
                            )}
                          >
                            {checked && <Check className="size-3" />}
                          </div>
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Destination Specializations */}
                <div className="space-y-2 pt-2 border-t border-border">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <MapPin className="size-3.5" /> Destination Specializations
                  </label>
                  <p className="text-xs text-muted">
                    Inbound inquiries for these destinations route to this consultant first. Empty means any destination.
                  </p>

                  {/* Current Destination Tags */}
                  <div className="flex flex-wrap gap-1.5 min-h-[32px] p-2 rounded-xl border border-border bg-surface-2/40">
                    {editForm.destinations.length === 0 ? (
                      <span className="text-xs text-muted italic">Any destination (Generalist)</span>
                    ) : (
                      editForm.destinations.map((d) => (
                        <span
                          key={d}
                          className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-1 text-xs font-medium text-foreground border border-border shadow-2xs capitalize"
                        >
                          {d}
                          <button
                            type="button"
                            onClick={() =>
                              setEditForm((s) => ({ ...s, destinations: s.destinations.filter((x) => x !== d) }))
                            }
                            className="text-muted hover:text-foreground"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  {/* Custom destination input */}
                  <div className="flex items-center gap-2">
                    <Input
                      value={editForm.customDestInput}
                      onChange={(e) => setEditForm((s) => ({ ...s, customDestInput: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === ",") {
                          e.preventDefault();
                          addCustomDest();
                        }
                      }}
                      placeholder="Add destination (e.g. Dubai, Kashmir) and press Enter..."
                      className="text-xs"
                    />
                    <Button variant="secondary" onClick={addCustomDest} className="!px-3 !py-1.5 text-xs">
                      Add
                    </Button>
                  </div>

                  {/* Popular destination quick pills */}
                  <div className="space-y-1 pt-1">
                    <span className="text-[11px] font-medium text-muted">Quick add popular:</span>
                    <div className="flex flex-wrap gap-1">
                      {POPULAR_DESTINATIONS.map((dest) => {
                        const inList = editForm.destinations.includes(dest.toLowerCase());
                        return (
                          <button
                            key={dest}
                            type="button"
                            onClick={() => {
                              if (inList) {
                                setEditForm((s) => ({
                                  ...s,
                                  destinations: s.destinations.filter((x) => x !== dest.toLowerCase()),
                                }));
                              } else {
                                setEditForm((s) => ({
                                  ...s,
                                  destinations: [...s.destinations, dest.toLowerCase()],
                                }));
                              }
                            }}
                            className={cx(
                              "px-2 py-0.5 rounded text-[10px] font-medium transition border",
                              inList
                                ? "bg-primary text-primary-fg border-primary font-semibold"
                                : "bg-surface border-border text-muted hover:text-foreground"
                            )}
                          >
                            {inList ? "✓ " : "+ "}
                            {dest}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 4. Language Skills */}
                <div className="space-y-2 pt-2 border-t border-border">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <LanguagesIcon className="size-3.5" /> Spoken Languages
                  </label>
                  <p className="text-xs text-muted">
                    Customers requesting a language match will be prioritized to this consultant. Empty means any.
                  </p>

                  {/* Language Badges */}
                  <div className="flex flex-wrap gap-1.5 min-h-[32px] p-2 rounded-xl border border-border bg-surface-2/40">
                    {editForm.languages.length === 0 ? (
                      <span className="text-xs text-muted italic">Any language (Generalist)</span>
                    ) : (
                      editForm.languages.map((l) => (
                        <span
                          key={l}
                          className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold text-primary uppercase"
                        >
                          {l}
                          <button
                            type="button"
                            onClick={() =>
                              setEditForm((s) => ({ ...s, languages: s.languages.filter((x) => x !== l) }))
                            }
                            className="text-primary hover:opacity-75"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  {/* Curated language toggle pills */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {CURATED_LANGUAGES.map((lang) => {
                      const inList = editForm.languages.includes(lang.code);
                      return (
                        <button
                          key={lang.code}
                          type="button"
                          onClick={() => {
                            if (inList) {
                              setEditForm((s) => ({
                                ...s,
                                languages: s.languages.filter((x) => x !== lang.code),
                              }));
                            } else {
                              setEditForm((s) => ({ ...s, languages: [...s.languages, lang.code] }));
                            }
                          }}
                          className={cx(
                            "px-2.5 py-1 rounded-lg text-xs font-medium transition border",
                            inList
                              ? "bg-primary text-primary-fg border-primary font-semibold"
                              : "bg-surface border-border text-muted hover:text-foreground"
                          )}
                        >
                          {lang.label} ({lang.code.toUpperCase()})
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 5. Concurrency Limit & Routing Availability */}
                <div className="space-y-4 pt-2 border-t border-border">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <Zap className="size-3.5" /> Concurrency & Routing Availability
                  </label>

                  <Field
                    label="Requests at a time (Concurrency Cap)"
                    hint="Maximum active open leads this consultant can hold before new leads overflow to the next agent."
                  >
                    <div className="flex items-center gap-3">
                      <Input
                        type="number"
                        min={1}
                        max={50}
                        value={editForm.maxOpen}
                        onChange={(e) =>
                          setEditForm((s) => ({
                            ...s,
                            maxOpen: Math.max(1, Math.min(50, Number(e.target.value) || 1)),
                          }))
                        }
                        className="w-24 font-bold"
                      />
                      <span className="text-xs text-muted">
                        {editForm.maxOpen === 1
                          ? "Strict 1-at-a-time (VIP or custom luxury inquiries)"
                          : `High concurrency (${editForm.maxOpen} simultaneous leads)`}
                      </span>
                    </div>
                  </Field>

                  {/* Active Toggle Card */}
                  <label className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-surface-2/40 cursor-pointer hover:bg-surface-2 transition">
                    <div>
                      <div className="text-sm font-semibold text-foreground">Available for Inbound Requests</div>
                      <div className="text-xs text-muted">
                        When enabled, the automated FIFO queue dispatches leads to this consultant during shift hours.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={editForm.active}
                      onChange={(e) => setEditForm((s) => ({ ...s, active: e.target.checked }))}
                      className="size-5 rounded border-border text-primary focus:ring-primary"
                    />
                  </label>
                </div>

                {saveProfileMutation.error && <Alert tone="danger">{errorText(saveProfileMutation.error)}</Alert>}
              </div>

              {/* Drawer Footer */}
              <div className="flex items-center justify-end gap-2 border-t border-border p-4 bg-surface-2/30">
                <Button variant="ghost" onClick={() => setEditingConsultant(null)}>
                  Cancel
                </Button>
                <Button
                  loading={saveProfileMutation.isPending}
                  onClick={() => saveProfileMutation.mutate(editingConsultant.id)}
                  className="gap-1.5"
                >
                  <Check className="size-4" />
                  Save Changes
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* BULK SHIFT MODAL */}
      {isBulkShiftOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/40 backdrop-blur-xs" onClick={() => setIsBulkShiftOpen(false)} />
          <div className="relative w-full max-w-md rounded-2xl border border-border bg-surface p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Clock className="size-5 text-primary" />
                <h3 className="font-semibold text-foreground">Set Shift for {selectedIds.length} Consultants</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkShiftOpen(false)}
                className="text-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Shift Starts (IST)">
                  <Input
                    type="time"
                    value={bulkShift.start}
                    onChange={(e) => setBulkShift((s) => ({ ...s, start: e.target.value }))}
                  />
                </Field>
                <Field label="Shift Ends (IST)">
                  <Input
                    type="time"
                    value={bulkShift.end}
                    onChange={(e) => setBulkShift((s) => ({ ...s, end: e.target.value }))}
                  />
                </Field>
              </div>

              <div className="space-y-1">
                <span className="text-xs font-medium text-foreground">Working Days</span>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map((d, i) => {
                    const checked = bulkShift.workDays.includes(i);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setBulkShift((s) => ({ ...s, workDays: toggle(s.workDays, i, !checked) as number[] }))
                        }
                        className={cx(
                          "px-2.5 py-1 rounded text-xs font-medium transition border",
                          checked
                            ? "bg-primary text-primary-fg border-primary font-semibold"
                            : "bg-surface-2 text-muted border-border hover:text-foreground"
                        )}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {bulkApplyMutation.error && <Alert tone="danger">{errorText(bulkApplyMutation.error)}</Alert>}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button variant="ghost" onClick={() => setIsBulkShiftOpen(false)}>
                Cancel
              </Button>
              <Button loading={bulkApplyMutation.isPending} onClick={() => bulkApplyMutation.mutate()}>
                Apply Shift to {selectedIds.length} Consultants
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Team Operating Hours Card (Booking desk, Holidays, Services) */
function TeamForm({ team }: { team: CrmTeam }) {
  const qc = useQueryClient();
  const saved = { start: hhmm(team.startMin), end: team.endMin >= 1440 ? "23:59" : hhmm(team.endMin) };
  const [t, setT] = useState({
    workDays: team.workDays,
    start: saved.start,
    end: saved.end,
    allHours: team.allHours,
    holidays: [...team.holidays],
  });
  const [errors, setErrors] = useState<TeamErrors>({});
  const save = useMutation({
    mutationFn: (body: { workDays: number[]; startMin: number; endMin: number; allHours: boolean; holidays: string[] }) =>
      api(`ops/crm/teams/${team.key}`, { method: "PUT", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm-teams"] }),
  });

  const request = () => {
    const usable = !Object.values(teamTimesError(t.start, t.end)).some(Boolean);
    const start = usable ? t.start : saved.start;
    const end = usable ? t.end : saved.end;
    return {
      workDays: t.workDays,
      startMin: minutes(start),
      endMin: end === "23:59" ? 1440 : minutes(end),
      allHours: t.allHours,
      holidays: holidaysError(t.holidays.join(", ")) ? team.holidays : t.holidays,
    };
  };

  const retime = (next: { start: string; end: string }) =>
    setErrors((current) => (current.start || current.end ? { ...current, ...teamTimesError(next.start, next.end) } : current));

  const submit = () => {
    if (save.isPending) return;
    const found = teamErrors({ ...t, holidays: t.holidays.join(", ") });
    setErrors(found);
    if (Object.values(found).some(Boolean)) {
      save.reset();
      return;
    }
    save.mutate(request());
  };

  return (
    <Card className="space-y-4 p-5 border border-border shadow-card">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-foreground text-base">{team.name}</h3>
          <p className="text-xs text-muted">Desk Key: {team.key}</p>
        </div>
        <Badge tone={t.allHours ? "success" : "info"} className="text-xs">
          {t.allHours ? "24/7 Active" : "Scheduled Shift"}
        </Badge>
      </div>

      <label className="flex items-center gap-2.5 text-sm p-3 rounded-xl border border-border bg-surface-2/40 cursor-pointer">
        <input
          type="checkbox"
          checked={t.allHours}
          onChange={(e) => {
            setT((s) => ({ ...s, allHours: e.target.checked }));
            setErrors({});
          }}
          className="size-4 rounded border-border text-primary"
        />
        <div className="min-w-0">
          <div className="font-medium text-foreground">Open 24 hours, every day</div>
          <div className="text-xs text-muted">Response clocks run around the clock without cut-offs</div>
        </div>
      </label>

      {!t.allHours && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Opens (IST)" error={errors.start}>
              <Input
                type="time"
                value={t.start}
                aria-invalid={!!errors.start}
                onChange={(e) => {
                  setT((s) => ({ ...s, start: e.target.value }));
                  retime({ start: e.target.value, end: t.end });
                }}
                onBlur={() => setErrors((current) => ({ ...current, ...teamTimesError(t.start, t.end) }))}
              />
            </Field>
            <Field label="Closes (IST)" error={errors.end}>
              <Input
                type="time"
                value={t.end}
                aria-invalid={!!errors.end}
                onChange={(e) => {
                  setT((s) => ({ ...s, end: e.target.value }));
                  retime({ start: t.start, end: e.target.value });
                }}
                onBlur={() => setErrors((current) => ({ ...current, ...teamTimesError(t.start, t.end) }))}
              />
            </Field>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-medium text-foreground">Operational Days</span>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {DAYS.map((d, i) => (
                <label
                  key={d}
                  className={cx(
                    "flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition",
                    t.workDays.includes(i)
                      ? "bg-primary/10 border-primary text-primary font-semibold"
                      : "bg-surface-2 border-border text-muted"
                  )}
                >
                  <input
                    type="checkbox"
                    checked={t.workDays.includes(i)}
                    onChange={(e) => {
                      setT((s) => ({ ...s, workDays: toggle(s.workDays, i, e.target.checked) as number[] }));
                      setErrors((current) => ({ ...current, days: undefined }));
                    }}
                    className="sr-only"
                  />
                  {d}
                </label>
              ))}
            </div>
            {errors.days && (
              <p className="mt-1 text-xs text-danger" role="alert">
                {errors.days}
              </p>
            )}
          </div>

          <MultiDatePicker
            label="Closed on (Holidays)"
            futureOnly
            hint="Pick the calendar days this desk is closed."
            value={t.holidays}
            error={errors.holidays}
            onChange={(holidays) => {
              setT((s) => ({ ...s, holidays }));
              setErrors((current) => ({ ...current, holidays: holidaysError(holidays.join(", ")) }));
            }}
          />
        </div>
      )}

      {save.error && <Alert tone="danger">{errorText(save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">Team hours updated.</Alert>}

      <Button loading={save.isPending} onClick={submit} className="w-full">
        Save Desk Hours
      </Button>
    </Card>
  );
}
