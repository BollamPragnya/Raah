"use client";
import { ArrowRight, Compass, MapPin, Search, Ticket, TreePalm, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ComponentType } from "react";
import Image from "next/image";
import { cx } from "@/components/ui/kit";
import { api } from "@/lib/api";
import type { DestinationSummary } from "@/types/api";
import { cleanSearchQuery, sanitiseSearchInput, searchQueryError } from "@/components/common/travel-form-validation";

interface Suggestion {
  text: string;
  type: "package" | "experience" | "destination";
  slug: string;
}

const featured = ["maldives", "kerala", "switzerland", "dubai", "goa", "singapore", "thailand"];

const PATH: Record<Suggestion["type"], string> = { package: "/packages", experience: "/experiences", destination: "/destinations" };
const LABEL: Record<Suggestion["type"], string> = { package: "Holiday", experience: "Experience", destination: "Destination" };
const BROWSE: Array<{ href: string; label: string; icon: ComponentType<{ className?: string }> }> = [
  { href: "/search?type=package", label: "Trip finder", icon: TreePalm },
  { href: "/events", label: "Live events", icon: Ticket },
  { href: "/search?type=experience", label: "Activities", icon: Compass },
];
const ICON: Record<Suggestion["type"], ComponentType<{ className?: string }>> = { package: TreePalm, experience: Compass, destination: MapPin };

/**
 * Search from any page: a button in the header (or the "/" key) opens a search box with suggestions as you type.
 * Up / down choose a suggestion, Enter opens it (or shows all results), Escape closes.
 */
