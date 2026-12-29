"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Departures } from "@/components/catalogue/departures";
import { Itinerary } from "@/components/catalogue/itinerary";
import { EventSeats } from "@/components/catalogue/event-seats";

/** Where the customer site lives, so the editor can link to the published page. */
const STOREFRONT_URL = process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "http://localhost:3000";
import { EventPreview } from "@/components/catalogue/event-preview";
import { GalleryField, HighlightsField, ImageField, useMediaUrl } from "@/components/catalogue/media-fields";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select, Skeleton, Textarea, BackLink, cx } from "@/components/ui/kit";
import { useGuardedEdit } from "@/hooks/use-guarded-edit";
import { api, ApiError, errorText } from "@/lib/api";
import { GROUPS, EditableType, FIELDS, FieldDef, FormState, missingRequired, slugify, TITLE_KEY, toForm, toPayload, TYPE_LABEL } from "@/lib/cms";
import { formErrors, rulesFor, type CheckContext, type FormErrors } from "@/lib/admin-catalogue-validation";
import { statusLabel } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface Entity {
  id: string;
  slug: string;
  status: string;
  [k: string]: unknown;
}
interface Loaded {
  entity: Entity;
  draft: { data: Record<string, unknown>; status: string; publishAt: string | null } | null;
}

function useDestinations() {
  return useQuery({
    queryKey: ["destinations-options"],
    queryFn: () => api<{ items: Array<{ id: string; name: string }> }>("admin/content/destinations", { query: { pageSize: 100 } }),
    staleTime: 60_000,
  });
}

/**
 * A field the form checks: `onEdit` takes over typing and pasting, `onLeave` runs when it loses focus, and `limits` says the
 * rules hold the length themselves, so the browser must not cut a longer paste short without a word.
 */
interface Guard {
  onEdit?: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onLeave?: () => void;
  invalid?: boolean;
  limits?: boolean;
}

