"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { ImageField } from "@/components/catalogue/media-fields";
import { DataTable } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select, Textarea } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime } from "@/lib/format";

/** Matches OFFER_SERVICES on the API. */
const SERVICES = [
  { id: "flights", label: "Flights" },
  { id: "hotels", label: "Hotels" },
  { id: "holidays", label: "Holidays" },
  { id: "cruises", label: "Cruises" },
  { id: "bus", label: "Bus" },
  { id: "cabs", label: "Cabs" },
  { id: "self_drive", label: "Self-drive" },
  { id: "experiences", label: "Experiences" },
  { id: "events", label: "Events" },
] as const;

const SERVICE_LABEL = Object.fromEntries(SERVICES.map((s) => [s.id, s.label]));

const AIRLINE_OPTIONS = [
  { code: "6E", name: "IndiGo" },
  { code: "AI", name: "Air India" },
  { code: "UK", name: "Vistara" },
  { code: "SG", name: "SpiceJet" },
  { code: "QP", name: "Akasa Air" },
  { code: "EK", name: "Emirates" },
  { code: "QR", name: "Qatar Airways" },
  { code: "SQ", name: "Singapore Airlines" },
] as const;

const POPULAR_BUS_OPERATORS = [
  "Zingbus",
  "IntrCity SmartBus",
  "NueGo Electric",
  "KSRTC",
  "VRL Travels",
  "SRS Travels",
  "Orange Travels",
  "Greenline",
] as const;

const CABIN_OPTIONS = [
  { id: "ECONOMY", label: "Economy" },
  { id: "PREMIUM_ECONOMY", label: "Premium Economy" },
  { id: "BUSINESS", label: "Business" },
  { id: "FIRST", label: "First" },
] as const;

const CAB_TRIP_OPTIONS = [
  { id: "OUTSTATION", label: "Outstation" },
  { id: "AIRPORT", label: "Airport Transfer" },
  { id: "LOCAL_RENTAL", label: "Hourly Rental" },
  { id: "ONE_WAY", label: "One-Way Drop" },
] as const;

const VEHICLE_CLASS_OPTIONS = [
  { id: "SEDAN", label: "Sedan" },
  { id: "SUV", label: "SUV" },
  { id: "HATCHBACK", label: "Hatchback" },
  { id: "LUXURY", label: "Luxury" },
] as const;

const BUS_TYPE_OPTIONS = [
  { id: "SLEEPER", label: "Sleeper" },
  { id: "SEMI_SLEEPER", label: "Semi-Sleeper" },
  { id: "AC", label: "AC" },
  { id: "NON_AC", label: "Non-AC" },
] as const;

export interface OfferCard {
  id: string;
  service: string;
  title: string;
  subtitle: string | null;
  highlight: string | null;
  couponCode: string | null;
  discountKind?: "PERCENT" | "FLAT";
  discountValue?: number;
  maxDiscountPaise?: number;
  minOrderPaise?: number;
  description: string | null;
  terms: string[];
  ctaLabel: string | null;
  ctaUrl: string | null;
  imageMediaId: string | null;
  stackable?: boolean;
  targetingRules?: Record<string, any> | null;
  startsAt: string;
  endsAt: string | null;
  status: string;
  state: "Draft" | "Scheduled" | "Live" | "Ended" | "Deleted";
  sortOrder: number;
  views: number;
  clicks: number;
  updatedAt: string;
}

interface Revision {
  id: string;
  action: string;
  actorName: string | null;
  changed: Record<string, { from: unknown; to: unknown }> | null;
  createdAt: string;
}

const TONE: Record<OfferCard["state"], "success" | "info" | "warning" | "neutral"> = {
  Live: "success",
  Scheduled: "info",
  Draft: "warning",
  Ended: "neutral",
  Deleted: "neutral",
};

const toLocal = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const blank = {
  service: "flights",
  title: "",
  subtitle: "",
  highlight: "",
  couponCode: "",
  discountKind: "PERCENT" as "PERCENT" | "FLAT",
  discountValue: "",
  minOrder: "",
  maxDiscount: "",
  description: "",
  terms: "",
  ctaLabel: "",
  ctaUrl: "",
  imageMediaId: "",
  startsAt: "",
  endsAt: "",
  sortOrder: "0",
  stackable: false,
  // 9-Service Precision Targeting fields
  eligibleCarriers: [] as string[],
  eligibleSectors: "",
  flightScope: "ALL" as "ALL" | "DOMESTIC_ONLY" | "INTL_ONLY",
  eligibleCabins: [] as string[],
  minStarRating: "0",
  minNights: "0",
  eligibleCities: "",
  cabTripTypes: [] as string[],
  vehicleClasses: [] as string[],
  busOperators: [] as string[],
  busTypes: [] as string[],
  minPax: "0",
  destinations: "",
  packages: "",
  minRentalHours: "0",
};
type Form = typeof blank;

