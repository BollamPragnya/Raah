"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select, cx } from "@/components/ui/kit";
import {
  normaliseSearch,
  PRICING_PRODUCT_TYPES,
  type PricingErrors,
  type PricingForm,
  pricingFormErrors,
  pricingNameError,
  pricingValueError,
  readPricingName,
  readPricingValue,
} from "@/lib/admin-input-validation";
import { useRefusedEditCaret } from "@/hooks/use-validated-search";
import { api, errorText } from "@/lib/api";
import { date, rupees } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";
import {
  Calculator,
  CheckCircle2,
  Clock,
  History,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
} from "lucide-react";
import { VersionHistoryDrawer } from "@/components/pricing/version-history-drawer";
import { PricingSimulator } from "@/components/pricing/pricing-simulator";

interface Markup {
  id: string;
  name: string;
  scope: string;
  productType: string | null;
  kind: string;
  valueBps: number | null;
  flatPaise: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
}

interface Tax {
  id: string;
  code: string;
  name: string;
  productType: string | null;
  region: string;
  rateBps: number;
  effectiveFrom: string;
  effectiveTo: string | null;
}

const live = (r: { effectiveTo: string | null }) =>
  !r.effectiveTo || new Date(r.effectiveTo) > new Date();

const SERVICE_TABS = [
  { id: "ALL", label: "All Services" },
  { id: "PACKAGE", label: "Holidays" },
  { id: "CRUISE", label: "Cruises" },
  { id: "FLIGHT", label: "Flights" },
  { id: "HOTEL", label: "Hotels" },
  { id: "EXPERIENCE", label: "Experiences" },
  { id: "EVENT", label: "Events" },
  { id: "BUS", label: "Bus" },
  { id: "CAB", label: "Cabs" },
  { id: "SELF_DRIVE", label: "Self-drive" },
];

