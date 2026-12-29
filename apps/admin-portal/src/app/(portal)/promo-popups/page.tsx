"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Copy, Eye, MousePointerClick, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { ImageField, useMediaUrl } from "@/components/catalogue/media-fields";
import { PERK_ICONS, PromoPreview, type PerkIcon } from "@/components/promo/promo-preview";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, BackLink, Button, Card, cx, Empty, Field, Input, Select, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, plural, statusLabel } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

/** The popup is a carousel of at most this many slides (the API enforces it too). */
const MAX_ON = 4;

interface Perk {
  icon: PerkIcon;
  title: string;
  value: string;
}

type Status = "live" | "scheduled" | "expired" | "off";

interface Slide {
  id: string;
  title: string;
  badge: string;
  headline: string;
  subline: string | null;
  highlightPrefix: string | null;
  highlightText: string;
  perks: Perk[];
  ctaLabel: string;
  ctaUrl: string;
  photoMediaId: string;
  photo: { url: string } | null;
  startsAt: string;
  endsAt: string | null;
  active: boolean;
  views: number;
  clicks: number;
  status: Status;
}

const TONE: Record<Status, "success" | "warning" | "neutral"> = { live: "success", scheduled: "warning", expired: "neutral", off: "neutral" };
const PAGES: Array<[string, string]> = [
  ["/search?type=package", "Holiday packages"],
  ["/offers", "Offers"],
  ["/experiences", "Experiences"],
  ["/destinations", "Destinations"],
];

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA") : "");
const today = () => new Date().toLocaleDateString("en-CA");
const startOf = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const endOf = (d: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : null);
const isOn = (s: Slide) => s.status === "live" || s.status === "scheduled";
const clickRate = (s: Slide) => (s.views ? `${Math.round((s.clicks / s.views) * 100)}%` : "–");

interface Form {
  title: string;
  badge: string;
  headline: string;
  subline: string;
  highlightPrefix: string;
  highlightText: string;
  perks: Perk[];
  ctaLabel: string;
  ctaUrl: string;
  photoMediaId: string;
  from: string;
  to: string;
  active: boolean;
}

const BLANK: Form = {
  title: "",
  badge: "",
  headline: "",
  subline: "",
  highlightPrefix: "Up to",
  highlightText: "",
  perks: [],
  ctaLabel: "Book Now",
  ctaUrl: "/search?type=package",
  photoMediaId: "",
  from: "",
  to: "",
  active: true,
};

const fromSlide = (s: Slide): Form => ({
  title: s.title,
  badge: s.badge,
  headline: s.headline,
  subline: s.subline ?? "",
  highlightPrefix: s.highlightPrefix ?? "",
  highlightText: s.highlightText,
  perks: s.perks,
  ctaLabel: s.ctaLabel,
  ctaUrl: s.ctaUrl,
  photoMediaId: s.photoMediaId,
  from: day(s.startsAt),
  to: day(s.endsAt),
  active: s.active,
});

/** A text box that shows how much of its limit is used, so nobody finds out the words are too long only after saving. */
function Text({ label, value, max, onChange, required, hint, list, placeholder }: { label: string; value: string; max: number; onChange: (v: string) => void; required?: boolean; hint?: string; list?: string; placeholder?: string }) {
  return (
    <Field label={label} required={required} hint={hint}>
      <div className="relative">
        <Input required={required} maxLength={max} list={list} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className="!pr-14" />
        <span className={cx("pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] tabular-nums", value.length >= max ? "text-danger" : "text-muted")}>
          {value.length}/{max}
        </span>
      </div>
    </Field>
  );
}