const toForm = (o: OfferCard): Form => {
  const tr = (o.targetingRules ?? {}) as Record<string, any>;
  return {
    service: o.service,
    title: o.title,
    subtitle: o.subtitle ?? "",
    highlight: o.highlight ?? "",
    couponCode: o.couponCode ?? "",
    discountKind: o.discountKind ?? "PERCENT",
    discountValue: o.discountValue ? String(o.discountValue) : "",
    minOrder: o.minOrderPaise ? String(o.minOrderPaise / 100) : "",
    maxDiscount: o.maxDiscountPaise ? String(o.maxDiscountPaise / 100) : "",
    description: o.description ?? "",
    terms: (o.terms ?? []).join("\n"),
    ctaLabel: o.ctaLabel ?? "",
    ctaUrl: o.ctaUrl ?? "",
    imageMediaId: o.imageMediaId ?? "",
    startsAt: toLocal(o.startsAt),
    endsAt: toLocal(o.endsAt),
    sortOrder: String(o.sortOrder ?? 0),
    stackable: Boolean(o.stackable),
    eligibleCarriers: Array.isArray(tr.eligibleCarriers) ? tr.eligibleCarriers : [],
    eligibleSectors: Array.isArray(tr.eligibleSectors) ? tr.eligibleSectors.join(", ") : (tr.eligibleSectors ?? ""),
    flightScope: tr.flightScope ?? "ALL",
    eligibleCabins: Array.isArray(tr.eligibleCabins) ? tr.eligibleCabins : [],
    minStarRating: tr.minStarRating ? String(tr.minStarRating) : "0",
    minNights: tr.minNights ? String(tr.minNights) : "0",
    eligibleCities: Array.isArray(tr.eligibleCities) ? tr.eligibleCities.join(", ") : (tr.eligibleCities ?? ""),
    cabTripTypes: Array.isArray(tr.cabTripTypes) ? tr.cabTripTypes : [],
    vehicleClasses: Array.isArray(tr.vehicleClasses) ? tr.vehicleClasses : [],
    busOperators: Array.isArray(tr.busOperators) ? tr.busOperators : (tr.busOperators ? [tr.busOperators] : []),
    busTypes: Array.isArray(tr.busTypes) ? tr.busTypes : [],
    minPax: tr.minPax ? String(tr.minPax) : "0",
    destinations: Array.isArray(tr.destinations) ? tr.destinations.join(", ") : (tr.destinations ?? ""),
    packages: Array.isArray(tr.packages) ? tr.packages.join(", ") : (tr.packages ?? ""),
    minRentalHours: tr.minRentalHours ? String(tr.minRentalHours) : "0",
  };
};

const toBody = (f: Form) => {
  const targetingRules: Record<string, any> = {};

  if (f.service === "flights") {
    if (f.eligibleCarriers.length > 0) targetingRules.eligibleCarriers = f.eligibleCarriers;
    if (f.flightScope !== "ALL") targetingRules.flightScope = f.flightScope;
    if (f.eligibleCabins.length > 0) targetingRules.eligibleCabins = f.eligibleCabins;
    if (f.eligibleSectors.trim()) {
      targetingRules.eligibleSectors = f.eligibleSectors
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
    }
  } else if (f.service === "hotels") {
    if (Number(f.minStarRating) > 0) targetingRules.minStarRating = Number(f.minStarRating);
    if (Number(f.minNights) > 0) targetingRules.minNights = Number(f.minNights);
    if (f.eligibleCities.trim()) {
      targetingRules.eligibleCities = f.eligibleCities
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
    }
  } else if (f.service === "cabs") {
    if (f.cabTripTypes.length > 0) targetingRules.cabTripTypes = f.cabTripTypes;
    if (f.vehicleClasses.length > 0) targetingRules.vehicleClasses = f.vehicleClasses;
  } else if (f.service === "bus") {
    if (f.busOperators.length > 0) targetingRules.busOperators = f.busOperators;
    if (f.busTypes.length > 0) targetingRules.busTypes = f.busTypes;
    if (f.eligibleSectors.trim()) {
      targetingRules.eligibleSectors = f.eligibleSectors
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
    }
  } else if (f.service === "holidays") {
    if (Number(f.minPax) > 0) targetingRules.minPax = Number(f.minPax);
    if (f.destinations.trim()) {
      targetingRules.destinations = f.destinations
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);
    }
    if (f.packages.trim()) {
      targetingRules.packages = f.packages
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
    }
  } else if (f.service === "self_drive") {
    if (Number(f.minRentalHours) > 0) targetingRules.minRentalHours = Number(f.minRentalHours);
  }

  return {
    service: f.service,
    title: f.title.trim(),
    subtitle: f.subtitle.trim() || undefined,
    highlight:
      f.highlight.trim() ||
      (f.discountValue
        ? f.discountKind === "PERCENT"
          ? `${f.discountValue}% off`
          : `Flat ₹${f.discountValue} off`
        : undefined),
    couponCode: f.couponCode.trim().toUpperCase() || undefined,
    discountKind: f.discountKind,
    discountValue: f.discountValue ? Number(f.discountValue) : undefined,
    maxDiscountPaise: f.maxDiscount ? Math.round(Number(f.maxDiscount) * 100) : undefined,
    minOrderPaise: f.minOrder ? Math.round(Number(f.minOrder) * 100) : undefined,
    description: f.description.trim() || undefined,
    terms: f.terms
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean),
    ctaLabel: f.ctaLabel.trim() || undefined,
    ctaUrl: f.ctaUrl.trim() || undefined,
    imageMediaId: f.imageMediaId || undefined,
    stackable: f.stackable,
    targetingRules: Object.keys(targetingRules).length > 0 ? targetingRules : undefined,
    startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : undefined,
    endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : undefined,
    sortOrder: Number(f.sortOrder) || 0,
  };
};