export function HeaderSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Places to suggest before anything is typed (loaded the first time search opens).
  const places = useQuery({ queryKey: ["destinations"], enabled: open, staleTime: 300_000, queryFn: () => api<DestinationSummary[]>("destinations") });

  const destinations = places.data ?? [];
  const picks = featured.flatMap(slug => destinations.filter(d => d.slug === slug)).slice(0, 6);

  // "/" opens search from anywhere (not while typing in a field, and not as part of a browser shortcut).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // AltGr reports as Ctrl+Alt on Windows, and some keyboard layouts type "/" with it.
      const shortcut = e.metaKey || ((e.ctrlKey || e.altKey) && !e.getModifierState("AltGraph"));
      if (e.key !== "/" || shortcut || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || t.closest?.("[contenteditable='true']") || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      // The navbar mounts one of these per breakpoint; only the one on screen answers.
      if (trigger.current?.checkVisibility?.() === false) return;
      e.preventDefault();
      if (open) input.current?.focus();
      else setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Suggestions, a moment after typing stops.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2 || searchQueryError(term)) return;
    let live = true;
    const t = setTimeout(() => {
      api<Suggestion[]>("search/suggest", { query: { q: term } })
        .then((r) => live && (setItems(r.filter((s) => s.type in PATH)), setActive(-1)))
        .catch(() => live && setItems([]));
    }, 180);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  // Fewer than two letters: no suggestions (older ones are hidden, not refetched).
  const shown = q.trim().length >= 2 && !searchQueryError(q) ? items : [];

  const close = () => {
    setOpen(false);
    setQ("");
    setItems([]);
    setActive(-1);
    setError(undefined);
  };
  const go = (href: string) => {
    close();
    router.push(href);
  };
  const submit = () => {
    const cleaned = cleanSearchQuery(q);
    const next = searchQueryError(cleaned);
    setError(next);
    if (next) return;
    const pick = shown[active];
    if (pick) go(`${PATH[pick.type]}/${pick.slug}`);
    else {
      setQ(cleaned);
      go(`/search?q=${encodeURIComponent(cleaned)}`);
    }
  };
  const allResults = () => {
    const cleaned = cleanSearchQuery(q);
    const next = searchQueryError(cleaned);
    setError(next);
    if (!next) go(`/search?q=${encodeURIComponent(cleaned)}`);
  };

  return (
    <>
      <button ref={trigger} type="button" aria-label="Search (press /)" title="Search (press /)" onClick={() => setOpen(true)} className="flex size-10 items-center justify-center rounded-full text-[var(--ink)]/75 ring-1 ring-[var(--ink)]/10 transition hover:text-[var(--ink)] hover:ring-[var(--brass)]/60">
        <Search className="size-5" aria-hidden />
        <span className="flight-search-text hidden">Search trips</span>
        <kbd className="flight-search-text hidden" aria-hidden>/</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-[90] overflow-y-auto overscroll-contain bg-slate-950/45 px-3 py-4 backdrop-blur-sm sm:py-[9vh]" onClick={close}>
          <div role="dialog" aria-modal="true" aria-label="Search" className="mx-auto w-full max-w-[44rem] overflow-hidden rounded-3xl bg-surface p-4 text-left text-foreground shadow-2xl sm:p-6" onClick={(e) => e.stopPropagation()}>
            <form
              role="search"
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 rounded-2xl border border-border bg-surface-2 pl-4 pr-2 transition focus-within:border-primary/50 focus-within:bg-surface focus-within:ring-4 focus-within:ring-primary/10 sm:gap-x-3"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <Search className="size-5 shrink-0 text-primary" aria-hidden />
              <input
                ref={input}
                value={q}
                onChange={(e) => { setQ(sanitiseSearchInput(e.target.value)); setItems([]); setActive(-1); setError(undefined); }}
                maxLength={200}
                onKeyDown={(e) => {
                  if (e.key === "/") {
                    e.preventDefault();
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((a) => Math.min(shown.length - 1, a + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActive((a) => Math.max(-1, a - 1));
                  }
                }}
                placeholder="Where do you want to go?"
                aria-label="Search holidays, experiences and places"
                aria-autocomplete="list"
                aria-controls="header-search-results"
                aria-activedescendant={active >= 0 ? `hs-${active}` : undefined}
                className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted"
                aria-invalid={!!error}
              />
              <button type="button" aria-label="Close search" onClick={close} className="grid size-9 place-items-center rounded-full bg-surface-2 text-muted hover:bg-primary-soft hover:text-primary">
                <X className="size-5" aria-hidden />
              </button>
              {error && <p className="col-span-3 pb-2 text-xs text-danger" role="alert">{error}</p>}
            </form>
            <ul id="header-search-results" role="listbox" className={cx("max-h-[55dvh] overflow-y-auto", q.trim().length >= 2 ? "py-2" : "pt-2")}>
              {shown.map((s, i) => {
                const Icon = ICON[s.type];
                return (
                  <li key={`${s.type}-${s.slug}`} id={`hs-${i}`} role="option" aria-selected={i === active}>
                    <button type="button" onMouseEnter={() => setActive(i)} onClick={() => go(`${PATH[s.type]}/${s.slug}`)} className={cx("flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left", i === active && "bg-primary-soft")}>
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-primary">
                        <Icon className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium">{s.text}</span>
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted">{LABEL[s.type]}</span>
                    </button>
                  </li>
                );
              })}
              {q.trim().length >= 2 && (
                <li role="option" aria-selected={false}>
                  <button type="button" onClick={allResults} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-primary hover:bg-surface-2">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft">
                      <Search className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 truncate font-semibold">See all results for &ldquo;{q.trim()}&rdquo;</span>
                    <ArrowRight className="size-4" aria-hidden />
                  </button>
                </li>
              )}
            </ul>
            {q.trim().length < 2 && (
              <div className="space-y-5 pt-3">
                {destinations.length > 0 && (
                  <section aria-label="Featured destinations">
                    <h2 className="mb-3 text-lg font-bold tracking-tight text-foreground">Explore destinations</h2>
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {(picks.length ? picks : destinations.slice(0, 6)).map((d) => (
                        <li key={d.id}>
                          <button type="button" onClick={() => go(`/destinations/${d.slug}`)}
                            className="group relative flex min-h-24 w-full items-end overflow-hidden rounded-2xl bg-surface-2 p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-h-32 sm:p-4">
                            {featured.includes(d.slug) ? (
                              <>
                                <Image src={`/images/holiday-banners/${d.slug}.webp`} alt="" fill unoptimized className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105" />
                                <span aria-hidden className="absolute inset-0 bg-linear-to-t from-slate-950/85 via-slate-950/20 to-transparent" />
                                <span className="relative font-bold text-white">{d.name}</span>
                              </>
                            ) : (
                              <span className="flex items-center gap-2 text-sm font-semibold"><MapPin className="size-4 shrink-0 text-primary" />{d.name}</span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <nav aria-label="Browse trips">
                  <ul className="flex flex-wrap gap-2 border-t border-border pt-4">
                    {BROWSE.map((b) => (
                      <li key={b.href}>
                        <button type="button" onClick={() => go(b.href)} className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-2.5 text-sm font-semibold text-primary-ink transition hover:bg-primary hover:text-white">
                          <b.icon className="size-4" aria-hidden />
                          {b.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </nav>
                <p className="hidden text-center text-xs text-muted sm:block">
                  Press <kbd className="rounded border border-border bg-surface-2 px-1.5 py-0.5">/</kbd> on any page to search.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