function Editor({ slide, copy, onClose }: { slide: Slide | null; copy?: Slide; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(slide ? fromSlide(slide) : copy ? { ...fromSlide(copy), title: `${copy.title} (copy)`, active: false } : BLANK);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  const photoUrl = useMediaUrl(f.photoMediaId);
  const setPerk = (i: number, patch: Partial<Perk>) => set("perks", f.perks.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: f.title.trim(),
        badge: f.badge.trim(),
        headline: f.headline.trim(),
        subline: f.subline.trim() || undefined,
        highlightPrefix: f.highlightPrefix.trim() || undefined,
        highlightText: f.highlightText.trim(),
        perks: f.perks.map((p) => ({ ...p, title: p.title.trim(), value: p.value.trim() })),
        ctaLabel: f.ctaLabel.trim(),
        ctaUrl: f.ctaUrl.trim(),
        photoMediaId: f.photoMediaId,
        startsAt: startOf(f.from),
        endsAt: endOf(f.to),
        active: f.active,
      };
      return slide ? api(`admin/promos/${slide.id}`, { method: "PUT", body }) : api("admin/promos", { method: "POST", body });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["promos"] });
      onClose();
    },
  });
  const urlOk = /^(\/(?!\/)\S*|https:\/\/\S+)$/.test(f.ctaUrl.trim());
  const perksOk = f.perks.every((p) => p.title.trim() && p.value.trim());
  const blocker = !f.photoMediaId ? "Choose a photo." : !urlOk ? "The link must be a page on this site (like /offers) or start with https://" : !perksOk ? "Fill in every perk, or remove the empty ones." : f.to && f.to < (f.from || today()) ? "The end date must not be before the start date." : "";

  return (
    <div className="space-y-6">
      <BackLink onClick={onClose}>All popup slides</BackLink>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!blocker) save.mutate();
          }}
        >
          <Card className="space-y-4 p-5">
            <h2 className="font-bold">The words</h2>
            <Text label="Name (only you see this)" value={f.title} max={80} required onChange={(v) => set("title", v)} placeholder="Bengaluru offer, November" />
            <Text label="Badge" value={f.badge} max={30} required onChange={(v) => set("badge", v)} placeholder="Bengaluru Special Offer" />
            <Text label="Headline" value={f.headline} max={30} required onChange={(v) => set("headline", v)} placeholder="Explore Bengaluru" />
            <Text label="Line under the headline" value={f.subline} max={60} onChange={(v) => set("subline", v)} placeholder="Flights | Hotels | Holiday Packages" />
            <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
              <Text label="Small text" value={f.highlightPrefix} max={10} onChange={(v) => set("highlightPrefix", v)} placeholder="Up to" />
              <Text label="Big offer text" value={f.highlightText} max={12} required onChange={(v) => set("highlightText", v)} placeholder="40% OFF" />
            </div>
          </Card>

          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-bold">Perks (up to 3)</h2>
              {f.perks.length < 3 && (
                <Button type="button" variant="secondary" className="!px-3 !py-1.5" onClick={() => set("perks", [...f.perks, { icon: "flight", title: "", value: "" }])}>
                  <Plus className="size-4" aria-hidden /> Add perk
                </Button>
              )}
            </div>
            {f.perks.length === 0 && <p className="text-sm text-muted">The small row of offers under the big text, such as “Flight Deals · Up to 30% OFF”.</p>}
            {f.perks.map((p, i) => (
              <div key={i} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-[130px_1fr_1fr_auto] sm:items-end">
                <Field label="Icon">
                  <Select value={p.icon} onChange={(e) => setPerk(i, { icon: e.target.value as PerkIcon })}>
                    {PERK_ICONS.map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Title" required>
                  <Input required maxLength={24} placeholder="Flight Deals" value={p.title} onChange={(e) => setPerk(i, { title: e.target.value })} />
                </Field>
                <Field label="Offer" required>
                  <Input required maxLength={24} placeholder="Up to 30% OFF" value={p.value} onChange={(e) => setPerk(i, { value: e.target.value })} />
                </Field>
                <Button type="button" variant="ghost" aria-label="Remove perk" className="!px-2.5 !text-danger" onClick={() => set("perks", f.perks.filter((_, j) => j !== i))}>
                  <X className="size-4" aria-hidden />
                </Button>
              </div>
            ))}
          </Card>

          <Card className="space-y-4 p-5">
            <h2 className="font-bold">Button, photo and dates</h2>
            <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
              <Text label="Button text" value={f.ctaLabel} max={20} required onChange={(v) => set("ctaLabel", v)} />
              <Text label="Button goes to" value={f.ctaUrl} max={300} required list="promo-pages" onChange={(v) => set("ctaUrl", v)} hint="A page on this site, like /offers, or a full https:// link." />
              <datalist id="promo-pages">
                {PAGES.map(([path, name]) => (
                  <option key={path} value={path}>
                    {name}
                  </option>
                ))}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <p className="text-[13px] font-semibold">
                Photo<span className="ml-0.5 text-danger" aria-hidden> *</span>
              </p>
              <ImageField value={f.photoMediaId} onChange={(id) => set("photoMediaId", id)} purpose="CMS" />
              <p className="text-xs text-muted">A wide photo works best, at least 1000 px across. It is cropped to fit the left side.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starts (optional)" hint="Blank means as soon as you save.">
                <Input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
              </Field>
              <Field label="Ends (optional)" hint="Blank means it keeps showing until you turn it off.">
                <Input type="date" min={f.from || today()} value={f.to} onChange={(e) => set("to", e.target.value)} />
              </Field>
            </div>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold">
              <input type="checkbox" className="size-[18px] accent-primary" checked={f.active} onChange={(e) => set("active", e.target.checked)} />
              Show this slide to visitors (inside its dates)
            </label>
          </Card>

          {(blocker || save.error) && <Alert tone={blocker ? "warning" : "danger"}>{blocker || errorText(save.error)}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending} disabled={!!blocker}>
              {slide ? "Save changes" : "Add slide"}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>

        <div className="space-y-3 xl:sticky xl:top-[94px]">
          <h2 className="font-bold">Preview</h2>
          <PromoPreview slide={{ badge: f.badge, headline: f.headline, subline: f.subline, highlightPrefix: f.highlightPrefix, highlightText: f.highlightText, perks: f.perks, ctaLabel: f.ctaLabel, photoUrl }} />
          <p className="text-xs text-muted">This is the wide-screen look. On phones the photo moves above the words automatically.</p>
        </div>
      </div>
    </div>
  );
}

