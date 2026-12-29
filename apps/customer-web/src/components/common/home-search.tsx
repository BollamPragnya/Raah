"use client";
import { ArrowLeftRight, BedDouble, CalendarDays, Compass, MapPin, Plane, Search, Ship, TreePalm, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { useId, useState, type ComponentType, type ReactNode } from "react";
import { Button, cx } from "@/components/ui/kit";
import { cleanSearchQuery, locationSearchError, sanitiseLocationInput, sanitiseSearchInput, searchQueryError } from "./travel-form-validation";

type TabId = "holidays" | "experiences";
const TABS: Array<{ id: TabId; label: string; icon: ComponentType<{ className?: string }> }> = [
  { id: "holidays", label: "Holidays", icon: TreePalm },
  { id: "experiences", label: "Experiences", icon: Compass },
];

const BUDGETS: Array<[string, string]> = [
  ["", "Any budget"],
  ["25000", "Up to ₹25,000"],
  ["50000", "Up to ₹50,000"],
  ["100000", "Up to ₹1,00,000"],
  ["200000", "Up to ₹2,00,000"],
];

const INPUT = "mt-1 block w-full bg-transparent text-base font-semibold text-foreground placeholder:font-medium placeholder:text-muted/60 focus:outline-none";
const SELECT = "cursor-pointer bg-transparent text-sm font-semibold text-foreground focus:outline-none";

function Cell({ label, icon: Icon, className, children }: { label: string; icon: ComponentType<{ className?: string }>; className?: string; children: ReactNode }) {
  return (
    <label className={cx("relative block rounded-2xl border border-border bg-surface px-4 py-3 transition hover:border-primary/40 focus-within:border-primary focus-within:ring-4 focus-within:ring-sky/15", className)}>
      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
        <Icon className="size-3.5 text-primary" /> {label}
      </span>
      {children}
    </label>
  );
}

function SubmitButton({ children }: { children: ReactNode }) {
  return (
    <Button type="submit" className="min-h-[3.75rem] w-full px-8 text-base sm:col-span-2 lg:col-span-1 lg:w-auto">
      <Search className="size-5" aria-hidden /> {children}
    </Button>
  );
}

function HolidayForm({ type, suggestions }: { type: "package" | "experience"; suggestions: string[] }) {
  const list = useId();
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string>();
  const noun = type === "package" ? "holidays" : "experiences";
  return (
    <form action="/search" className={cx("grid gap-3", type === "package" ? "lg:grid-cols-[1fr_auto]" : "lg:grid-cols-[2fr_1.2fr_auto]")} role="search" noValidate onSubmit={(event) => {
      const cleaned = cleanSearchQuery(query);
      const next = searchQueryError(cleaned);
      setError(next);
      if (next) event.preventDefault();
      else {
        setQuery(cleaned);
        const field = event.currentTarget.elements.namedItem("q");
        if (field instanceof HTMLInputElement) field.value = cleaned;
      }
    }}>
      <input type="hidden" name="type" value={type} />
      <Cell label="Destination or trip" icon={MapPin}>
        <input name="q" list={list} value={query} onChange={(event) => { setQuery(sanitiseSearchInput(event.target.value)); setError(undefined); }} maxLength={200} className={INPUT} placeholder="Try Goa, Kerala backwaters, Rajasthan" autoComplete="off" aria-invalid={!!error} />
        <datalist id={list}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </Cell>
      {type === "experience" && <Cell label="Budget" icon={Wallet}>
        <select name="maxPrice" className={cx(SELECT, "mt-1 block w-full text-base")} defaultValue="">
          {BUDGETS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Cell>}
      <SubmitButton>Search {noun}</SubmitButton>
      {error && <p className="-mt-1 text-xs text-danger lg:col-span-3" role="alert">{error}</p>}
    </form>
  );
}

export function HomeSearch({ destinations }: { destinations: Array<{ name: string; slug: string }> }) {
  const [tab, setTab] = useState<TabId>("holidays");
  const names = destinations.map((d) => d.name);

  return (
    <div className="rounded-3xl border border-white/70 bg-surface shadow-float">
      <div role="tablist" aria-label="What are you looking for?" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-border p-2.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="home-search-panel"
            onClick={() => setTab(t.id)}
            className={cx(
              "flex min-w-0 flex-1 flex-col items-center gap-1 rounded-2xl px-1.5 py-2.5 text-xs font-bold transition-colors sm:flex-none sm:flex-row sm:gap-2 sm:rounded-full sm:px-5 sm:text-sm",
              tab === t.id ? "bg-primary text-primary-fg shadow-[0_8px_16px_-8px_rgb(6_121_171/0.8)]" : "text-muted hover:bg-surface-2 hover:text-foreground",
            )}
          >
            <t.icon className="size-5" />
            {t.label}
          </button>
        ))}
      </div>

      <div id="home-search-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="p-4 sm:p-6">
        {tab === "holidays" && <HolidayForm type="package" suggestions={names} />}
        {tab === "experiences" && <HolidayForm type="experience" suggestions={names} />}

        {destinations.length > 0 && (
          <p className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-muted">Popular:</span>
            {destinations.slice(0, 6).map((d) => (
              <Link key={d.slug} href={`/destinations/${d.slug}`} className="rounded-full border border-border bg-background px-3 py-1 text-[13px] font-semibold text-foreground/80 transition hover:border-primary/40 hover:bg-primary-soft hover:text-primary-ink">
                {d.name}
              </Link>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}
