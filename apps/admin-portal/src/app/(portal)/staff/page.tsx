"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Filter,
  Key,
  Lock,
  LogOut,
  Mail,
  MoreVertical,
  Phone,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { DataTable } from "@/components/ui/data";
import { Alert, Badge, Button, Card, cx, Field, Input } from "@/components/ui/kit";
import { PasswordInput } from "@/components/ui/password-input";
import { useGuardedEdit } from "@/hooks/use-guarded-edit";
import { useSession } from "@/hooks/use-session";
import { StaffMember, useStaff } from "@/hooks/use-staff";
import { useRefusedEditCaret } from "@/hooks/use-validated-search";
import { blockedIps, blockedName, ipAllowlistError, rolesError, staffNameError, temporaryPasswordError } from "@/lib/admin-form-validation";
import { normaliseSearch } from "@/lib/admin-input-validation";
import { api, errorText } from "@/lib/api";
import { date, statusLabel } from "@/lib/format";
import { readStaffEmail, readStaffPhone, staffEmailError, staffPhoneError } from "@/lib/staff-login-validation";

const ALL_ROLES = [
  { id: "ADMIN", label: "Admin", desc: "User management, access policies & system config" },
  { id: "OPS_MANAGER", label: "Ops Manager", desc: "Fulfillment, task assignments & booking overrides" },
  { id: "CONSULTANT", label: "Sales Consultant", desc: "Inbound CRM leads, quotes & WhatsApp outreach" },
  { id: "SUPPORT_AGENT", label: "Support Agent", desc: "Customer tickets, flight amendments & cancellations" },
  { id: "FINANCE", label: "Finance", desc: "Pricing markups, discounts, refunds & settlements" },
  { id: "CONTENT_EDITOR", label: "Content Editor", desc: "Packages, destinations, blogs & hero banners" },
] as const;

type RoleFilter = "ALL" | "ADMIN" | "OPS_MANAGER" | "CONSULTANT" | "SUPPORT_AGENT" | "FINANCE" | "CONTENT_EDITOR";