function FieldInput({ f, value, onChange, destinations, guard, strict, showErrors }: { f: FieldDef; value: string | boolean; onChange: (v: string | boolean) => void; destinations: Array<{ id: string; name: string }>; guard?: Guard; strict?: boolean; showErrors?: boolean }) {
  const s = String(value ?? "");
  const text = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => (guard?.onEdit ? guard.onEdit(e) : onChange(e.target.value));
  const watch = { onBlur: guard?.onLeave, "aria-invalid": guard?.invalid || undefined };
  switch (f.kind) {
    case "image":
      return <ImageField value={s} onChange={onChange} strict={strict} />;
    case "gallery":
      return <GalleryField value={s} onChange={onChange} strict={strict} />;
    case "highlights":
      return <HighlightsField value={s} onChange={onChange} strict={strict} showErrors={showErrors} />;
    case "textarea":
    case "richtext":
    case "lines":
      return <Textarea value={s} onChange={text} {...watch} maxLength={guard?.limits ? undefined : f.max} className={f.kind === "richtext" ? "min-h-40" : "min-h-24"} />;
    case "bool":
      return (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /> Yes
        </label>
      );
    case "select":
      return (
        <Select value={s} onChange={(e) => onChange(e.target.value)} {...watch}>
          <option value="">Choose...</option>
          {f.options!.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      );
    case "destination":
      return (
        <Select value={s} onChange={(e) => onChange(e.target.value)} {...watch}>
          <option value="">Choose a destination...</option>
          {destinations.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      );
    case "int":
    case "number":
    case "price":
      // A form that checks numbers as they are typed takes text, not a number box: that one lets "e", "+" and "-" through.
      if (guard?.onEdit) return <Input type="text" inputMode={f.kind === "int" ? "numeric" : "decimal"} autoComplete="off" value={s} onChange={text} {...watch} />;
      return <Input type="number" value={s} min={f.min} max={f.max} step={f.kind === "int" ? 1 : "any"} onChange={(e) => onChange(e.target.value)} />;
    case "date":
      return <Input type="date" value={s} onChange={(e) => onChange(e.target.value)} />;
    case "csv": {
      const picked = s.split(",").map((t) => t.trim()).filter(Boolean);
      const key = (t: string) => t.toLowerCase().replace(/[^a-z]/g, "");
      const has = (slug: string) => picked.some((t) => key(t) === key(slug));
      const toggle = (slug: string) => onChange((has(slug) ? picked.filter((t) => key(t) !== key(slug)) : [...picked, slug]).join(", "));
      return (
        <div className="space-y-2">
          {f.options && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={`${f.label} categories`}>
              {f.options.map(([slug, label]) => (
                <button key={slug} type="button" aria-pressed={has(slug)} onClick={() => toggle(slug)} className={cx("rounded-full border px-3.5 py-1.5 text-sm font-semibold transition", has(slug) ? "border-primary bg-primary text-primary-fg" : "border-border bg-surface text-foreground hover:border-primary/40 hover:bg-primary-soft")}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <Input value={s} maxLength={guard?.limits ? undefined : f.max} placeholder={f.options ? "Other tags, comma separated" : undefined} onChange={text} {...watch} />
        </div>
      );
    }
    default:
      return <Input value={s} maxLength={guard?.limits ? undefined : f.max} onChange={text} {...watch} />;
  }
}

function Form({ type, id, loaded }: { type: EditableType; id: string; loaded?: Loaded }) {
  const router = useRouter();
  const qc = useQueryClient();
  const creating = id === "new";
  const dests = useDestinations();
  const [saved] = useState<FormState>(() => toForm(type, { ...(loaded?.entity ?? {}), ...(loaded?.draft?.data ?? {}) }));
  const [form, setForm] = useState<FormState>(saved);
  const [slugTouched, setSlugTouched] = useState(!creating);
  const groups = GROUPS[type];
  const [tab, setTab] = useState(groups?.[0] ?? "");
  // An event's itinerary is edited here and saved by the one Save button, so neither can be lost to the other.
  const withDays = type === "events" && !creating;
  const loadedDays = useQuery({
    queryKey: ["event-days", id],
    enabled: withDays,
    queryFn: () => api<Array<{ dayNumber: number; title: string; description: string | null }>>(`admin/events/${id}/days`),
  });
  const [days, setDays] = useState<Array<{ title: string; description: string }> | undefined>();
  const itinerary = days ?? (loadedDays.data ?? []).map((d) => ({ title: d.title, description: d.description ?? "" }));
  const coverUrl = useMediaUrl(String(form.heroMediaId ?? ""));
  // Shares the Places panel's cache, so the preview badge shows the real count rather than the typed line.
  const seats = useQuery({ queryKey: ["event-seats", id], enabled: type === "events" && !creating, queryFn: () => api<{ available: number | null }>(`admin/events/${id}/seats`) });
  const titleKey = TITLE_KEY[type];

  // Blogs, cruises, stays and destinations check each field as it is typed, pasted and left, and again on save. Every other
  // kind of content is as it was. The article, descriptions and other prose are only ever checked, never restricted by character.
  const rules = rulesFor(type);
  const checked = !!rules;
  const guarded = useGuardedEdit();
  const [errors, setErrors] = useState<FormErrors>({});
  /** Set the moment a save starts: the mutation's own state only updates after the next render, which two quick clicks can beat. */
  const inFlight = useRef(false);
  const context: CheckContext = { destinationIds: (dests.data?.items ?? []).map((d) => d.id), typeOptions: (FIELDS[type].find((f) => f.key === "type")?.options ?? []).map(([v]) => v) };
  const set = (k: string) => (v: string | boolean) => {
    if (k === "slug") setSlugTouched(true);
    setForm((f) => ({ ...f, [k]: k === "slug" && typeof v === "string" && !checked ? slugify(v) : v }));
    // An error already showing follows the field as it is corrected: a choice, a photo, a place.
    if (rules && errors[k]) setErrors((current) => ({ ...current, [k]: rules.check(k, String(v), context) }));
  };
  const fieldGuard = (key: string): Guard | undefined => {
    if (!rules || !rules.keys.includes(key)) return undefined;
    return {
      invalid: !!errors[key],
      limits: rules.limitsLength,
      onEdit: (e) => {
        const guard = rules.guard(key);
        const next = guard ? guarded(e, String(form[key] ?? ""), guard) : { value: e.target.value, error: undefined, refused: false };
        if (key === "slug" && !next.refused) setSlugTouched(true);
        setForm((f) => ({ ...f, [key]: next.value }));
        setErrors((current) => ({ ...current, [key]: next.error }));
      },
      onLeave: () => {
        const value = rules.tidy(key, String(form[key] ?? ""));
        setForm((f) => ({ ...f, [key]: value }));
        setErrors((current) => ({ ...current, [key]: rules.check(key, value, context) }));
      },
    };
  };
  /** Tidies the text fields and checks them all. Returns what to save, or nothing when a field needs fixing. */
  const prepare = (): FormState | undefined => {
    if (!rules) return form;
    const next = { ...form };
    for (const key of rules.keys) if (typeof form[key] === "string") next[key] = rules.tidy(key, form[key]);
    const found = formErrors(rules, next, context, creating ? undefined : saved);
    setForm(next);
    setErrors(found);
    return Object.values(found).some(Boolean) ? undefined : next;
  };

  // Suggest a free slug from the title until the editor types their own.
  const title = String(form[titleKey] ?? "");
  useEffect(() => {
    if (!creating || slugTouched || title.trim().length < 2) return;
    const t = setTimeout(() => {
      api<{ slug: string }>(`admin/content/${type}/slug-suggestion`, { query: { title } })
        .then((r) => {
          setForm((f) => (slugTouched ? f : { ...f, slug: r.slug }));
          setErrors((current) => (slugTouched || !current.slug ? current : { ...current, slug: undefined }));
        })
        .catch(() => undefined);
    }, 400);
    return () => clearTimeout(t);
  }, [title, creating, slugTouched, type]);

  const missing = missingRequired(type, form);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["content", type] });
    qc.invalidateQueries({ queryKey: ["content-item", type, id] });
  };

  const saveDays = async () => {
    if (!withDays || days === undefined) return;
    await api(`admin/events/${id}/days`, {
      method: "PUT",
      body: { days: itinerary.filter((d) => d.title.trim()).map((d, i) => ({ dayNumber: i + 1, title: d.title.trim(), description: d.description.trim() || undefined })) },
    });
  };

  const save = useMutation({
    mutationFn: async (data: FormState) => {
      const payload = toPayload(type, data);
      if (creating) return api<Entity>(`admin/content/${type}`, { method: "POST", body: payload });
      await api(`admin/content/${type}/${id}/draft`, { method: "PUT", body: payload });
      await saveDays();
      return undefined;
    },
    // Saving a draft is the last step of editing: close the form and go back to the list.
    onSuccess: () => {
      refresh();
      router.push(`/catalogue/${type}`);
    },
  });
  const publish = useMutation({
    mutationFn: async (data: FormState) => {
      // Publishing applies the saved draft, so save the form and the itinerary first.
      await api(`admin/content/${type}/${id}/draft`, { method: "PUT", body: toPayload(type, data) });
      await saveDays();
      return api(`admin/content/${type}/${id}/publish`, { method: "POST", body: {} });
    },
    onSuccess: refresh,
  });
  const unpublish = useMutation({ mutationFn: () => api(`admin/content/${type}/${id}/unpublish`, { method: "POST", body: {} }), onSuccess: refresh });

  const published = loaded?.entity.status === "PUBLISHED";
  const hasDraft = !!loaded?.draft;
  const heading = creating ? `New ${TYPE_LABEL[type]}` : String(form[titleKey] || loaded?.entity.slug);

  return (
    <div className="space-y-6">
      <BackLink href={`/catalogue/${type}`}>{statusLabel(type)}</BackLink>
      <PageHeader title={heading}>
        {!creating && <Badge tone={published ? "success" : "warning"}>{published ? "Live" : statusLabel(loaded?.entity.status ?? "draft")}</Badge>}
        {!creating && hasDraft && published && <Badge tone="info">Unpublished changes</Badge>}
        {!creating && published && type === "events" && (
          <a href={`${STOREFRONT_URL}/events/${loaded?.entity.slug}`} target="_blank" rel="noreferrer" className="text-sm font-semibold text-primary-ink underline underline-offset-2">
            View on site
          </a>
        )}
      </PageHeader>

      {groups && (
        <div className="flex flex-wrap gap-1 border-b border-border" role="tablist" aria-label="Sections">
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={tab === g}
              onClick={() => setTab(g)}
              className={`-mb-px rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition ${tab === g ? "border-primary text-primary-ink" : "border-transparent text-muted hover:text-foreground"}`}
            >
              {g}
            </button>
          ))}
        </div>
      )}

      <Card className="p-5">
        <form
          className="grid gap-4 sm:grid-cols-2"
          noValidate={checked}
          onSubmit={(e) => {
            e.preventDefault();
            if (save.isPending || inFlight.current) return;
            const data = prepare();
            if (!data) return;
            inFlight.current = true;
            save.mutate(data, { onSettled: () => { inFlight.current = false; } });
          }}
        >
          {FIELDS[type].filter((f) => !groups || (f.group ?? groups[0]) === tab).map((f) => {
            const wide = ["textarea", "richtext", "lines", "text", "image", "gallery", "highlights"].includes(f.kind) && f.key !== "slug" && f.key !== "country" && f.key !== "region";
            if (["image", "gallery", "highlights"].includes(f.kind)) {
              // Media editors hold buttons and inputs of their own, so they must not sit inside a <label>.
              return (
                <section key={f.key} className="space-y-3 border-t border-border pt-5 sm:col-span-2">
                  <div>
                    <h3 className="text-[15px] font-bold text-foreground">{f.label}</h3>
                    {f.hint && <p className="text-xs text-muted">{f.hint}</p>}
                  </div>
                  <FieldInput f={f} value={form[f.key] ?? ""} onChange={set(f.key)} destinations={[]} strict={checked} showErrors={!!errors[f.key]} />
                  {checked && errors[f.key] && <p className="text-xs text-danger" role="alert">{errors[f.key]}</p>}
                </section>
              );
            }
            return (
              <div key={f.key} className={wide ? "sm:col-span-2" : ""}>
                <Field label={f.label} hint={f.hint} required={f.required} error={checked ? errors[f.key] : undefined}>
                  <FieldInput f={f} value={form[f.key] ?? ""} onChange={set(f.key)} destinations={dests.data?.items ?? []} guard={fieldGuard(f.key)} />
                </Field>
              </div>
            );
          })}
          {withDays && tab === "Itinerary" && (
            <div className="space-y-3 sm:col-span-2">
              <p className="text-sm text-muted">The day-by-day plan. It is saved by the Save button below, together with everything else.</p>
              <ol className="space-y-3">
                {itinerary.map((d, i) => (
                  <li key={i} className="space-y-2 rounded-lg border border-border p-3">
                    <div className="flex items-end gap-3">
                      <span className="pb-2 text-sm font-semibold text-primary">Day {i + 1}</span>
                      <div className="flex-1">
                        <Field label="Title">
                          <Input value={d.title} maxLength={160} onChange={(e) => setDays(itinerary.map((x, n) => (n === i ? { ...x, title: e.target.value } : x)))} />
                        </Field>
                      </div>
                      <Button type="button" variant="ghost" className="text-danger" onClick={() => setDays(itinerary.filter((_, n) => n !== i))}>
                        Remove
                      </Button>
                    </div>
                    <Field label="What happens">
                      <Textarea value={d.description} maxLength={4000} className="min-h-16" onChange={(e) => setDays(itinerary.map((x, n) => (n === i ? { ...x, description: e.target.value } : x)))} />
                    </Field>
                  </li>
                ))}
              </ol>
              <Button type="button" variant="secondary" onClick={() => setDays([...itinerary, { title: "", description: "" }])}>
                Add a day
              </Button>
            </div>
          )}

          <div className="space-y-3 sm:col-span-2">
            {missing.length > 0 && <p className="text-xs text-muted">Required: {missing.join(", ")}</p>}
            {(save.error || publish.error || unpublish.error) && <Alert>{errorText(save.error ?? publish.error ?? unpublish.error)}{fieldIssues(save.error ?? publish.error ?? unpublish.error)}</Alert>}
            {publish.isSuccess && <Alert tone="success">Published. The storefront updates within a few minutes.</Alert>}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" loading={save.isPending} disabled={missing.length > 0}>
                {creating ? "Create draft" : "Save draft"}
              </Button>
              {!creating && (
                <Button type="button" variant="secondary" loading={publish.isPending} disabled={missing.length > 0} onClick={async () => {
                  if (publish.isPending || inFlight.current) return;
                  const data = prepare();
                  if (!data || !(await confirmDialog("Publish this to the live site?"))) return;
                  inFlight.current = true;
                  publish.mutate(data, { onSettled: () => { inFlight.current = false; } });
                }}>
                  {published ? "Publish changes" : "Publish"}
                </Button>
              )}
              {!creating && published && (
                <Button type="button" variant="ghost" loading={unpublish.isPending} onClick={async () => (await confirmDialog("Take this off the live site?")) && unpublish.mutate()}>
                  Unpublish
                </Button>
              )}
            </div>
          </div>
        </form>
      </Card>

      {!creating && loaded && type === "packages" && (
        <>
          <Itinerary packageId={id} slug={loaded.entity.slug} published={published} />
          <Departures itemType="PACKAGE" itemId={id} />
        </>
      )}
      {!creating && loaded && type === "events" && tab === "Places" && <EventSeats eventId={id} />}
      {type === "events" && <EventPreview form={form} coverUrl={coverUrl} seatsLeft={seats.data?.available ?? null} />}
      {!creating && loaded && type === "experiences" && <Departures itemType="EXPERIENCE" itemId={id} />}
    </div>
  );
}

/** The API lists which fields it rejected; show them so "Invalid content" is actionable. */
function fieldIssues(e: unknown): string {
  const list = e instanceof ApiError && Array.isArray(e.problem.errors) ? (e.problem.errors as Array<{ path?: string; message?: string }>) : [];
  // Some checks already spell every issue out in the main message; do not repeat those.
  const detail = e instanceof ApiError ? (e.problem.detail ?? "") : "";
  const text = list.filter((i) => i.message && !detail.includes(i.message)).map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join("; ");
  return text ? `: ${text}` : "";
}

export function CatalogueEditor({ type, id }: { type: EditableType; id: string }) {
  const q = useQuery({ queryKey: ["content-item", type, id], enabled: id !== "new", queryFn: () => api<Loaded>(`admin/content/${type}/${id}`) });
  if (id !== "new" && q.isLoading) return <Skeleton className="h-64" />;
  if (id !== "new" && !q.data) return <Alert>{errorText(q.error)}</Alert>;
  // Keyed by id only: the form already holds what was saved, and remounting it on every refetch would
  // discard the "Published" confirmation a moment after it appears. Status flags come from `loaded` and update live.
  return <Form key={id} type={type} id={id} loaded={q.data} />;
}