function renderTargetingSummary(o: OfferCard) {
  const tr = (o.targetingRules ?? {}) as Record<string, any>;
  const parts: string[] = [];

  if (o.service === "flights") {
    if (tr.eligibleCarriers?.length) {
      parts.push(`Airlines: ${tr.eligibleCarriers.join(", ")}`);
    } else {
      parts.push("All Airlines");
    }
    if (tr.flightScope === "DOMESTIC_ONLY") parts.push("Domestic");
    else if (tr.flightScope === "INTL_ONLY") parts.push("International");
    if (tr.eligibleCabins?.length) parts.push(tr.eligibleCabins.join("/"));
    if (tr.eligibleSectors?.length) parts.push(`Routes: ${tr.eligibleSectors.slice(0, 2).join(", ")}`);
  } else if (o.service === "hotels") {
    if (tr.minStarRating) parts.push(`${tr.minStarRating}★+`);
    if (tr.minNights) parts.push(`Min ${tr.minNights}N`);
    if (tr.eligibleCities?.length) parts.push(tr.eligibleCities.slice(0, 2).join(", "));
  } else if (o.service === "cabs") {
    if (tr.cabTripTypes?.length) parts.push(tr.cabTripTypes.join(", "));
    if (tr.vehicleClasses?.length) parts.push(tr.vehicleClasses.join("/"));
  } else if (o.service === "bus") {
    if (tr.busOperators?.length) parts.push(tr.busOperators.slice(0, 2).join(", "));
    if (tr.busTypes?.length) parts.push(tr.busTypes.join("/"));
    if (tr.eligibleSectors?.length) parts.push(`Routes: ${tr.eligibleSectors.slice(0, 2).join(", ")}`);
  } else if (o.service === "holidays") {
    if (tr.minPax) parts.push(`Min ${tr.minPax} Pax`);
    if (tr.destinations?.length) parts.push(tr.destinations.slice(0, 2).join(", "));
  } else if (o.service === "self_drive") {
    if (tr.minRentalHours) parts.push(`Min ${tr.minRentalHours}h`);
  }

  if (parts.length === 0) {
    return <span className="text-xs text-muted">All bookings eligible</span>;
  }

  return (
    <div className="flex flex-wrap gap-1">
      {parts.map((p, i) => (
        <span
          key={i}
          className="inline-flex items-center rounded-md bg-primary-soft/60 px-1.5 py-0.5 text-[11px] font-medium text-primary"
        >
          {p}
        </span>
      ))}
      {o.stackable && (
        <span className="inline-flex items-center rounded-md bg-success-soft px-1.5 py-0.5 text-[10px] font-bold text-success">
          Stackable
        </span>
      )}
    </div>
  );
}

