"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Compass,
  Luggage,
  Search,
  Ship,
  Tag,
  X,
  Zap,
} from "lucide-react";
import { useState, type ComponentType } from "react";
import { Pager } from "@/components/ui/data";
import { Alert, Badge, Button, Card, cx, Empty, Input, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, plural, rupees } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

type OfferType = "package" | "cruise" | "experience";

export interface ProductRow {
  id: string;
  type: OfferType;
  title: string;
  destination: string;
  durationDays?: number;
  durationNights?: number;
  durationHours?: number | null;
  basePricePaise: number;
  originalPricePaise: number | null;
  offerPricePaise: number | null;
  offerStartsAt: string | null;
  offerEndsAt: string | null;
  regularPricePaise: number;
  onOffer: boolean;
  scheduled: boolean;
}

type OfferView = "available" | "active" | "scheduled";

const VIEWS: Array<{ key: OfferView; label: string; hint: string; icon: ComponentType<{ className?: string }>; tone: string }> = [
  { key: "available", label: "Available products", hint: "No markdowns applied", icon: Tag, tone: "bg-primary-soft text-primary" },
  { key: "active", label: "Active markdowns", hint: "Live strike-through pricing", icon: Zap, tone: "bg-success-soft text-success" },
  { key: "scheduled", label: "Scheduled", hint: "Starting on future date", icon: CalendarClock, tone: "bg-warning-soft text-warning" },
];

const ALL_LABEL: Record<OfferView, string> = {
  available: "all available products",
  active: "all active markdowns",
  scheduled: "all scheduled markdowns",
};

const EMPTY: Record<OfferView, string> = {
  available: "No unmarked catalogue products found",
  active: "No active catalogue markdowns currently live",
  scheduled: "No scheduled markdowns found",
};

const PAGE_SIZE = 24;

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA") : "");
const today = () => new Date().toLocaleDateString("en-CA");
const startOf = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const endOf = (d: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : undefined);
const hasOffer = (p: ProductRow) => p.onOffer || p.scheduled;
const viewOf = (p: ProductRow): OfferView => (p.onOffer ? "active" : p.scheduled ? "scheduled" : "available");
const keyOf = (p: ProductRow) => `${p.type}:${p.id}`;
const length = (p: ProductRow) =>
  p.type === "experience"
    ? p.durationHours
      ? `${p.durationHours} hours`
      : "Experience"
    : `${p.durationDays}D / ${p.durationNights}N`;

const TYPE_NAME: Record<OfferType, string> = { package: "Holiday Package", cruise: "Cruise Sailing", experience: "Experience" };
const TYPE_ICON: Record<OfferType, ComponentType<{ className?: string }>> = { package: Luggage, cruise: Ship, experience: Compass };

function Labelled({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted">
      <span>
        {label}
        {required && <span className="ml-0.5 text-danger" aria-hidden> *</span>}
      </span>
      {children}
    </label>
  );
}