export default function StaffPage() {
  const qc = useQueryClient();
  const { can, user: currentUser } = useSession();
  const staff = useStaff();

  // Search and Filter State
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "SUSPENDED">("ALL");

  // Slide-over & Modal States
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [resetStaff, setResetStaff] = useState<StaffMember | null>(null);
  const [statusStaff, setStatusStaff] = useState<{ staff: StaffMember; nextStatus: "ACTIVE" | "SUSPENDED" } | null>(null);
  const [deleteStaff, setDeleteStaff] = useState<StaffMember | null>(null);
  const [revokeStaff, setRevokeStaff] = useState<StaffMember | null>(null);
  const [credentialCard, setCredentialCard] = useState<{ name: string; email: string; password: string } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Form State for Create
  const [createForm, setCreateForm] = useState({ name: "", email: "", phone: "", password: "", ips: "" });
  const [createRoles, setCreateRoles] = useState<string[]>(["CONSULTANT"]);
  const [createErrors, setCreateErrors] = useState<Partial<Record<"name" | "email" | "phone" | "password" | "ips" | "roles", string>>>({});

  // Form State for Edit
  const [editForm, setEditForm] = useState({ name: "", phone: "", ips: "" });
  const [editRoles, setEditRoles] = useState<string[]>([]);
  const [editError, setEditError] = useState<string | null>(null);
  const [editPhoneError, setEditPhoneError] = useState<string | undefined>(undefined);

  // Form State for Password Reset
  const [tempPassword, setTempPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);

  const guarded = useGuardedEdit();
  const keepCaret = useRefusedEditCaret();

  // Active Menu / Action Sheet
  const [actionMenuStaff, setActionMenuStaff] = useState<StaffMember | null>(null);

  // --- MUTATIONS ---
  const createMutation = useMutation({
    mutationFn: () =>
      api<{ id: string }>("admin/staff", {
        method: "POST",
        body: {
          name: createForm.name.trim(),
          email: createForm.email.trim(),
          phone: createForm.phone.trim() || undefined,
          password: createForm.password,
          roles: createRoles,
          ipAllowlist: createForm.ips.split(",").map((x) => x.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => {
      setCredentialCard({
        name: createForm.name.trim(),
        email: createForm.email.trim(),
        password: createForm.password,
      });
      setCreateForm({ name: "", email: "", phone: "", password: "", ips: "" });
      setCreateRoles(["CONSULTANT"]);
      setCreateErrors({});
      setIsAddOpen(false);
      qc.invalidateQueries({ queryKey: ["staff"] });
    },
  });

  const editMutation = useMutation({
    mutationFn: (id: string) =>
      api(`admin/staff/${id}`, {
        method: "PUT",
        body: {
          name: editForm.name.trim() || undefined,
          phone: editForm.phone.trim() || undefined,
          roles: editRoles,
          ipAllowlist: editForm.ips.split(",").map((x) => x.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => {
      setEditingStaff(null);
      setEditError(null);
      qc.invalidateQueries({ queryKey: ["staff"] });
    },
    onError: (err) => setEditError(errorText(err)),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "ACTIVE" | "SUSPENDED" }) =>
      api(`admin/staff/${id}/status`, {
        method: "PATCH",
        body: { status },
      }),
    onSuccess: () => {
      setStatusStaff(null);
      qc.invalidateQueries({ queryKey: ["staff"] });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      api(`admin/staff/${id}/reset-password`, {
        method: "POST",
        body: { password },
      }),
    onSuccess: () => {
      setResetStaff(null);
      setTempPassword("");
      setResetError(null);
      qc.invalidateQueries({ queryKey: ["staff"] });
    },
    onError: (err) => setResetError(errorText(err)),
  });

  const revokeSessionsMutation = useMutation({
    mutationFn: (id: string) =>
      api(`admin/staff/${id}/revoke-sessions`, {
        method: "POST",
      }),
    onSuccess: () => {
      setRevokeStaff(null);
      qc.invalidateQueries({ queryKey: ["staff"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      api(`admin/staff/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setDeleteStaff(null);
      qc.invalidateQueries({ queryKey: ["staff"] });
    },
  });

  // --- FILTERED STAFF LIST ---
  const filteredList = useMemo(() => {
    return staff.list.filter((s) => {
      // Search match
      const query = search.trim().toLowerCase();
      if (query) {
        const nameMatch = (s.name ?? "").toLowerCase().includes(query);
        const emailMatch = (s.email ?? "").toLowerCase().includes(query);
        const phoneMatch = (s.phone ?? "").toLowerCase().includes(query);
        if (!nameMatch && !emailMatch && !phoneMatch) return false;
      }

      // Role match
      if (roleFilter !== "ALL") {
        if (!s.roles.includes(roleFilter)) return false;
      }

      // Status match
      if (statusFilter !== "ALL") {
        if (s.status !== statusFilter) return false;
      }

      return true;
    });
  }, [staff.list, search, roleFilter, statusFilter]);

  // --- METRICS ---
  const totalStaffCount = staff.list.length;
  const consultantCount = staff.list.filter((s) => s.roles.includes("CONSULTANT")).length;
  const compliant2faCount = staff.list.filter((s) => s.totpEnabled).length;
  const compliancePct = totalStaffCount > 0 ? Math.round((compliant2faCount / totalStaffCount) * 100) : 0;
  const suspendedCount = staff.list.filter((s) => s.status === "SUSPENDED" || (s.lockedUntil && new Date(s.lockedUntil) > new Date())).length;

  const generateRandomPassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
    let pwd = "Anytym#";
    for (let i = 0; i < 8; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return pwd;
  };

  const openEditModal = (member: StaffMember) => {
    setEditingStaff(member);
    setEditForm({
      name: member.name ?? "",
      phone: member.phone ?? "",
      ips: (member.ipAllowlist ?? []).join(", "),
    });
    setEditRoles([...member.roles]);
    setEditError(null);
    setEditPhoneError(undefined);
    setActionMenuStaff(null);
  };

  const openResetModal = (member: StaffMember) => {
    setResetStaff(member);
    setTempPassword(generateRandomPassword());
    setResetError(null);
    setActionMenuStaff(null);
  };

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Staff & Access Governance</h1>
          <p className="mt-1 text-sm text-muted">
            Manage your team directory, role-based privileges, credential security, and live session state.
          </p>
        </div>
        {can("ADMIN") && (
          <Button
            onClick={() => {
              setCreateForm({ name: "", email: "", phone: "", password: generateRandomPassword(), ips: "" });
              setCreateRoles(["CONSULTANT"]);
              setCreateErrors({});
              setIsAddOpen(true);
            }}
            className="flex items-center gap-2"
          >
            <UserPlus className="size-4" />
            Add staff member
          </Button>
        )}
      </div>

      {/* METRIC KPI RIBBON */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Users className="size-5" />
          </div>
          <div>
            <div className="text-xs font-medium uppercase text-muted">Total Staff</div>
            <div className="text-xl font-bold text-foreground">{totalStaffCount}</div>
            <div className="text-[11px] text-muted">Active organizational accounts</div>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
            <UserCheck className="size-5" />
          </div>
          <div>
            <div className="text-xs font-medium uppercase text-muted">Sales Consultants</div>
            <div className="text-xl font-bold text-foreground">{consultantCount}</div>
            <div className="text-[11px] text-muted">Handling inbound leads & quotes</div>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div
            className={cx(
              "flex size-11 items-center justify-center rounded-xl",
              compliancePct >= 80
                ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
                : "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400"
            )}
          >
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <div className="text-xs font-medium uppercase text-muted">2FA Adoption Rate</div>
            <div className="text-xl font-bold text-foreground">{compliancePct}%</div>
            <div className="text-[11px] text-muted">
              {compliant2faCount} of {totalStaffCount} accounts protected
            </div>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div
            className={cx(
              "flex size-11 items-center justify-center rounded-xl",
              suspendedCount > 0 ? "bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400" : "bg-surface-2 text-muted"
            )}
          >
            <UserX className="size-5" />
          </div>
          <div>
            <div className="text-xs font-medium uppercase text-muted">Suspended / Locked</div>
            <div className="text-xl font-bold text-foreground">{suspendedCount}</div>
            <div className="text-[11px] text-muted">Access suspended or rate-locked</div>
          </div>
        </Card>
      </div>

      {/* SEARCH AND FILTERS BAR */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Live Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, or phone..."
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

          {/* Status selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted">Status:</span>
            <div className="flex rounded-xl border border-border bg-surface-2 p-0.5 text-xs">
              {(["ALL", "ACTIVE", "SUSPENDED"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={cx(
                    "px-3 py-1.5 font-medium rounded-lg transition",
                    statusFilter === s ? "bg-surface text-foreground shadow-sm font-semibold" : "text-muted hover:text-foreground"
                  )}
                >
                  {s === "ALL" ? "All" : statusLabel(s)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Role Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
          <span className="text-xs font-semibold text-muted mr-1.5 flex items-center gap-1">
            <Filter className="size-3.5" /> Department:
          </span>
          {[
            { id: "ALL", label: "All Staff", count: staff.list.length },
            { id: "ADMIN", label: "Admins", count: staff.list.filter((s) => s.roles.includes("ADMIN") || s.roles.includes("SUPER_ADMIN")).length },
            { id: "OPS_MANAGER", label: "Operations", count: staff.list.filter((s) => s.roles.includes("OPS_MANAGER")).length },
            { id: "CONSULTANT", label: "Consultants", count: consultantCount },
            { id: "SUPPORT_AGENT", label: "Support", count: staff.list.filter((s) => s.roles.includes("SUPPORT_AGENT")).length },
            { id: "FINANCE", label: "Finance", count: staff.list.filter((s) => s.roles.includes("FINANCE")).length },
            { id: "CONTENT_EDITOR", label: "Content", count: staff.list.filter((s) => s.roles.includes("CONTENT_EDITOR")).length },
          ].map((tab) => {
            const active = roleFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleFilter(tab.id as RoleFilter)}
                className={cx(
                  "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition",
                  active
                    ? "bg-primary text-primary-fg shadow-sm font-semibold"
                    : "bg-surface border border-border text-foreground hover:bg-surface-2"
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cx(
                    "px-1.5 py-0.2 rounded-full text-[10px]",
                    active ? "bg-white/20 text-white" : "bg-surface-2 text-muted"
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* STAFF DATA TABLE */}
      <DataTable
        rows={filteredList}
        loading={staff.isLoading}
        error={staff.error}
        rowKey={(s) => s.id}
        empty={search || roleFilter !== "ALL" || statusFilter !== "ALL" ? "No staff match your filters" : "No staff accounts registered"}
        columns={[
          {
            header: "Staff Member",
            cell: (s) => {
              const initials = (s.name ?? s.email ?? "U")
                .split(" ")
                .map((x) => x[0])
                .slice(0, 2)
                .join("")
                .toUpperCase();
              return (
                <div className="flex items-center gap-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary font-bold text-xs uppercase shadow-xs">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground flex items-center gap-2 truncate">
                      <span>{s.name || "Unnamed Staff"}</span>
                      {s.id === currentUser?.id && (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/15 text-primary">
                          You
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted truncate flex items-center gap-2">
                      <Mail className="size-3 text-muted/80 shrink-0" />
                      <span>{s.email}</span>
                      {s.phone && (
                        <>
                          <span className="text-border">•</span>
                          <Phone className="size-3 text-muted/80 shrink-0" />
                          <span className="truncate max-w-[160px] font-mono text-[11px]">{s.phone}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            },
          },
          {
            header: "Assigned Roles",
            cell: (s) => (
              <div className="flex flex-wrap gap-1">
                {s.roles.map((r) => {
                  let badgeTone: "info" | "success" | "warning" | "danger" | "neutral" = "neutral";
                  if (r === "SUPER_ADMIN" || r === "ADMIN") badgeTone = "info";
                  else if (r === "CONSULTANT") badgeTone = "success";
                  else if (r === "OPS_MANAGER") badgeTone = "warning";
                  else if (r === "FINANCE") badgeTone = "neutral";
                  return (
                    <Badge key={r} tone={badgeTone} className="text-[11px] font-semibold">
                      {statusLabel(r)}
                    </Badge>
                  );
                })}
              </div>
            ),
          },
          {
            header: "Security (2FA)",
            cell: (s) => {
              const isLocked = Boolean(s.lockedUntil && new Date(s.lockedUntil) > new Date());
              if (isLocked) {
                return (
                  <Badge tone="danger" className="flex items-center gap-1 text-[11px]">
                    <ShieldAlert className="size-3" />
                    Locked out
                  </Badge>
                );
              }
              return (
                <Badge tone={s.totpEnabled ? "success" : "warning"} className="flex items-center gap-1 text-[11px]">
                  {s.totpEnabled ? <ShieldCheck className="size-3" /> : <Shield className="size-3" />}
                  {s.totpEnabled ? "2FA Active" : "2FA Off"}
                </Badge>
              );
            },
          },
          {
            header: "Status",
            cell: (s) => (
              <Badge tone={s.status === "ACTIVE" ? "success" : "danger"} className="text-[11px] font-semibold">
                {statusLabel(s.status)}
              </Badge>
            ),
          },
          {
            header: "Added",
            cell: (s) => <span className="text-xs text-muted">{date(s.createdAt)}</span>,
          },
          {
            header: "Manage",
            cell: (s) => {
              const isSuper = s.roles.includes("SUPER_ADMIN");
              const userIsSuper = currentUser?.roles.includes("SUPER_ADMIN");
              const canModify = can("ADMIN") && (!isSuper || userIsSuper);

              if (!canModify) {
                return <span className="text-xs text-muted/60 italic">Protected</span>;
              }

              return (
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditModal(s);
                    }}
                    title="Edit Profile & Roles"
                    className="flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-foreground hover:border-primary/40 hover:bg-primary-soft transition"
                  >
                    <Edit3 className="size-3.5 text-primary" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openResetModal(s);
                    }}
                    title="Reset Password & Unlock"
                    className="flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-foreground hover:border-amber-500/40 hover:bg-amber-500/10 transition"
                  >
                    <Key className="size-3.5 text-amber-500" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActionMenuStaff(s);
                    }}
                    title="All Actions & Security Options"
                    className="flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-foreground hover:bg-surface-2 transition"
                  >
                    <MoreVertical className="size-4" />
                  </button>
                </div>
              );
            },
          },
        ]}
      />

      {/* --- SLIDE-OVER ONBOARDING DRAWER (ADD STAFF) --- */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Backdrop */}
          <div className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity" onClick={() => setIsAddOpen(false)} />

          {/* Slide-over panel */}
          <div className="relative z-50 w-full max-w-lg bg-surface border-l border-border shadow-2xl flex flex-col h-full overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border p-5 sticky top-0 bg-surface/95 backdrop-blur-sm z-10">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <UserPlus className="size-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground">Onboard Staff Member</h2>
                  <p className="text-xs text-muted">Create account, grant roles, and issue initial credentials.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            <form
              noValidate
              className="p-6 space-y-4 flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (createMutation.isPending) return;
                const name = normaliseSearch(createForm.name);
                const email = createForm.email.trim();
                const found = {
                  name: staffNameError(name),
                  email: staffEmailError(email),
                  phone: staffPhoneError(createForm.phone),
                  password: temporaryPasswordError(createForm.password),
                  ips: ipAllowlistError(createForm.ips),
                  roles: rolesError(
                    createRoles,
                    ALL_ROLES.map((r) => r.id)
                  ),
                };
                setCreateForm((s) => ({ ...s, name, email }));
                setCreateErrors(found);
                if (Object.values(found).some(Boolean)) return;
                createMutation.mutate();
              }}
            >
              <Field label="Full Name" error={createErrors.name} required>
                <Input
                  required
                  maxLength={120}
                  placeholder="e.g. Ramesh Varma"
                  value={createForm.name}
                  onChange={(e) => {
                    const next = guarded(e, createForm.name, blockedName);
                    setCreateForm((s) => ({ ...s, name: next.value }));
                    setCreateErrors((curr) => ({ ...curr, name: next.error }));
                  }}
                  onBlur={() => {
                    const name = normaliseSearch(createForm.name);
                    setCreateForm((s) => ({ ...s, name }));
                    setCreateErrors((curr) => ({ ...curr, name: staffNameError(name) }));
                  }}
                />
              </Field>

              <Field label="Work Email Address" error={createErrors.email} required>
                <Input
                  type="text"
                  inputMode="email"
                  required
                  maxLength={254}
                  autoComplete="off"
                  placeholder="name@anytymfly.com"
                  value={createForm.email}
                  onChange={(e) => {
                    const typing = /^(?:insertText|insertCompositionText|delete)/u.test((e.nativeEvent as InputEvent).inputType ?? "");
                    const next = readStaffEmail(e.target.value, createForm.email, typing, createErrors.email);
                    if (next.value !== e.target.value) keepCaret(e.target, createForm.email.length);
                    setCreateForm((s) => ({ ...s, email: next.value }));
                    setCreateErrors((curr) => ({ ...curr, email: next.error }));
                  }}
                  onBlur={() => {
                    const email = createForm.email.trim();
                    setCreateForm((s) => ({ ...s, email }));
                    setCreateErrors((curr) => ({ ...curr, email: staffEmailError(email) }));
                  }}
                />
              </Field>

              <Field
                label="Phone Number (Optional)"
                hint="10-digit Indian mobile number or international E.164 (max 15 digits)."
                error={createErrors.phone}
              >
                <Input
                  type="tel"
                  maxLength={18}
                  placeholder="+91 98765 43210"
                  value={createForm.phone}
                  onChange={(e) => {
                    const next = readStaffPhone(e.target.value, createForm.phone);
                    setCreateForm((s) => ({ ...s, phone: next.value }));
                    setCreateErrors((curr) => ({ ...curr, phone: next.error }));
                  }}
                  onBlur={() => {
                    setCreateErrors((curr) => ({ ...curr, phone: staffPhoneError(createForm.phone) }));
                  }}
                />
              </Field>

              <Field
                label="Temporary Password"
                hint="Minimum 12 characters. The user will be required to enable 2FA on first sign-in."
                error={createErrors.password}
                required
              >
                <div className="flex gap-2">
                  <div className="flex-1">
                    <PasswordInput
                      required
                      autoComplete="new-password"
                      value={createForm.password}
                      onChange={(e) => {
                        setCreateForm((s) => ({ ...s, password: e.target.value }));
                        setCreateErrors((curr) => ({ ...curr, password: curr.password ? temporaryPasswordError(e.target.value) : undefined }));
                      }}
                      onBlur={() => setCreateErrors((curr) => ({ ...curr, password: temporaryPasswordError(createForm.password) }))}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setCreateForm((s) => ({ ...s, password: generateRandomPassword() }))}
                    className="shrink-0 text-xs px-3"
                  >
                    <RefreshCw className="size-3.5" />
                    Auto
                  </Button>
                </div>
              </Field>

              <Field label="Allowed IP Addresses (Optional)" hint="Leave empty to allow all IPs, or enter comma-separated IPv4 / CIDRs." error={createErrors.ips}>
                <Input
                  value={createForm.ips}
                  placeholder="e.g. 103.21.244.0/24, 49.204.110.15"
                  onChange={(e) => {
                    const next = guarded(e, createForm.ips, blockedIps);
                    setCreateForm((s) => ({ ...s, ips: next.value }));
                    setCreateErrors((curr) => ({ ...curr, ips: next.error }));
                  }}
                  onBlur={() => setCreateErrors((curr) => ({ ...curr, ips: ipAllowlistError(createForm.ips) }))}
                />
              </Field>

              {/* Roles Selector */}
              <div className="space-y-2 pt-2 border-t border-border/60">
                <div className="flex items-center justify-between">
                  <label className="text-[13px] font-semibold text-foreground">
                    Assigned Roles <span className="text-danger">*</span>
                  </label>
                  <span className="text-xs text-muted">{createRoles.length} selected</span>
                </div>
                <div className="space-y-2">
                  {ALL_ROLES.map((r) => {
                    const isChecked = createRoles.includes(r.id);
                    return (
                      <label
                        key={r.id}
                        className={cx(
                          "flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition text-left",
                          isChecked
                            ? "border-primary/50 bg-primary/5 shadow-xs"
                            : "border-border bg-surface hover:bg-surface-2"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const next = e.target.checked ? [...createRoles, r.id] : createRoles.filter((x) => x !== r.id);
                            setCreateRoles(next);
                            setCreateErrors((curr) => ({ ...curr, roles: rolesError(next, ALL_ROLES.map((x) => x.id)) }));
                          }}
                          className="mt-0.5 rounded border-border text-primary focus:ring-primary"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-foreground">{r.label}</div>
                          <div className="text-[11px] text-muted leading-relaxed">{r.desc}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
                {createErrors.roles && <p className="text-xs text-danger">{createErrors.roles}</p>}
              </div>

              {createMutation.error && <Alert tone="danger">{errorText(createMutation.error)}</Alert>}

              <div className="pt-4 flex gap-3">
                <Button type="button" variant="secondary" onClick={() => setIsAddOpen(false)} className="flex-1">
                  Cancel
                </Button>
                <Button type="submit" loading={createMutation.isPending} disabled={createRoles.length === 0} className="flex-1">
                  Create Staff Member
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- POST-CREATION CREDENTIAL CARD MODAL --- */}
      {credentialCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setCredentialCard(null)} />
          <Card className="relative z-10 w-full max-w-lg p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex size-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
                <CheckCircle2 className="size-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Staff Member Created Successfully</h3>
                <p className="text-xs text-muted">Initial temporary credentials are ready to share with {credentialCard.name}.</p>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-2.5 font-mono text-xs">
              <div className="flex justify-between items-center">
                <span className="text-muted">Login URL:</span>
                <span className="font-semibold text-foreground">https://admin.anytymfly.com/login</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted">Work Email:</span>
                <span className="font-semibold text-foreground">{credentialCard.email}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted">Temporary Password:</span>
                <span className="font-bold text-primary">{credentialCard.password}</span>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  navigator.clipboard.writeText(
                    `Work Email: ${credentialCard.email}\nTemporary Password: ${credentialCard.password}\nLogin URL: https://admin.anytymfly.com/login`
                  );
                  setCopiedCreds(true);
                  setTimeout(() => setCopiedCreds(false), 2000);
                }}
                className="flex-1 text-xs"
              >
                {copiedCreds ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                {copiedCreds ? "Copied" : "Copy Credentials"}
              </Button>

              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  const message = `Welcome to Raah, ${credentialCard.name}!\n\nYour staff account has been set up:\n• Portal: https://admin.anytymfly.com/login\n• Email: ${credentialCard.email}\n• Temp Password: ${credentialCard.password}\n\nPlease sign in and configure your 2-Factor Authentication (2FA) immediately.`;
                  navigator.clipboard.writeText(message);
                  setCopiedInvite(true);
                  setTimeout(() => setCopiedInvite(false), 2000);
                }}
                className="flex-1 text-xs"
              >
                {copiedInvite ? <Check className="size-3.5" /> : <Mail className="size-3.5" />}
                {copiedInvite ? "Invite Copied" : "Copy Invite Template"}
              </Button>
            </div>

            <div className="pt-2 flex justify-end">
              <Button variant="secondary" onClick={() => setCredentialCard(null)}>
                Done
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* --- EDIT STAFF MODAL --- */}
      {editingStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setEditingStaff(null)} />
          <Card className="relative z-10 w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">Edit Staff Profile & Roles</h3>
                <p className="text-xs text-muted">{editingStaff.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="rounded-lg p-1 text-muted hover:bg-surface-2"
              >
                <X className="size-4" />
              </button>
            </div>

            <form
              noValidate
              className="space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (editMutation.isPending) return;
                const phoneErr = staffPhoneError(editForm.phone);
                setEditPhoneError(phoneErr);
                if (phoneErr) return;
                editMutation.mutate(editingStaff.id);
              }}
            >
              <Field label="Full Name">
                <Input
                  value={editForm.name}
                  onChange={(e) => setEditForm((s) => ({ ...s, name: e.target.value }))}
                />
              </Field>

              <Field
                label="Phone Number (Optional)"
                hint="10-digit Indian mobile number or international E.164 (max 15 digits)."
                error={editPhoneError}
              >
                <Input
                  type="tel"
                  maxLength={18}
                  placeholder="+91 98765 43210"
                  value={editForm.phone}
                  onChange={(e) => {
                    const next = readStaffPhone(e.target.value, editForm.phone);
                    setEditForm((s) => ({ ...s, phone: next.value }));
                    setEditPhoneError(next.error);
                  }}
                  onBlur={() => {
                    setEditPhoneError(staffPhoneError(editForm.phone));
                  }}
                />
              </Field>

              <Field label="Allowed IP Addresses (Comma Separated)" hint="Optional. Exact IPv4 or CIDRs.">
                <Input
                  value={editForm.ips}
                  onChange={(e) => setEditForm((s) => ({ ...s, ips: e.target.value }))}
                />
              </Field>

              <div className="space-y-2 pt-2 border-t border-border/60">
                <label className="text-[13px] font-semibold text-foreground">Assigned Roles</label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {ALL_ROLES.map((r) => {
                    const isChecked = editRoles.includes(r.id);
                    return (
                      <label
                        key={r.id}
                        className={cx(
                          "flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer",
                          isChecked ? "border-primary/50 bg-primary/5" : "border-border bg-surface"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const next = e.target.checked ? [...editRoles, r.id] : editRoles.filter((x) => x !== r.id);
                            setEditRoles(next);
                          }}
                          className="rounded border-border text-primary focus:ring-primary"
                        />
                        <span className="font-medium text-foreground">{r.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {editError && <Alert tone="danger">{editError}</Alert>}

              <div className="pt-3 flex gap-2 justify-end">
                <Button type="button" variant="secondary" onClick={() => setEditingStaff(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={editMutation.isPending} disabled={editRoles.length === 0}>
                  Save Changes
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* --- RESET PASSWORD MODAL --- */}
      {resetStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setResetStaff(null)} />
          <Card className="relative z-10 w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
                <Key className="size-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Reset Temporary Password</h3>
                <p className="text-xs text-muted">Generate new credentials and clear lockouts for {resetStaff.email}</p>
              </div>
            </div>

            <form
              noValidate
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (resetPasswordMutation.isPending) return;
                resetPasswordMutation.mutate({ id: resetStaff.id, password: tempPassword });
              }}
            >
              <Field label="New Temporary Password" hint="Minimum 12 characters. Active sessions will be terminated.">
                <div className="flex gap-2">
                  <Input
                    required
                    value={tempPassword}
                    onChange={(e) => setTempPassword(e.target.value)}
                    className="font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setTempPassword(generateRandomPassword())}
                    className="shrink-0 text-xs px-2.5"
                  >
                    <RefreshCw className="size-3.5" />
                  </Button>
                </div>
              </Field>

              {resetError && <Alert tone="danger">{resetError}</Alert>}

              <div className="pt-2 flex gap-2 justify-end">
                <Button type="button" variant="secondary" onClick={() => setResetStaff(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  loading={resetPasswordMutation.isPending}
                  disabled={tempPassword.length < 12}
                >
                  Set Password & Unlock
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* --- SUSPEND / REACTIVATE CONFIRMATION DIALOG --- */}
      {statusStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setStatusStaff(null)} />
          <Card className="relative z-10 w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div
                className={cx(
                  "flex size-10 items-center justify-center rounded-xl",
                  statusStaff.nextStatus === "SUSPENDED"
                    ? "bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400"
                    : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
                )}
              >
                {statusStaff.nextStatus === "SUSPENDED" ? <Lock className="size-5" /> : <Unlock className="size-5" />}
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">
                  {statusStaff.nextStatus === "SUSPENDED" ? "Suspend Staff Account" : "Reactivate Staff Account"}
                </h3>
                <p className="text-xs text-muted">{statusStaff.staff.email}</p>
              </div>
            </div>

            <p className="text-xs text-foreground/80 leading-relaxed">
              {statusStaff.nextStatus === "SUSPENDED"
                ? "Suspending this account will immediately revoke all active JWT sessions and prevent sign-in until reactivated by an administrator."
                : "Reactivating this account will allow the employee to log in using their existing credentials and 2FA."}
            </p>

            <div className="pt-2 flex gap-2 justify-end">
              <Button type="button" variant="secondary" onClick={() => setStatusStaff(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={statusStaff.nextStatus === "SUSPENDED" ? "danger" : "primary"}
                loading={statusMutation.isPending}
                onClick={() => statusMutation.mutate({ id: statusStaff.staff.id, status: statusStaff.nextStatus })}
              >
                {statusStaff.nextStatus === "SUSPENDED" ? "Suspend Access" : "Reactivate Access"}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* --- REVOKE ACTIVE SESSIONS DIALOG --- */}
      {revokeStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setRevokeStaff(null)} />
          <Card className="relative z-10 w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400">
                <LogOut className="size-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Revoke Active Sessions</h3>
                <p className="text-xs text-muted">{revokeStaff.email}</p>
              </div>
            </div>

            <p className="text-xs text-foreground/80 leading-relaxed">
              This will immediately sign out all web and mobile devices associated with this account. The employee will have to sign in again.
            </p>

            <div className="pt-2 flex gap-2 justify-end">
              <Button type="button" variant="secondary" onClick={() => setRevokeStaff(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                loading={revokeSessionsMutation.isPending}
                onClick={() => revokeSessionsMutation.mutate(revokeStaff.id)}
              >
                Revoke All Devices
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* --- DELETE CONFIRMATION DIALOG --- */}
      {deleteStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setDeleteStaff(null)} />
          <Card className="relative z-10 w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-danger-soft text-danger">
                <Trash2 className="size-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Offboard Staff Member</h3>
                <p className="text-xs text-muted">{deleteStaff.email}</p>
              </div>
            </div>

            <p className="text-xs text-foreground/80 leading-relaxed">
              Are you sure you want to offboard <strong>{deleteStaff.name ?? deleteStaff.email}</strong>? This will soft-delete their account, immediately terminate all active sessions, and remove them from future task assignments.
            </p>

            <div className="pt-2 flex gap-2 justify-end">
              <Button type="button" variant="secondary" onClick={() => setDeleteStaff(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                loading={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleteStaff.id)}
              >
                Delete Account
              </Button>
            </div>
          </Card>
        </div>
      )}
      {/* --- ALL ACTIONS MODAL (OPENS CLEANLY ON 3-DOTS CLICK) --- */}
      {actionMenuStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setActionMenuStaff(null)} />
          <Card className="relative z-10 w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary font-bold text-sm uppercase">
                  {(actionMenuStaff.name ?? actionMenuStaff.email ?? "U").slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-foreground truncate">{actionMenuStaff.name || "Staff Member"}</h3>
                  <p className="text-xs text-muted truncate">{actionMenuStaff.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActionMenuStaff(null)}
                className="rounded-lg p-1 text-muted hover:bg-surface-2"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  const target = actionMenuStaff;
                  setActionMenuStaff(null);
                  openEditModal(target);
                }}
                className="flex w-full items-center gap-3 p-3 rounded-xl border border-border bg-surface hover:border-primary/40 hover:bg-primary-soft/50 transition text-left"
              >
                <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
                  <Edit3 className="size-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">Edit Profile & Roles</div>
                  <div className="text-[11px] text-muted">Update display name, contact phone, and assigned department roles.</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionMenuStaff;
                  setActionMenuStaff(null);
                  openResetModal(target);
                }}
                className="flex w-full items-center gap-3 p-3 rounded-xl border border-border bg-surface hover:border-amber-500/40 hover:bg-amber-50/50 dark:hover:bg-amber-950/20 transition text-left"
              >
                <div className="flex size-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 shrink-0">
                  <Key className="size-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">Reset Password & Unlock</div>
                  <div className="text-[11px] text-muted">Generate a new temporary password and clear rate-limit lockouts.</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionMenuStaff;
                  setActionMenuStaff(null);
                  setRevokeStaff(target);
                }}
                className="flex w-full items-center gap-3 p-3 rounded-xl border border-border bg-surface hover:border-blue-500/40 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 transition text-left"
              >
                <div className="flex size-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400 shrink-0">
                  <LogOut className="size-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">Revoke Active Sessions</div>
                  <div className="text-[11px] text-muted">Terminate all connected web and mobile login sessions immediately.</div>
                </div>
              </button>

              {actionMenuStaff.id !== currentUser?.id && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionMenuStaff;
                      setActionMenuStaff(null);
                      setStatusStaff({
                        staff: target,
                        nextStatus: target.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
                      });
                    }}
                    className="flex w-full items-center gap-3 p-3 rounded-xl border border-border bg-surface hover:bg-surface-2 transition text-left"
                  >
                    <div
                      className={cx(
                        "flex size-9 items-center justify-center rounded-lg shrink-0",
                        actionMenuStaff.status === "ACTIVE"
                          ? "bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400"
                          : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
                      )}
                    >
                      {actionMenuStaff.status === "ACTIVE" ? <Lock className="size-4" /> : <Unlock className="size-4" />}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-foreground">
                        {actionMenuStaff.status === "ACTIVE" ? "Suspend Account Access" : "Reactivate Account Access"}
                      </div>
                      <div className="text-[11px] text-muted">
                        {actionMenuStaff.status === "ACTIVE"
                          ? "Block login immediately and revoke active credentials."
                          : "Restore account access and allow standard sign-in."}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const target = actionMenuStaff;
                      setActionMenuStaff(null);
                      setDeleteStaff(target);
                    }}
                    className="flex w-full items-center gap-3 p-3 rounded-xl border border-danger/30 bg-danger-soft/30 hover:bg-danger-soft transition text-left"
                  >
                    <div className="flex size-9 items-center justify-center rounded-lg bg-danger-soft text-danger shrink-0">
                      <Trash2 className="size-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-danger">Offboard / Delete Account</div>
                      <div className="text-[11px] text-danger/80">Soft-delete employee and archive security records.</div>
                    </div>
                  </button>
                </>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <Button variant="secondary" onClick={() => setActionMenuStaff(null)}>
                Close
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