export default function PricingPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["pricing-rules"],
    queryFn: () => api<{ markup: Markup[]; tax: Tax[] }>("admin/pricing/rules"),
  });

  // Top Section Switcher: 'markup' | 'tax' | 'simulator'
  const [section, setSection] = useState<"markup" | "tax" | "simulator">("markup");

  // Status Filter: 'active' (default) | 'all' | 'replaced'
  const [statusFilter, setStatusFilter] = useState<"active" | "all" | "replaced">("active");

  // Service Filter: 'ALL' or specific product type
  const [serviceFilter, setServiceFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Drawer state for version timeline
  const [drawerData, setDrawerData] = useState<{
    open: boolean;
    type: "markup" | "tax";
    canonicalName: string;
    currentRule: any;
    allVersions: any[];
  } | null>(null);

  // New Markup form state
  const [f, setF] = useState({
    name: "",
    scope: "GLOBAL",
    productType: "",
    kind: "PERCENT",
    value: "",
  });
  const [errors, setErrors] = useState<PricingErrors>({});
  const refuseCaret = useRefusedEditCaret();

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setF((s) => ({ ...s, [k]: e.target.value }));
    setErrors((current) => ({
      ...current,
      [k]: undefined,
      ...(k === "kind" && f.value ? { value: pricingValueError(f.value, e.target.value) } : {}),
      ...(k === "scope" ? { productType: undefined } : {}),
    }));
  };

  const [editing, setEditing] = useState<Markup | null>(null);
  const [showTaxForm, setShowTaxForm] = useState(false);
  const [taxForm, setTaxForm] = useState({
    code: "GST",
    name: "",
    productType: "",
    region: "ALL",
    rate: "5",
  });

  const body = (rule: PricingForm) => ({
    name: rule.name,
    scope: rule.scope,
    productType: rule.productType || undefined,
    kind: rule.kind,
    ...(rule.kind === "PERCENT"
      ? { valueBps: Math.round(Number(rule.value) * 100) }
      : { flatPaise: Math.round(Number(rule.value) * 100) }),
  });

  const reset = () => {
    setF({ name: "", scope: "GLOBAL", productType: "", kind: "PERCENT", value: "" });
    setErrors({});
    setEditing(null);
    qc.invalidateQueries({ queryKey: ["pricing-rules"] });
  };

  const add = useMutation({
    mutationFn: (rule: PricingForm) =>
      editing
        ? api(`admin/pricing/markup-rules/${editing.id}`, { method: "PUT", body: body(rule) })
        : api("admin/pricing/markup-rules", { method: "POST", body: body(rule) }),
    onSuccess: reset,
  });

  const addTax = useMutation({
    mutationFn: (rule: { code: string; name: string; productType?: string; region: string; rateBps: number }) =>
      api("admin/pricing/tax-rules", { method: "POST", body: rule }),
    onSuccess: () => {
      setShowTaxForm(false);
      setTaxForm({ code: "GST", name: "", productType: "", region: "ALL", rate: "5" });
      qc.invalidateQueries({ queryKey: ["pricing-rules"] });
    },
  });

  const endRule = useMutation({
    mutationFn: ({ type, id }: { type: "markup" | "tax"; id: string }) =>
      api(`admin/pricing/${type}-rules/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["pricing-rules"] }),
  });

  const restore = useMutation({
    mutationFn: (id: string) =>
      api(`admin/pricing/markup-rules/${id}/restore`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["pricing-rules"] }),
  });

  const edit = (r: Markup) => {
    setEditing(r);
    setErrors({});
    setF({
      name: r.name,
      scope: r.scope,
      productType: r.productType ?? "",
      kind: r.kind,
      value: String(r.kind === "PERCENT" ? (r.valueBps ?? 0) / 100 : (r.flatPaise ?? 0) / 100),
    });
    setSection("markup");
    if (typeof document !== "undefined") {
      document.getElementById("create-record")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  // --------------------------------------------------------------------------
  // CANONICAL GROUPING OF MARKUP RULES (Eliminates flat duplicate rows!)
  // --------------------------------------------------------------------------
  const canonicalMarkups = useMemo(() => {
    const all = q.data?.markup ?? [];
    const groups = new Map<string, Markup[]>();

    for (const r of all) {
      const key = `${r.scope}::${r.productType ?? ""}::${r.name.trim().toLowerCase()}`;
      const list = groups.get(key) ?? [];
      list.push(r);
      groups.set(key, list);
    }

    const items: Array<{
      canonicalKey: string;
      current: Markup;
      allVersions: Markup[];
      versionCount: number;
      isLive: boolean;
    }> = [];

    for (const [key, versions] of groups.entries()) {
      versions.sort(
        (a, b) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime()
      );
      // Prefer currently active version, otherwise fallback to the most recent
      const current = versions.find(live) || versions[0];
      items.push({
        canonicalKey: key,
        current,
        allVersions: versions,
        versionCount: versions.length,
        isLive: live(current),
      });
    }

    return items;
  }, [q.data?.markup]);

  // Filtered Markups based on Status, Service Tab, and Search
  const filteredMarkups = useMemo(() => {
    let list = canonicalMarkups;

    // Filter by Service
    if (serviceFilter !== "ALL") {
      list = list.filter(
        (m) =>
          m.current.scope === "GLOBAL" ||
          m.current.productType?.toUpperCase() === serviceFilter.toUpperCase()
      );
    }

    // Filter by Search Query
    if (searchQuery.trim()) {
      const qLower = searchQuery.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.current.name.toLowerCase().includes(qLower) ||
          m.current.scope.toLowerCase().includes(qLower) ||
          (m.current.productType && m.current.productType.toLowerCase().includes(qLower))
      );
    }

    // Filter by Status: 'active' | 'all' | 'replaced'
    if (statusFilter === "active") {
      return list.filter((m) => m.isLive);
    }
    if (statusFilter === "replaced") {
      return list.filter((m) => !m.isLive);
    }

    return list;
  }, [canonicalMarkups, serviceFilter, searchQuery, statusFilter]);

  // --------------------------------------------------------------------------
  // CANONICAL GROUPING OF TAX RULES
  // --------------------------------------------------------------------------
  const canonicalTaxes = useMemo(() => {
    const all = q.data?.tax ?? [];
    const groups = new Map<string, Tax[]>();

    for (const r of all) {
      const key = `${r.code}::${r.productType ?? ""}::${r.region}::${r.name.trim().toLowerCase()}`;
      const list = groups.get(key) ?? [];
      list.push(r);
      groups.set(key, list);
    }

    const items: Array<{
      canonicalKey: string;
      current: Tax;
      allVersions: Tax[];
      versionCount: number;
      isLive: boolean;
    }> = [];

    for (const [key, versions] of groups.entries()) {
      versions.sort(
        (a, b) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime()
      );
      const current = versions.find(live) || versions[0];
      items.push({
        canonicalKey: key,
        current,
        allVersions: versions,
        versionCount: versions.length,
        isLive: live(current),
      });
    }

    return items;
  }, [q.data?.tax]);

  const filteredTaxes = useMemo(() => {
    let list = canonicalTaxes;

    if (serviceFilter !== "ALL") {
      list = list.filter(
        (t) =>
          !t.current.productType ||
          t.current.productType === "All" ||
          t.current.productType.toUpperCase() === serviceFilter.toUpperCase()
      );
    }

    if (searchQuery.trim()) {
      const qLower = searchQuery.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.current.name.toLowerCase().includes(qLower) ||
          t.current.code.toLowerCase().includes(qLower) ||
          (t.current.productType && t.current.productType.toLowerCase().includes(qLower))
      );
    }

    if (statusFilter === "active") {
      return list.filter((t) => t.isLive);
    }
    if (statusFilter === "replaced") {
      return list.filter((t) => !t.isLive);
    }

    return list;
  }, [canonicalTaxes, serviceFilter, searchQuery, statusFilter]);

  // Metrics calculation
  const totalActiveMarkups = canonicalMarkups.filter((m) => m.isLive).length;
  const totalHistoricalRevisions = (q.data?.markup?.length ?? 0) - totalActiveMarkups;
  const totalActiveTaxes = canonicalTaxes.filter((t) => t.isLive).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pricing & Margin Governance"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant={section === "simulator" ? "primary" : "secondary"}
              onClick={() => setSection(section === "simulator" ? "markup" : "simulator")}
              className="gap-1.5"
            >
              <Calculator size={15} />
              {section === "simulator" ? "Close Simulator" : "Pricing Simulator"}
            </Button>
            <a className="admin-create-action" href="#create-record">
              New Rule
            </a>
          </div>
        }
      />

      {/* KPI Overview Cards */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-border bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Active Markup Rules
            </span>
            <CheckCircle2 size={16} className="text-primary" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">
              {totalActiveMarkups}
            </span>
            <span className="text-xs text-muted">in force right now</span>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Archived Revisions
            </span>
            <Clock size={16} className="text-muted" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">
              {Math.max(0, totalHistoricalRevisions)}
            </span>
            <span className="text-xs text-muted">past versions kept</span>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Statutory Tax Rules
            </span>
            <ShieldCheck size={16} className="text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">
              {totalActiveTaxes}
            </span>
            <span className="text-xs text-muted">GST &amp; TCS slabs</span>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Services Covered
            </span>
            <Layers size={16} className="text-purple-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-foreground">9 of 9</span>
            <span className="text-xs text-muted">travel categories</span>
          </div>
        </div>
      </div>

      {/* Simulator Card (if open) */}
      {section === "simulator" && (
        <PricingSimulator
          markups={q.data?.markup ?? []}
          taxes={q.data?.tax ?? []}
        />
      )}

      {/* Section Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
        <div className="flex items-center gap-1.5 p-1 bg-surface-2 rounded-xl border border-border">
          <button
            type="button"
            onClick={() => setSection("markup")}
            className={cx(
              "px-4 py-2 text-xs font-bold rounded-lg transition cursor-pointer",
              section === "markup"
                ? "bg-primary text-white shadow-xs"
                : "text-muted hover:text-foreground"
            )}
          >
            Service Markup Rules ({totalActiveMarkups})
          </button>
          <button
            type="button"
            onClick={() => setSection("tax")}
            className={cx(
              "px-4 py-2 text-xs font-bold rounded-lg transition cursor-pointer",
              section === "tax"
                ? "bg-primary text-white shadow-xs"
                : "text-muted hover:text-foreground"
            )}
          >
            Statutory Tax &amp; TCS Rules ({totalActiveTaxes})
          </button>
        </div>

        {/* Status Filter: Active vs Replaced */}
        <div className="flex items-center gap-1 text-xs">
          <span className="text-muted mr-1">Display:</span>
          <button
            type="button"
            onClick={() => setStatusFilter("active")}
            className={cx(
              "px-3 py-1.5 rounded-lg font-semibold transition border cursor-pointer",
              statusFilter === "active"
                ? "bg-white border-primary text-primary shadow-2xs"
                : "border-transparent text-muted hover:text-foreground"
            )}
          >
            Active in force ({section === "markup" ? totalActiveMarkups : totalActiveTaxes})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            className={cx(
              "px-3 py-1.5 rounded-lg font-semibold transition border cursor-pointer",
              statusFilter === "all"
                ? "bg-white border-primary text-primary shadow-2xs"
                : "border-transparent text-muted hover:text-foreground"
            )}
          >
            All Revisions ({section === "markup" ? canonicalMarkups.length : canonicalTaxes.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("replaced")}
            className={cx(
              "px-3 py-1.5 rounded-lg font-semibold transition border cursor-pointer",
              statusFilter === "replaced"
                ? "bg-white border-primary text-primary shadow-2xs"
                : "border-transparent text-muted hover:text-foreground"
            )}
          >
            Replaced Only
          </button>
        </div>
      </div>

      {/* Service Filter Row */}
      <div className="space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {SERVICE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setServiceFilter(tab.id)}
              className={cx(
                "shrink-0 px-3 py-1.5 text-xs font-semibold rounded-lg transition border cursor-pointer",
                serviceFilter === tab.id
                  ? "bg-foreground text-white border-foreground"
                  : "bg-white text-muted border-border hover:border-foreground/30 hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search Bar */}
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter pricing rules by name, scope, or product..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-border rounded-xl outline-none focus:border-primary transition"
          />
        </div>
      </div>

      {/* Markup Rules View */}
      {section === "markup" && (
        <>
          {/* New / Edit Markup Form */}
          <Card className="p-5 border-border shadow-card">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="create-record" className="font-bold text-sm text-foreground">
                  {editing ? `Update rule: "${editing.name}"` : "Configure service-charge (markup) rule"}
                </h2>
                <p className="text-xs text-muted">
                  Rules take effect immediately and create a new version without disrupting historical quotes.
                </p>
              </div>
              {editing && (
                <Button variant="secondary" onClick={() => reset()}>
                  Cancel Edit
                </Button>
              )}
            </div>

            {editing && (
              <div className="mb-4">
                <Alert tone="info">
                  Saving will close the previous version and open a new version starting now. All prior customer quotes stay locked at the previous rate.
                </Alert>
              </div>
            )}

            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
              noValidate
              onSubmit={async (e) => {
                e.preventDefault();
                if (add.isPending) return;
                const rule = { ...f, name: normaliseSearch(f.name), value: f.value.trim() };
                const found = pricingFormErrors(rule);
                setF(rule);
                setErrors(found);
                if (Object.values(found).some(Boolean)) return;
                if (
                  await confirmDialog(
                    editing
                      ? "Replace this rule? The new price applies to all new quotes immediately."
                      : "Save this rule? It applies to all new quotes immediately."
                  )
                ) {
                  add.mutate(rule);
                }
              }}
            >
              <Field label="Rule Name" error={errors.name}>
                <Input
                  required
                  value={f.name}
                  onChange={(e) => {
                    const inputType = (e.nativeEvent as InputEvent).inputType ?? "";
                    const typed = inputType === "insertFromPaste" ? e.target.value.trim() : e.target.value;
                    const next = readPricingName(typed, f.name, inputType.startsWith("delete"));
                    if (next.error) refuseCaret(e.target, f.name.length);
                    setF((s) => ({ ...s, name: next.value }));
                    setErrors((current) => ({ ...current, name: next.error }));
                  }}
                  onBlur={() => {
                    const name = normaliseSearch(f.name);
                    setF((s) => ({ ...s, name }));
                    setErrors((current) => ({ ...current, name: pricingNameError(name) }));
                  }}
                  maxLength={120}
                  aria-invalid={!!errors.name}
                />
              </Field>

              <Field label="Scope" error={errors.scope}>
                <Select value={f.scope} onChange={set("scope")}>
                  <option value="GLOBAL">Global Default (All Services)</option>
                  <option value="PRODUCT_TYPE">Target Specific Service</option>
                </Select>
              </Field>

              <Field label="Service / Product Type" error={errors.productType}>
                <Select
                  value={f.productType}
                  onChange={set("productType")}
                  disabled={f.scope !== "PRODUCT_TYPE"}
                  required={f.scope === "PRODUCT_TYPE"}
                  aria-invalid={!!errors.productType}
                >
                  <option value="">Choose service...</option>
                  {PRICING_PRODUCT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Margin Type" error={errors.kind}>
                <Select value={f.kind} onChange={set("kind")}>
                  <option value="PERCENT">Percentage (%)</option>
                  <option value="FLAT">Flat Fee (₹ INR)</option>
                </Select>
              </Field>

              <Field label={f.kind === "PERCENT" ? "Markup Rate (%)" : "Flat Amount (₹)"} error={errors.value}>
                <Input
                  required
                  type="text"
                  inputMode="decimal"
                  value={f.value}
                  onChange={(e) => {
                    const typed = (e.nativeEvent as InputEvent).inputType === "insertFromPaste" ? e.target.value.trim() : e.target.value;
                    const next = readPricingValue(typed, f.value);
                    if (next.error) refuseCaret(e.target, f.value.length);
                    setF((s) => ({ ...s, value: next.value }));
                    setErrors((current) => ({ ...current, value: next.error }));
                  }}
                  onBlur={() =>
                    setErrors((current) => ({
                      ...current,
                      value: f.value ? pricingValueError(f.value, f.kind) : current.value,
                    }))
                  }
                  aria-invalid={!!errors.value}
                />
              </Field>

              <div className="sm:col-span-2 lg:col-span-5 flex items-center justify-between pt-2 border-t border-border/60">
                <span className="text-xs text-muted">
                  Quotes already issued keep their locked price.
                </span>
                <Button type="submit" loading={add.isPending}>
                  {editing ? "Save New Version" : "Publish Markup Rule"}
                </Button>
              </div>
            </form>
            {add.error && <div className="mt-3"><Alert>{errorText(add.error)}</Alert></div>}
          </Card>

          {/* Clean Deduplicated Table */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-foreground">
                Configured Markup Rules ({filteredMarkups.length})
              </h3>
              <span className="text-xs text-muted">
                Showing {statusFilter === "active" ? "canonical active rules" : "all versions"}
              </span>
            </div>

            <DataTable
              rows={filteredMarkups}
              loading={q.isLoading}
              error={q.error}
              rowKey={(r) => r.current.id}
              columns={[
                {
                  header: "Rule Name",
                  cell: (r) => (
                    <div className="space-y-0.5">
                      <div className="font-semibold text-foreground flex items-center gap-2">
                        <span>{r.current.name}</span>
                        {r.versionCount > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDrawerData({
                                open: true,
                                type: "markup",
                                canonicalName: r.current.name,
                                currentRule: r.current,
                                allVersions: r.allVersions,
                              })
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-primary-soft text-primary hover:bg-primary/20 transition cursor-pointer"
                            title="Click to view full revision history"
                          >
                            <History size={11} />
                            v{r.versionCount} ({r.versionCount - 1} edits)
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-muted">
                        Scope: {r.current.productType ? `${r.current.scope} · ${r.current.productType}` : r.current.scope}
                      </div>
                    </div>
                  ),
                },
                {
                  header: "Scope & Target",
                  cell: (r) => (
                    <span className="text-xs font-medium px-2 py-1 rounded bg-surface-2 border border-border">
                      {r.current.productType || "GLOBAL (All Services)"}
                    </span>
                  ),
                },
                {
                  header: "Rate / Value",
                  cell: (r) => (
                    <span className="font-extrabold text-sm text-foreground">
                      {r.current.kind === "PERCENT"
                        ? `${(r.current.valueBps ?? 0) / 100}%`
                        : rupees(r.current.flatPaise ?? 0)}
                    </span>
                  ),
                },
                {
                  header: "Effective Since",
                  cell: (r) => (
                    <span className="text-xs text-muted">{date(r.current.effectiveFrom)}</span>
                  ),
                },
                {
                  header: "Status",
                  cell: (r) => (
                    <Badge tone={r.isLive ? "success" : "neutral"}>
                      {r.isLive ? "In force" : "Replaced"}
                    </Badge>
                  ),
                },
                {
                  header: "Actions",
                  cell: (r) => (
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setDrawerData({
                            open: true,
                            type: "markup",
                            canonicalName: r.current.name,
                            currentRule: r.current,
                            allVersions: r.allVersions,
                          })
                        }
                        aria-label={`View history of ${r.current.name}`}
                        className="p-1.5 h-8"
                        title="View Version Timeline & Audit"
                      >
                        <History size={15} />
                      </Button>

                      {r.isLive ? (
                        <>
                          <Button
                            variant="secondary"
                            onClick={() => edit(r.current)}
                            aria-label={`Edit ${r.current.name}`}
                            className="p-1.5 h-8"
                            title="Edit / Update Rule"
                          >
                            <Pencil size={15} />
                          </Button>
                          <Button
                            variant="danger"
                            aria-label={`Stop ${r.current.name}`}
                            className="p-1.5 h-8"
                            title="Deactivate / Stop Rule"
                            onClick={async () => {
                              if (
                                await confirmDialog(
                                  `Stop "${r.current.name}"? It will stop applying to new quotes immediately.`
                                )
                              ) {
                                endRule.mutate({ type: "markup", id: r.current.id });
                              }
                            }}
                          >
                            <Trash2 size={15} />
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="secondary"
                          onClick={() => restore.mutate(r.current.id)}
                          aria-label={`Put ${r.current.name} back`}
                          className="text-xs h-8 px-2"
                        >
                          <RotateCcw size={13} className="mr-1" /> Put back
                        </Button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </section>
        </>
      )}

      {/* Tax Rules View */}
      {section === "tax" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-foreground">
                Statutory GST &amp; TCS Slabs ({filteredTaxes.length})
              </h3>
              <p className="text-xs text-muted">
                Tax rates applied to booking lines based on travel service and jurisdiction (Domestic / International).
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => setShowTaxForm(!showTaxForm)}
              className="gap-1 text-xs"
            >
              <Plus size={14} />
              {showTaxForm ? "Cancel" : "Add Tax Slab"}
            </Button>
          </div>

          {/* Add Tax Rule Form */}
          {showTaxForm && (
            <Card className="p-4 border-border shadow-card bg-surface-2/40">
              <h4 className="font-bold text-xs uppercase tracking-wider text-muted mb-3">
                Create Statutory Tax Rule
              </h4>
              <form
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!taxForm.name.trim()) return;
                  addTax.mutate({
                    code: taxForm.code,
                    name: taxForm.name.trim(),
                    productType: taxForm.productType || undefined,
                    region: taxForm.region,
                    rateBps: Math.round(Number(taxForm.rate) * 100),
                  });
                }}
              >
                <Field label="Tax Code">
                  <Select
                    value={taxForm.code}
                    onChange={(e) => setTaxForm({ ...taxForm, code: e.target.value })}
                  >
                    <option value="GST">GST (Goods &amp; Services Tax)</option>
                    <option value="TCS">TCS (Tax Collected at Source)</option>
                  </Select>
                </Field>

                <Field label="Slab Name &amp; SAC Code">
                  <Input
                    required
                    value={taxForm.name}
                    onChange={(e) => setTaxForm({ ...taxForm, name: e.target.value })}
                    placeholder="e.g. GST - FLIGHT (SAC 996411)"
                  />
                </Field>

                <Field label="Service Product">
                  <Select
                    value={taxForm.productType}
                    onChange={(e) => setTaxForm({ ...taxForm, productType: e.target.value })}
                  >
                    <option value="">All Products</option>
                    {PRICING_PRODUCT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Region">
                  <Select
                    value={taxForm.region}
                    onChange={(e) => setTaxForm({ ...taxForm, region: e.target.value })}
                  >
                    <option value="ALL">All Regions</option>
                    <option value="DOMESTIC">Domestic India Only</option>
                    <option value="INTERNATIONAL">International Travel Only</option>
                  </Select>
                </Field>

                <Field label="Rate (%)">
                  <Input
                    required
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={taxForm.rate}
                    onChange={(e) => setTaxForm({ ...taxForm, rate: e.target.value })}
                  />
                </Field>

                <div className="sm:col-span-2 lg:col-span-5 flex justify-end gap-2 pt-2 border-t border-border">
                  <Button variant="secondary" onClick={() => setShowTaxForm(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" loading={addTax.isPending}>
                    Save Tax Slab
                  </Button>
                </div>
              </form>
              {addTax.error && <div className="mt-3"><Alert>{errorText(addTax.error)}</Alert></div>}
            </Card>
          )}

          {/* Clean Deduplicated Tax Table */}
          <DataTable
            rows={filteredTaxes}
            loading={q.isLoading}
            error={q.error}
            rowKey={(r) => r.current.id}
            columns={[
              {
                header: "Tax Code",
                cell: (r) => (
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-surface-2 border border-border">
                    {r.current.code}
                  </span>
                ),
              },
              {
                header: "Slab Name",
                cell: (r) => (
                  <div className="space-y-0.5">
                    <div className="font-semibold text-foreground flex items-center gap-2">
                      <span>{r.current.name}</span>
                      {r.versionCount > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDrawerData({
                              open: true,
                              type: "tax",
                              canonicalName: r.current.name,
                              currentRule: r.current,
                              allVersions: r.allVersions,
                            })
                          }
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-primary-soft text-primary hover:bg-primary/20 transition cursor-pointer"
                        >
                          <History size={11} />
                          v{r.versionCount} ({r.versionCount - 1} edits)
                        </button>
                      )}
                    </div>
                  </div>
                ),
              },
              {
                header: "Applicable Service",
                cell: (r) => r.current.productType ?? "All Products",
              },
              {
                header: "Jurisdiction / Region",
                cell: (r) => (
                  <span className="text-xs text-muted font-medium">{r.current.region}</span>
                ),
              },
              {
                header: "Statutory Rate",
                cell: (r) => (
                  <span className="font-extrabold text-sm text-foreground">
                    {r.current.rateBps / 100}%
                  </span>
                ),
              },
              {
                header: "Status",
                cell: (r) => (
                  <Badge tone={r.isLive ? "success" : "neutral"}>
                    {r.isLive ? "In force" : "Replaced"}
                  </Badge>
                ),
              },
              {
                header: "",
                cell: (r) => (
                  <div className="flex justify-end">
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setDrawerData({
                          open: true,
                          type: "tax",
                          canonicalName: r.current.name,
                          currentRule: r.current,
                          allVersions: r.allVersions,
                        })
                      }
                      aria-label={`View history of ${r.current.name}`}
                      className="p-1.5 h-8"
                      title="View Version Timeline & Audit"
                    >
                      <History size={15} />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </section>
      )}

      {/* Version History Drawer (Slide-Over) */}
      {drawerData && (
        <VersionHistoryDrawer
          open={drawerData.open}
          onClose={() => setDrawerData(null)}
          type={drawerData.type}
          canonicalName={drawerData.canonicalName}
          currentRule={drawerData.currentRule}
          allVersions={drawerData.allVersions}
        />
      )}
    </div>
  );
}