function Row({ s, first, last, onEdit, onCopy, onMove }: { s: Slide; first: boolean; last: boolean; onEdit: () => void; onCopy: () => void; onMove: (delta: -1 | 1) => void }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["promos"] });
  const toggle = useMutation({ mutationFn: () => api(`admin/promos/${s.id}/active`, { method: "PUT", body: { active: !s.active } }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: () => api(`admin/promos/${s.id}`, { method: "DELETE" }), onSuccess: refresh });
  const error = toggle.error ?? remove.error;
  return (
    <Card className="p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <div className="h-16 w-28 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a thumbnail straight from storage */}
            {s.photo && <img src={s.photo.url} alt="" className="size-full object-cover" />}
          </div>
          <div className="min-w-0">
            <p className="truncate font-bold">{s.headline}</p>
            <p className="truncate text-sm text-muted">
              {s.title} · {s.badge}
            </p>
            <p className="mt-1 text-xs text-muted">
              {s.startsAt ? `From ${date(s.startsAt)}` : ""} {s.endsAt ? `to ${date(s.endsAt)}` : "· no end date"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Badge tone={TONE[s.status]}>{statusLabel(s.status)}</Badge>
          <p className="flex items-center gap-1 text-sm text-muted" title="Times shown">
            <Eye className="size-4" aria-hidden /> {s.views.toLocaleString("en-IN")}
          </p>
          <p className="flex items-center gap-1 text-sm text-muted" title="Button clicks (share of views)">
            <MousePointerClick className="size-4" aria-hidden /> {s.clicks.toLocaleString("en-IN")} <span className="text-xs">({clickRate(s)})</span>
          </p>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" role="switch" className="size-[18px] accent-primary" checked={s.active} disabled={toggle.isPending} onChange={() => toggle.mutate()} />
            On
          </label>
          <div className="flex items-center gap-1">
            <Button variant="ghost" aria-label="Show earlier" className="!p-2" disabled={first} onClick={() => onMove(-1)}>
              <ArrowUp className="size-4" aria-hidden />
            </Button>
            <Button variant="ghost" aria-label="Show later" className="!p-2" disabled={last} onClick={() => onMove(1)}>
              <ArrowDown className="size-4" aria-hidden />
            </Button>
            <Button variant="secondary" className="!px-3 !py-2" onClick={onEdit}>
              <Pencil className="size-4" aria-hidden /> Edit
            </Button>
            <Button variant="ghost" aria-label="Duplicate" className="!p-2" onClick={onCopy}>
              <Copy className="size-4" aria-hidden />
            </Button>
            <Button variant="ghost" aria-label="Delete" className="!p-2 !text-danger" loading={remove.isPending} onClick={async () => (await confirmDialog(`Delete “${s.title}”? This cannot be undone.`)) && remove.mutate()}>
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      </div>
      {error && (
        <div className="mt-3">
          <Alert>{errorText(error)}</Alert>
        </div>
      )}
    </Card>
  );
}

export default function PromoPopupsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["promos"], queryFn: () => api<Slide[]>("admin/promos") });
  const [editing, setEditing] = useState<{ slide: Slide | null; copy?: Slide } | null>(null);
  const slides = q.data ?? [];
  const on = slides.filter(isOn).length;
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api("admin/promos/order", { method: "PUT", body: { ids } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["promos"] }),
  });
  const move = (i: number, delta: -1 | 1) => {
    const ids = slides.map((s) => s.id);
    [ids[i], ids[i + delta]] = [ids[i + delta]!, ids[i]!];
    reorder.mutate(ids);
  };

  if (editing) return <Editor key={editing.slide?.id ?? editing.copy?.id ?? "new"} slide={editing.slide} copy={editing.copy} onClose={() => setEditing(null)} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Promo popups"
        subtitle={`The offer popup on the home page. Visitors see it once per visit, a moment after the page opens. Up to ${MAX_ON} slides can be on at once; they play in the order below.`}
        actions={
          <Button onClick={() => setEditing({ slide: null })}>
            <Plus className="size-4" aria-hidden /> New slide
          </Button>
        }
      />
      {on >= MAX_ON && <Alert tone="info">{MAX_ON} slides are on, which is the most the popup carries. Turn one off to add or switch on another.</Alert>}
      {q.error && <Alert>{errorText(q.error)}</Alert>}
      {reorder.error && <Alert>{errorText(reorder.error)}</Alert>}
      {q.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : slides.length === 0 && !q.error ? (
        <Empty title="No popup slides yet">
          <Button className="mt-3" onClick={() => setEditing({ slide: null })}>
            <Plus className="size-4" aria-hidden /> Add the first slide
          </Button>
        </Empty>
      ) : (
        <>
          <p className="text-sm text-muted">{plural(on, "slide")} on · {plural(slides.length, "slide")} in total</p>
          <div className="space-y-3">
            {slides.map((s, i) => (
              <Row key={s.id} s={s} first={i === 0 || reorder.isPending} last={i === slides.length - 1 || reorder.isPending} onEdit={() => setEditing({ slide: s })} onCopy={() => setEditing({ slide: null, copy: s })} onMove={(d) => move(i, d)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