function HistoryPanel({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["offer-card-history", id],
    queryFn: () => api<Revision[]>(`admin/offers/cards/${id}/history`),
  });
  if (q.isLoading) return <p className="text-sm text-muted">Loading history…</p>;
  const rows = q.data ?? [];
  if (!rows.length) return <p className="text-sm text-muted">No history yet.</p>;
  return (
    <ol className="space-y-2.5">
      {rows.map((r) => {
        const fields = Object.keys(r.changed ?? {});
        return (
          <li key={r.id} className="rounded-xl border border-border bg-surface-2/50 px-3 py-2 text-sm">
            <p>
              <strong className="capitalize">{r.action}</strong> by {r.actorName ?? "Someone"} ·{" "}
              <span className="text-muted">{dateTime(r.createdAt)}</span>
            </p>
            {fields.length > 0 && (
              <p className="mt-1 text-xs text-muted">Changed: {fields.join(", ")}</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function OfferCards({
  initialService = "",
  lockService = false,
  hideTitle = false,
}: {
  initialService?: string;
  lockService?: boolean;
  hideTitle?: boolean;
} = {}) {
  const qc = useQueryClient();
  const [service, setService] = useState(initialService);
  const [showDeleted, setShowDeleted] = useState(false);
  const [editing, setEditing] = useState<OfferCard | null>(null);
  const [creating, setCreating] = useState(false);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [f, setF] = useState<Form>(blank);
  const [targetingOpen, setTargetingOpen] = useState(true);

  // Dynamic custom airline & bus operator inputs
  const [customCarrierInput, setCustomCarrierInput] = useState("");
  const [customBusInput, setCustomBusInput] = useState("");

  const set = (k: keyof Form) => (e: { target: { value: string } }) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  useEffect(() => {
    setService(initialService);
  }, [initialService]);

  const key = ["offer-cards", service, showDeleted] as const;
  const q = useQuery({
    queryKey: key,
    queryFn: () =>
      api<OfferCard[]>(
        `admin/offers/cards?${new URLSearchParams({
          ...(service ? { service } : {}),
          ...(showDeleted ? { includeDeleted: "true" } : {}),
        })}`,
      ),
  });

  const done = () => {
    setEditing(null);
    setCreating(false);
    setF(blank);
    setCustomCarrierInput("");
    setCustomBusInput("");
    void qc.invalidateQueries({ queryKey: ["offer-cards"] });
  };

  const save = useMutation({
    mutationFn: () =>
      editing
        ? api(`admin/offers/cards/${editing.id}`, { method: "PUT", body: toBody(f) })
        : api("admin/offers/cards", { method: "POST", body: toBody(f) }),
    onSuccess: done,
  });

  const act = useMutation({
    mutationFn: ({ id, what }: { id: string; what: "publish" | "unpublish" | "restore" }) =>
      api(`admin/offers/cards/${id}/${what}`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["offer-cards"] }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`admin/offers/cards/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["offer-cards"] }),
  });

  const open = (o: OfferCard | null) => {
    setEditing(o);
    setCreating(!o);
    setF(o ? toForm(o) : { ...blank, service: service || initialService || "flights" });
    setCustomCarrierInput("");
    setCustomBusInput("");
    setTargetingOpen(true);
    if (typeof document !== "undefined") {
      document.getElementById("offer-card-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const toggleArrayItem = (key: "eligibleCarriers" | "eligibleCabins" | "cabTripTypes" | "vehicleClasses" | "busTypes", val: string) => {
    setF((s) => {
      const cur = s[key] as string[];
      return {
        ...s,
        [key]: cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val],
      };
    });
  };

  const addCustomAirline = () => {
    const code = customCarrierInput.trim().toUpperCase();
    if (code && !f.eligibleCarriers.includes(code)) {
      setF((s) => ({ ...s, eligibleCarriers: [...s.eligibleCarriers, code] }));
    }
    setCustomCarrierInput("");
  };

  const removeAirline = (code: string) => {
    setF((s) => ({ ...s, eligibleCarriers: s.eligibleCarriers.filter((c) => c !== code) }));
  };

  const toggleBusOperator = (op: string) => {
    setF((s) => {
      const exists = s.busOperators.includes(op);
      return {
        ...s,
        busOperators: exists ? s.busOperators.filter((b) => b !== op) : [...s.busOperators, op],
      };
    });
  };

  const addCustomBus = () => {
    const op = customBusInput.trim();
    if (op && !f.busOperators.includes(op)) {
      setF((s) => ({ ...s, busOperators: [...s.busOperators, op] }));
    }
    setCustomBusInput("");
  };

  const removeBusOperator = (op: string) => {
    setF((s) => ({ ...s, busOperators: s.busOperators.filter((b) => b !== op) }));
  };

  // Live active promotions on this service (to show existing discounts and stacking context)
  const activeOffersOnService = (q.data ?? []).filter(
    (o) => o.service === f.service && (o.state === "Live" || o.state === "Scheduled") && o.id !== editing?.id,
  );

  return (
    <div className="space-y-6">
      <div id="offer-card-form">
        {(editing || creating) && (
          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">{editing ? `Edit offer: ${editing.title}` : "New offer"}</h2>
                <p className="text-sm text-muted">
                  Shown on the chosen service&apos;s page and in the home page strip. Automatically creates and manages the checkout coupon code.
                </p>
              </div>
              <Button variant="secondary" onClick={() => done()}>
                Cancel
              </Button>
            </div>

            {/* Existing Active Promotions Warning / Inspector */}
            {activeOffersOnService.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/5 p-3 text-xs text-foreground">
                <AlertTriangle className="size-4 text-warning shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-warning-ink">
                    {activeOffersOnService.length} Active Promotion{activeOffersOnService.length > 1 ? "s" : ""} on {SERVICE_LABEL[f.service]}:
                  </span>{" "}
                  {activeOffersOnService.map((o) => `${o.title} (${o.couponCode ?? "No code"})`).join(" · ")}
                  <p className="mt-0.5 text-muted">
                    If this new offer is intended to add extra savings on top of existing supplier prices or offers, ensure stacking settings are configured properly below.
                  </p>
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Service" hint="The offer appears only on this service's page.">
                <Select value={f.service} onChange={set("service")} disabled={lockService}>
                  {SERVICES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Title" hint="For example: Fly High Special: Flat ₹2,500 off on Domestic Flights">
                  <Input value={f.title} onChange={set("title")} maxLength={120} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Subtitle">
                  <Input value={f.subtitle} onChange={set("subtitle")} maxLength={160} />
                </Field>
              </div>
              <Field label="Coupon code" hint="Automatically created & activated for this service when published">
                <Input value={f.couponCode} onChange={set("couponCode")} maxLength={40} className="uppercase" placeholder="e.g. FLY2500" />
              </Field>
              <Field label="Discount type">
                <Select value={f.discountKind} onChange={set("discountKind")}>
                  <option value="PERCENT">% off</option>
                  <option value="FLAT">₹ off (flat)</option>
                </Select>
              </Field>
              <Field label="Discount amount" hint={f.discountKind === "PERCENT" ? "Percentage, e.g. 20 for 20%" : "Rupees, e.g. 2500 for ₹2,500"}>
                <Input type="number" min={1} value={f.discountValue} onChange={set("discountValue")} placeholder={f.discountKind === "PERCENT" ? "20" : "2500"} />
              </Field>
              <Field label="Min order (INR)" hint="Optional minimum order value">
                <Input type="number" min={0} value={f.minOrder} onChange={set("minOrder")} placeholder="Optional" />
              </Field>
              <Field label="Max discount (INR)" hint="Optional max cap for % discounts">
                <Input type="number" min={0} value={f.maxDiscount} onChange={set("maxDiscount")} placeholder="Optional" />
              </Field>
              <Field label="Badge on the picture" hint='Optional headline saving, e.g. "Flat ₹2,500 off"'>
                <Input value={f.highlight} onChange={set("highlight")} maxLength={60} placeholder="Auto-calculated if blank" />
              </Field>
              <Field label="Button label" hint="Default: Book now">
                <Input value={f.ctaLabel} onChange={set("ctaLabel")} maxLength={40} />
              </Field>
              <Field label="Button link" hint="Leave empty to send people to the service's own page.">
                <Input value={f.ctaUrl} onChange={set("ctaUrl")} maxLength={300} placeholder={`/${f.service}`} />
              </Field>
              <Field label="Starts" hint="Leave empty to start as soon as it is published.">
                <Input type="datetime-local" value={f.startsAt} onChange={set("startsAt")} />
              </Field>
              <Field label="Ends" hint="Leave empty to run until you unpublish it.">
                <Input type="datetime-local" value={f.endsAt} onChange={set("endsAt")} />
              </Field>
              <Field label="Sort order" hint="Lower numbers come first.">
                <Input type="number" value={f.sortOrder} onChange={set("sortOrder")} />
              </Field>
            </div>

            {/* 🛡️ Precision 9-Service Targeting Engine Section */}
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 space-y-4">
              <button
                type="button"
                onClick={() => setTargetingOpen(!targetingOpen)}
                className="flex w-full items-center justify-between text-left"
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-5 text-primary" />
                  <div>
                    <h3 className="font-semibold text-foreground text-sm flex items-center gap-2">
                      Precision Targeting Rules ({SERVICE_LABEL[f.service] ?? f.service})
                      <span className="text-xs font-normal text-muted bg-surface px-2 py-0.5 rounded-full border border-border">
                        Zero Fraud & Zero Leakage
                      </span>
                    </h3>
                    <p className="text-xs text-muted">
                      Target specific airline carriers, bus operators, routes, hotel star ratings, or vehicle classes. Any new airline or bus can be added dynamically.
                    </p>
                  </div>
                </div>
                {targetingOpen ? <ChevronUp className="size-4 text-muted" /> : <ChevronDown className="size-4 text-muted" />}
              </button>

              {targetingOpen && (
                <div className="pt-2 border-t border-border/60 space-y-4">
                  {/* FLIGHTS */}
                  {f.service === "flights" && (
                    <div className="space-y-4">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <label className="text-xs font-semibold text-foreground">
                            Eligible Airlines
                          </label>
                          <span className="text-[11px] text-muted">
                            {f.eligibleCarriers.length === 0 ? "Applies to all airlines" : `${f.eligibleCarriers.length} airline(s) targeted`}
                          </span>
                        </div>

                        {/* Currently Selected Airlines Chips */}
                        {f.eligibleCarriers.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 mb-2.5 p-2 rounded-lg bg-surface border border-border">
                            <span className="text-xs font-semibold text-muted mr-1">Targeted:</span>
                            {f.eligibleCarriers.map((code) => {
                              const found = AIRLINE_OPTIONS.find((a) => a.code === code);
                              return (
                                <span
                                  key={code}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-primary text-white"
                                >
                                  <span>{found ? `${found.name} (${code})` : code}</span>
                                  <button
                                    type="button"
                                    onClick={() => removeAirline(code)}
                                    className="hover:text-danger rounded-full p-0.5 transition"
                                    aria-label={`Remove ${code}`}
                                  >
                                    <X className="size-3" />
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {/* Quick pick popular airlines */}
                        <p className="text-[11px] text-muted mb-1.5">Quick select popular carriers:</p>
                        <div className="flex flex-wrap gap-1.5 mb-3">
                          {AIRLINE_OPTIONS.map((airline) => {
                            const isSelected = f.eligibleCarriers.includes(airline.code);
                            return (
                              <button
                                key={airline.code}
                                type="button"
                                onClick={() => toggleArrayItem("eligibleCarriers", airline.code)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                                  isSelected
                                    ? "bg-primary text-white border-primary shadow-xs"
                                    : "bg-surface text-foreground border-border hover:border-primary/50"
                                }`}
                              >
                                {isSelected && <Check className="size-3.5" />}
                                <span>{airline.name} ({airline.code})</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Dynamic Input for ANY New Airline */}
                        <div className="flex items-center gap-2 max-w-md">
                          <Input
                            placeholder="Enter new airline code (e.g. IC, LH, EY, S9, Fly91)..."
                            value={customCarrierInput}
                            onChange={(e) => setCustomCarrierInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addCustomAirline();
                              }
                            }}
                            className="h-8 text-xs uppercase"
                          />
                          <Button type="button" variant="secondary" className="!h-8 !px-3 !text-xs shrink-0" onClick={addCustomAirline}>
                            <Plus className="size-3 mr-1" /> Add Airline
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Flight Scope" hint="Restrict by domestic vs international sectors">
                          <Select value={f.flightScope} onChange={set("flightScope")}>
                            <option value="ALL">All Flights (Domestic & International)</option>
                            <option value="DOMESTIC_ONLY">Domestic Only (Within India)</option>
                            <option value="INTL_ONLY">International Only</option>
                          </Select>
                        </Field>

                        <Field label="Eligible Routes / Sectors" hint="Comma-separated airport pairs (e.g. DEL-BOM, BLR-GOA)">
                          <Input
                            value={f.eligibleSectors}
                            onChange={set("eligibleSectors")}
                            placeholder="Leave blank for all routes"
                            className="uppercase"
                          />
                        </Field>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-foreground block mb-1.5">
                          Eligible Cabin Classes
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {CABIN_OPTIONS.map((c) => {
                            const isSelected = f.eligibleCabins.includes(c.id);
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => toggleArrayItem("eligibleCabins", c.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                                  isSelected
                                    ? "bg-primary text-white border-primary"
                                    : "bg-surface text-foreground border-border hover:border-primary/50"
                                }`}
                              >
                                {isSelected && <Check className="size-3" />}
                                {c.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* BUS */}
                  {f.service === "bus" && (
                    <div className="space-y-4">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <label className="text-xs font-semibold text-foreground">
                            Eligible Bus Operators
                          </label>
                          <span className="text-[11px] text-muted">
                            {f.busOperators.length === 0 ? "Applies to all bus operators" : `${f.busOperators.length} operator(s) targeted`}
                          </span>
                        </div>

                        {/* Currently Selected Bus Operators Chips */}
                        {f.busOperators.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 mb-2.5 p-2 rounded-lg bg-surface border border-border">
                            <span className="text-xs font-semibold text-muted mr-1">Targeted Operators:</span>
                            {f.busOperators.map((op) => (
                              <span
                                key={op}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-primary text-white"
                              >
                                <span>{op}</span>
                                <button
                                  type="button"
                                  onClick={() => removeBusOperator(op)}
                                  className="hover:text-danger rounded-full p-0.5 transition"
                                  aria-label={`Remove ${op}`}
                                >
                                  <X className="size-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Quick pick popular bus operators */}
                        <p className="text-[11px] text-muted mb-1.5">Quick select popular bus networks:</p>
                        <div className="flex flex-wrap gap-1.5 mb-3">
                          {POPULAR_BUS_OPERATORS.map((op) => {
                            const isSelected = f.busOperators.includes(op);
                            return (
                              <button
                                key={op}
                                type="button"
                                onClick={() => toggleBusOperator(op)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                                  isSelected
                                    ? "bg-primary text-white border-primary shadow-xs"
                                    : "bg-surface text-foreground border-border hover:border-primary/50"
                                }`}
                              >
                                {isSelected && <Check className="size-3.5" />}
                                <span>{op}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Dynamic Input for ANY New Bus Operator */}
                        <div className="flex items-center gap-2 max-w-md">
                          <Input
                            placeholder="Enter any regional bus operator (e.g. Sharma Transports, Jabbar Travels)..."
                            value={customBusInput}
                            onChange={(e) => setCustomBusInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addCustomBus();
                              }
                            }}
                            className="h-8 text-xs"
                          />
                          <Button type="button" variant="secondary" className="!h-8 !px-3 !text-xs shrink-0" onClick={addCustomBus}>
                            <Plus className="size-3 mr-1" /> Add Operator
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Eligible Bus Routes / Sectors" hint="Comma-separated city pairs (e.g. DEL-JAI, BLR-HYD, MUM-PUN)">
                          <Input
                            value={f.eligibleSectors}
                            onChange={set("eligibleSectors")}
                            placeholder="Leave blank for all routes"
                            className="uppercase"
                          />
                        </Field>

                        <div>
                          <label className="text-xs font-semibold text-foreground block mb-1.5">
                            Bus Types
                          </label>
                          <div className="flex flex-wrap gap-2 pt-1">
                            {BUS_TYPE_OPTIONS.map((b) => {
                              const isSelected = f.busTypes.includes(b.id);
                              return (
                                <button
                                  key={b.id}
                                  type="button"
                                  onClick={() => toggleArrayItem("busTypes", b.id)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                                    isSelected
                                      ? "bg-primary text-white border-primary"
                                      : "bg-surface text-foreground border-border"
                                  }`}
                                >
                                  {isSelected && <Check className="size-3" />}
                                  {b.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* HOTELS */}
                  {f.service === "hotels" && (
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="Minimum Star Rating" hint="Exclude budget properties">
                        <Select value={f.minStarRating} onChange={set("minStarRating")}>
                          <option value="0">Any Star Rating</option>
                          <option value="3">3★ and above</option>
                          <option value="4">4★ and above</option>
                          <option value="5">5★ Luxury only</option>
                        </Select>
                      </Field>
                      <Field label="Minimum Stay (Nights)" hint="e.g. 2 for weekend/long stays">
                        <Input type="number" min={0} value={f.minNights} onChange={set("minNights")} placeholder="0 = No min" />
                      </Field>
                      <Field label="Eligible Cities" hint="Comma-separated (e.g. Goa, Mumbai, Delhi)">
                        <Input value={f.eligibleCities} onChange={set("eligibleCities")} placeholder="Leave blank for all cities" />
                      </Field>
                    </div>
                  )}

                  {/* CABS */}
                  {f.service === "cabs" && (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs font-semibold text-foreground block mb-1.5">
                          Eligible Cab Trip Types
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {CAB_TRIP_OPTIONS.map((t) => {
                            const isSelected = f.cabTripTypes.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleArrayItem("cabTripTypes", t.id)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                                  isSelected
                                    ? "bg-primary text-white border-primary"
                                    : "bg-surface text-foreground border-border hover:border-primary/50"
                                }`}
                              >
                                {isSelected && <Check className="size-3.5" />}
                                {t.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-foreground block mb-1.5">
                          Vehicle Classes
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {VEHICLE_CLASS_OPTIONS.map((v) => {
                            const isSelected = f.vehicleClasses.includes(v.id);
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => toggleArrayItem("vehicleClasses", v.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                                  isSelected
                                    ? "bg-primary text-white border-primary"
                                    : "bg-surface text-foreground border-border hover:border-primary/50"
                                }`}
                              >
                                {isSelected && <Check className="size-3" />}
                                {v.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* HOLIDAYS */}
                  {f.service === "holidays" && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Minimum Travelers (Pax)" hint="e.g. 2 for couples/families">
                        <Input type="number" min={0} value={f.minPax} onChange={set("minPax")} placeholder="0 = Any" />
                      </Field>
                      <Field label="Eligible Destinations" hint="Comma-separated (e.g. Goa, Kerala, Kashmir, Bali)">
                        <Input value={f.destinations} onChange={set("destinations")} placeholder="All holiday destinations" />
                      </Field>
                      <Field label="Specific Packages" hint="Package slugs, comma-separated (the last part of /packages/kerala-backwaters). One package opens that package directly.">
                        <Input value={f.packages} onChange={set("packages")} placeholder="All packages" />
                      </Field>
                    </div>
                  )}

                  {/* SELF-DRIVE */}
                  {f.service === "self_drive" && (
                    <div className="max-w-xs">
                      <Field label="Minimum Rental Duration (Hours)" hint="e.g. 24 for daily rentals">
                        <Input type="number" min={0} value={f.minRentalHours} onChange={set("minRentalHours")} placeholder="0 = Any duration" />
                      </Field>
                    </div>
                  )}

                  {(f.service === "cruises" || f.service === "experiences" || f.service === "events") && (
                    <p className="text-xs text-muted">
                      Standard catalogue targeting applies. Markdowns on individual inventory items can also be applied directly in Package Markdowns.
                    </p>
                  )}

                  {/* Stacking / Revenue Protection Control */}
                  <div className="pt-3 border-t border-border/60">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={f.stackable}
                        onChange={(e) => setF((s) => ({ ...s, stackable: e.target.checked }))}
                        className="size-4 accent-primary mt-0.5"
                      />
                      <div className="text-xs">
                        <span className="font-semibold text-foreground">
                          Allow stacking with other coupons / card offers
                        </span>
                        <p className="text-muted text-[11px]">
                          Unchecked (recommended): Protects profit margins by ensuring customers can only redeem ONE coupon per checkout.
                          Checked: Allows stacking on top of other promo codes.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              )}
            </div>

            <Field label="Description" hint="The longer explanation, shown when someone opens the offer.">
              <Textarea value={f.description} onChange={set("description")} maxLength={2000} rows={3} />
            </Field>
            <Field label="Terms and conditions" hint="One per line.">
              <Textarea value={f.terms} onChange={set("terms")} rows={4} />
            </Field>
            <Field label="Picture" hint="Required before publishing: the card on the storefront is mostly picture.">
              <ImageField value={f.imageMediaId} onChange={(id) => setF((s) => ({ ...s, imageMediaId: id }))} />
            </Field>

            {save.error && <Alert>{errorText(save.error)}</Alert>}
            {act.error && <Alert>{errorText(act.error)}</Alert>}
            <div className="flex gap-2">
              <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!f.title.trim()}>
                {editing ? "Save changes" : "Create offer"}
              </Button>
              {editing && editing.state !== "Live" && (
                <Button variant="secondary" onClick={() => act.mutate({ id: editing.id, what: "publish" })} loading={act.isPending}>
                  Publish
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>

      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {!hideTitle && (
            <h2 className="font-semibold">
              {service ? `${SERVICE_LABEL[service] ?? service} Offers` : "Service Promotional Offers"}
            </h2>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!lockService && (
              <Select aria-label="Service" value={service} onChange={(e) => setService(e.target.value)}>
                <option value="">All services</option>
                {SERVICES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} className="accent-primary" /> Show deleted
            </label>
            <Button onClick={() => open(null)}>
              <Plus className="size-4" aria-hidden /> New {service ? (SERVICE_LABEL[service] ?? "offer") : "offer"}
            </Button>
          </div>
        </div>
        {q.error && <Alert>{errorText(q.error)}</Alert>}
        {act.error && <Alert>{errorText(act.error)}</Alert>}
        {remove.error && <Alert>{errorText(remove.error)}</Alert>}
        <DataTable
          rows={q.data ?? []}
          rowKey={(o: OfferCard) => o.id}
          loading={q.isLoading}
          empty="No offers yet. Create one above and publish it to put it on the storefront."
          columns={[
            { header: "Offer", cell: (o: OfferCard) => <span className="font-medium">{o.title}</span> },
            { header: "Service", cell: (o: OfferCard) => SERVICE_LABEL[o.service] ?? o.service },
            { header: "Status", cell: (o: OfferCard) => <Badge tone={TONE[o.state]}>{o.state}</Badge> },
            { header: "Code", cell: (o: OfferCard) => o.couponCode ?? "—" },
            { header: "Targeting & Stacking", cell: (o: OfferCard) => renderTargetingSummary(o) },
            { header: "Runs", cell: (o: OfferCard) => `${dateTime(o.startsAt)}${o.endsAt ? ` → ${dateTime(o.endsAt)}` : " → until stopped"}` },
            { header: "Seen / clicked", cell: (o: OfferCard) => `${o.views.toLocaleString("en-IN")} / ${o.clicks.toLocaleString("en-IN")}` },
            {
              header: "",
              cell: (o: OfferCard) => (
                <div className="flex flex-wrap justify-end gap-1.5">
                  <Button variant="secondary" onClick={() => setHistoryFor(historyFor === o.id ? null : o.id)} aria-label={`History for ${o.title}`}>
                    <History className="size-4" aria-hidden />
                  </Button>
                  {o.state === "Deleted" ? (
                    <Button variant="secondary" onClick={() => act.mutate({ id: o.id, what: "restore" })}>
                      <RotateCcw className="size-4" aria-hidden /> Restore
                    </Button>
                  ) : (
                    <>
                      <Button variant="secondary" onClick={() => open(o)} aria-label={`Edit ${o.title}`}>
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                      {o.state === "Live" || o.state === "Scheduled" ? (
                        <Button variant="secondary" onClick={() => act.mutate({ id: o.id, what: "unpublish" })}>
                          Unpublish
                        </Button>
                      ) : (
                        <Button variant="secondary" onClick={() => act.mutate({ id: o.id, what: "publish" })}>
                          Publish
                        </Button>
                      )}
                      <Button
                        variant="danger"
                        onClick={() => {
                          if (confirm(`Delete "${o.title}"? It leaves the storefront at once. Its history is kept and you can restore it.`)) remove.mutate(o.id);
                        }}
                        aria-label={`Delete ${o.title}`}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </>
                  )}
                </div>
              ),
            },
          ]}
        />
        {historyFor && (
          <div className="rounded-xl border border-border p-4">
            <h3 className="mb-2 text-sm font-semibold">History</h3>
            <HistoryPanel id={historyFor} />
          </div>
        )}
      </Card>
    </div>
  );
}