function SelectGroup({ label, keys, chosen, onChange }: { label: string; keys: string[]; chosen: number; onChange: (keys: string[], on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 font-semibold">
      <input
        type="checkbox"
        className="size-[18px] cursor-pointer accent-primary"
        ref={(el) => {
          if (el) el.indeterminate = chosen > 0 && chosen < keys.length;
        }}
        checked={chosen === keys.length}
        onChange={(e) => onChange(keys, e.target.checked)}
      />
      {label} ({keys.length})
    </label>
  );
}

function OfferForm({ p, onClose }: { p: ProductRow; onClose: () => void }) {
  const qc = useQueryClient();
  const active = hasOffer(p);
  const [f, setF] = useState({
    price: active ? String((p.offerPricePaise ?? p.basePricePaise) / 100) : "",
    from: day(p.offerStartsAt),
    to: day(p.offerEndsAt),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const done = () => {
    qc.invalidateQueries({ queryKey: ["package-offers"] });
    onClose();
  };
  const url = `admin/offers/products/${p.type}/${p.id}`;
  const save = useMutation({
    mutationFn: () =>
      api(url, {
        method: "PUT",
        body: {
          offerPricePaise: Math.round(Number(f.price) * 100),
          startsAt: startOf(f.from),
          endsAt: endOf(f.to),
        },
      }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => api(url, { method: "DELETE" }),
    onSuccess: done,
  });
  const error = save.error ?? remove.error;
  return (
    <form
      className="space-y-3 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Labelled label="Offer price (INR)" required>
          <Input
            required
            autoFocus
            type="number"
            min={1}
            max={p.regularPricePaise / 100 - 1}
            step="1"
            placeholder={`Below ${p.regularPricePaise / 100}`}
            value={f.price}
            onChange={set("price")}
          />
        </Labelled>
        <Labelled label="Starts (optional)">
          <Input type="date" value={f.from} onChange={set("from")} />
        </Labelled>
        <Labelled label="Ends" required>
          <Input required type="date" min={f.from || today()} value={f.to} onChange={set("to")} />
        </Labelled>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={save.isPending}>
          {active ? "Update markdown" : "Apply markdown"}
        </Button>
        {active && (
          <Button type="button" variant="ghost" className="!text-danger hover:!bg-danger-soft" loading={remove.isPending} onClick={() => remove.mutate()}>
            Restore regular price
          </Button>
        )}
        <Button type="button" variant="ghost" className="ml-auto" onClick={onClose}>
          Cancel
        </Button>
      </div>
      {error && <Alert>{errorText(error)}</Alert>}
    </form>
  );
}

function ProductCard({ p, selected, onSelect }: { p: ProductRow; selected: boolean; onSelect: () => void }) {
  const [editing, setEditing] = useState(false);
  const percent = p.onOffer ? Math.round((1 - p.basePricePaise / p.regularPricePaise) * 100) : 0;
  const Icon = TYPE_ICON[p.type];
  return (
    <Card className={cx("flex flex-col gap-4 p-4 transition hover:border-primary/40", selected && "!border-primary/60 !bg-primary-soft/40")}>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary" aria-hidden>
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-bold leading-snug" title={p.title}>
            {p.title}
          </h2>
          <p className="mt-0.5 truncate text-xs text-muted">
            {TYPE_NAME[p.type]} · {p.destination ? `${p.destination} · ` : ""}
            {length(p)}
          </p>
        </div>
        <input
          type="checkbox"
          aria-label={`Select ${p.title}`}
          className="mt-1 size-[18px] shrink-0 cursor-pointer accent-primary"
          checked={selected}
          onChange={onSelect}
        />
      </div>

      <div className={cx("flex min-h-[76px] items-center justify-between gap-3 rounded-xl px-4 py-3", selected ? "bg-surface" : "bg-surface-2")}>
        <div>
          <p className="text-xs font-semibold text-muted">Catalogue base price</p>
          <p className={p.onOffer ? "text-sm text-muted line-through" : "text-lg font-extrabold"}>{rupees(p.regularPricePaise)}</p>
        </div>
        {p.onOffer ? (
          <div className="text-right">
            <p className="text-lg font-extrabold text-success">{rupees(p.basePricePaise)}</p>
            <Badge tone="success">{percent}% off live</Badge>
          </div>
        ) : p.scheduled ? (
          <div className="text-right">
            <p className="text-lg font-extrabold">{rupees(p.offerPricePaise ?? 0)}</p>
            <Badge tone="warning">{p.offerStartsAt ? `from ${date(p.offerStartsAt)}` : "Starting now"}</Badge>
          </div>
        ) : (
          <Badge>Regular pricing</Badge>
        )}
      </div>

      {editing ? (
        <OfferForm p={p} onClose={() => setEditing(false)} />
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted">{hasOffer(p) && p.offerEndsAt ? `Ends ${date(p.offerEndsAt)}` : ""}</p>
          <Button variant="secondary" className="!px-3.5 !py-2" onClick={() => setEditing(true)}>
            {hasOffer(p) ? "Edit markdown" : "Put on markdown"}
          </Button>
        </div>
      )}
    </Card>
  );
}

function BulkBar({
  targets,
  total,
  view,
  onClear,
  onDone,
}: {
  targets: ProductRow[];
  total: number;
  view: OfferView;
  onClear: () => void;
  onDone: (result: { action: string; updated: number; skipped: number }) => void;
}) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"percent" | "amount">("percent");
  const [f, setF] = useState({ value: "", from: "", to: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const items = targets.map(({ type, id }) => ({ type, id }));
  const off = Number(f.value);
  const discount = mode === "percent" ? `${off}%` : rupees(off * 100);
  const finish = (action: string) => (result: { updated: number; skipped: number }) => {
    qc.invalidateQueries({ queryKey: ["package-offers"] });
    onDone({ action, ...result });
  };
  const put = useMutation({
    mutationFn: () =>
      api<{ updated: number; skipped: number }>("admin/offers/products/bulk", {
        method: "POST",
        body: { items, ...(mode === "percent" ? { percentOff: off } : { amountOffPaise: off * 100 }), startsAt: startOf(f.from), endsAt: endOf(f.to) },
      }),
    onSuccess: finish(`now ${discount} off`),
  });
  const end = useMutation({
    mutationFn: () => api<{ updated: number; skipped: number }>("admin/offers/products/bulk-remove", { method: "POST", body: { items } }),
    onSuccess: finish("back at the regular price"),
  });
  const error = put.error ?? end.error;
  const count = plural(targets.length, "product");
  return (
    <div className="z-10 overflow-hidden rounded-2xl border border-primary/30 bg-surface shadow-lift lg:sticky lg:top-[90px]">
      <div className="flex items-center justify-between gap-3 bg-primary-soft px-4 py-2.5">
        <p className="text-sm font-bold text-primary-ink">
          {targets.length} of {total} selected for bulk markdown
        </p>
        <button type="button" className="flex items-center gap-1 text-sm font-semibold text-primary-ink hover:underline" onClick={onClear}>
          <X className="size-4" aria-hidden /> Clear selection
        </button>
      </div>
      <form
        className="flex flex-wrap items-end gap-x-4 gap-y-3 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await confirmDialog(`Apply ${discount} discount to ${count}? Storefront prices update ${f.from ? `on ${date(f.from)}` : "immediately"}.`)) {
            put.mutate();
          }
        }}
      >
        <div className="flex w-full flex-col gap-1 text-xs font-semibold text-muted sm:w-auto">
          <span>
            Discount<span className="ml-0.5 text-danger" aria-hidden> *</span>
          </span>
          <div className="flex gap-2">
            <div role="group" aria-label="Discount type" className="flex h-11 shrink-0 gap-1 rounded-xl bg-surface-2 p-1">
              {(
                [
                  ["percent", "% off"],
                  ["amount", "₹ off"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={mode === key}
                  onClick={() => {
                    setMode(key);
                    setF((s) => ({ ...s, value: "" }));
                  }}
                  className={cx("whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition", mode === key ? "bg-primary text-primary-fg" : "text-muted hover:text-foreground")}
                >
                  {label}
                </button>
              ))}
            </div>
            <Input
              required
              aria-label={mode === "percent" ? "Percent off" : "Rupees off"}
              type="number"
              min={1}
              max={mode === "percent" ? 90 : undefined}
              step="1"
              placeholder={mode === "percent" ? "e.g. 15" : "e.g. 2000"}
              className="h-11 w-28 min-w-0 flex-1 sm:flex-none"
              value={f.value}
              onChange={set("value")}
            />
          </div>
        </div>
        <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
          <Labelled label="Starts (optional)">
            <Input type="date" className="h-11" value={f.from} onChange={set("from")} />
          </Labelled>
        </div>
        <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
          <Labelled label="Ends" required>
            <Input required type="date" min={f.from || today()} className="h-11" value={f.to} onChange={set("to")} />
          </Labelled>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          {view !== "available" && (
            <Button
              type="button"
              variant="ghost"
              className="h-11 !text-danger hover:!bg-danger-soft"
              loading={end.isPending}
              disabled={put.isPending}
              onClick={async () => (await confirmDialog(`Restore ${count} to regular catalogue prices?`)) && end.mutate()}
            >
              End markdowns
            </Button>
          )}
          <Button type="submit" className="h-11" loading={put.isPending} disabled={end.isPending}>
            {view === "available" ? "Apply markdowns" : "Update markdowns"}
          </Button>
        </div>
      </form>
      {error && (
        <div className="px-4 pb-4">
          <Alert>{errorText(error)}</Alert>
        </div>
      )}
    </div>
  );
}

export function CatalogueMarkdowns({ initialService = "all" }: { initialService?: string }) {
  const [view, setView] = useState<OfferView>("available");
  const [category, setCategory] = useState<string>(initialService);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<{ text: string; partial: boolean } | null>(null);

  const q = useQuery({
    queryKey: ["package-offers"],
    queryFn: () => api<ProductRow[]>("admin/offers/products"),
  });

  const term = search.trim().toLowerCase();
  const inProductType = (p: ProductRow) => {
    if (category === "all") return true;
    if (category === "holidays" && p.type === "package") return true;
    if (category === "cruises" && p.type === "cruise") return true;
    if (category === "experiences" && p.type === "experience") return true;
    return false;
  };

  const rows = q.data?.filter((p) => viewOf(p) === view && inProductType(p) && (!term || `${p.title} ${p.destination}`.toLowerCase().includes(term))) ?? [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const targets = rows.filter((p) => selected.has(keyOf(p)));
  const pageChosen = shown.filter((p) => selected.has(keyOf(p))).length;

  const clear = () => setSelected(new Set());
  const change = (keys: string[], on: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur);
      keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
      return next;
    });

  const refilter = () => {
    setPage(1);
    setNotice(null);
  };

  const totalAvailable = q.data?.filter((p) => viewOf(p) === "available").length ?? 0;
  const totalActive = q.data?.filter((p) => p.onOffer).length ?? 0;
  const totalScheduled = q.data?.filter((p) => p.scheduled).length ?? 0;

  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Markdown status" className="grid gap-3 sm:grid-cols-3">
        {VIEWS.map(({ key, label, hint, icon: Icon, tone }) => {
          const on = view === key;
          const count = key === "available" ? totalAvailable : key === "active" ? totalActive : totalScheduled;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setView(key);
                clear();
                refilter();
              }}
              className={cx(
                "flex items-center gap-4 rounded-2xl border bg-surface p-4 text-left shadow-card transition",
                on ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/40",
              )}
            >
              <span className={cx("flex size-12 shrink-0 items-center justify-center rounded-xl", tone)} aria-hidden>
                <Icon className="size-6" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold">{label}</p>
                  <span className={cx("rounded-full px-2 py-0.5 text-xs font-extrabold", on ? "bg-primary text-primary-fg" : "bg-surface-2 text-foreground")}>
                    {count}
                  </span>
                </div>
                <p className="text-xs text-muted">{hint}</p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-card">
        {/* Category Filter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "all", label: "All Catalogue Items" },
              { id: "holidays", label: "Holidays" },
              { id: "cruises", label: "Cruises" },
              { id: "experiences", label: "Experiences" },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setCategory(cat.id);
                  clear();
                  refilter();
                }}
                className={cx(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                  category === cat.id ? "bg-primary text-white" : "bg-surface-2 text-muted hover:text-foreground",
                )}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[240px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input
              type="search"
              aria-label="Search catalogue items"
              placeholder="Search by title or destination..."
              className="w-full !pl-9 h-9 text-xs"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                refilter();
              }}
            />
          </div>
        </div>

        {rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-muted">
            {pages > 1 && <SelectGroup label="Select this page" keys={shown.map(keyOf)} chosen={pageChosen} onChange={change} />}
            <SelectGroup label={`Select ${ALL_LABEL[view]}`} keys={rows.map(keyOf)} chosen={targets.length} onChange={change} />
          </div>
        )}
      </div>

      {targets.length > 0 && (
        <BulkBar
          targets={targets}
          total={rows.length}
          view={view}
          onClear={clear}
          onDone={({ action, updated, skipped }) => {
            clear();
            setNotice({
              text: `${plural(updated, "product")} ${action}.${skipped ? ` ${plural(skipped, "product")} skipped because the discount would not lower the price.` : ""}`,
              partial: skipped > 0,
            });
          }}
        />
      )}

      {notice && <Alert tone={notice.partial ? "warning" : "success"}>{notice.text}</Alert>}
      {q.error ? <Alert>{errorText(q.error)}</Alert> : null}
      {q.isLoading ? (
        <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-52" />
          ))}
        </div>
      ) : q.data && rows.length === 0 ? (
        <Empty title={term ? `Nothing matches "${search.trim()}"` : EMPTY[view]} />
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {shown.map((p) => (
            <ProductCard
              key={`${keyOf(p)}-${p.basePricePaise}-${p.offerPricePaise}-${p.offerEndsAt}`}
              p={p}
              selected={selected.has(keyOf(p))}
              onSelect={() => change([keyOf(p)], !selected.has(keyOf(p)))}
            />
          ))}
        </div>
      )}
      {rows.length > PAGE_SIZE && <Pager page={current} pageSize={PAGE_SIZE} total={rows.length} onPage={setPage} />}
    </div>
  );
}

