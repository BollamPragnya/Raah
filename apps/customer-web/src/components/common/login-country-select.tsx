"use client";

import { ChevronDown, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import flags from "react-phone-number-input/flags";
import type { Country } from "react-phone-number-input";
import { cx } from "@/components/ui/kit";
import { countryName, countryOptions } from "@/lib/countries";
import { sanitiseCountrySearch } from "./callback-validation";
import { loginCallingCode } from "./login-phone";

const OPTIONS = countryOptions().map((option) => ({ ...option, dial: loginCallingCode(option.code) }));

/** Digits look up calling codes; words look up the ISO code and the name. Closest matches first, so Enter takes the likely one. */
export function filterLoginCountries(query: string): typeof OPTIONS {
  const q = query.trim().toLowerCase().replace(/^\+/u, "");
  if (!q) return OPTIONS;
  const rank = (option: (typeof OPTIONS)[number]): number => {
    const name = option.name.toLowerCase();
    if (/^\d+$/u.test(q)) return option.dial === `+${q}` ? 0 : option.dial?.startsWith(`+${q}`) ? 1 : -1;
    if (option.code.toLowerCase() === q) return 0;
    if (name.startsWith(q)) return 1;
    return name.includes(q) ? 2 : -1;
  };
  return OPTIONS.map((option) => ({ option, score: rank(option) })).filter(({ score }) => score >= 0).sort((a, b) => a.score - b.score).map(({ option }) => option);
}

function Flag({ code, className }: { code: string; className: string }) {
  const CountryFlag = flags[code as Country];
  return <span className={cx("shrink-0 overflow-hidden rounded-sm", className)} aria-hidden>{CountryFlag && <CountryFlag title="" />}</span>;
}

/** The flag and calling code inside the login's mobile field, opening a searchable list of every country. */
export function LoginCountrySelect({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const shown = useMemo(() => filterLoginCountries(query), [query]);

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const toggle = () => {
    setQuery("");
    setActive(Math.max(0, OPTIONS.findIndex((option) => option.code === value)));
    setOpen((current) => !current);
  };
  const pick = (code: string) => {
    setOpen(false);
    onChange(code);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (shown.length) setActive((current) => (current + (event.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    } else if (event.key === "Enter" && shown[active]) {
      event.preventDefault();
      pick(shown[active].code);
    }
  };
  const dial = loginCallingCode(value);

  return (
    <div ref={root} className="self-stretch">
      <button
        ref={trigger}
        type="button"
        aria-label={`Country calling code: ${countryName(value)}${dial ? ` ${dial}` : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
        className="flex h-full items-center gap-1.5 rounded-l-xl border-r border-border px-3 text-sm text-foreground transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Flag code={value} className="w-5" />
        <span data-testid="calling-code" className="font-semibold">{dial}</span>
        <ChevronDown size={14} className={cx("shrink-0 text-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div onKeyDown={onKeyDown} className="absolute inset-x-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-border bg-surface shadow-card">
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search size={15} className="shrink-0 text-muted" aria-hidden />
            <input
              ref={search}
              value={query}
              onChange={(event) => {
                setQuery(sanitiseCountrySearch(event.target.value));
                setActive(0);
              }}
              placeholder="Search India, IN or +91"
              aria-label="Search countries"
              role="combobox"
              aria-controls={listId}
              aria-expanded="true"
              aria-activedescendant={shown[active] ? `${listId}-${shown[active].code}` : undefined}
              autoComplete="off"
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70"
            />
          </div>
          <ul ref={list} id={listId} role="listbox" aria-label="Countries" className="max-h-[min(12rem,40vh)] overflow-y-auto overscroll-contain py-1">
            {shown.map((option, index) => (
              <li
                key={option.code}
                id={`${listId}-${option.code}`}
                role="option"
                aria-selected={option.code === value}
                onClick={() => pick(option.code)}
                onPointerEnter={() => setActive(index)}
                className={cx("flex cursor-pointer items-start gap-2.5 px-3 py-2 text-left text-sm", index === active && "bg-primary-soft", option.code === value && "font-semibold")}
              >
                <Flag code={option.code} className="mt-0.5 w-5" />
                <span className="min-w-0 flex-1 break-words leading-5">{option.name}</span>
                <span className="shrink-0 pt-0.5 text-xs font-semibold text-muted">{option.code}</span>
                <span className="w-10 shrink-0 pt-0.5 text-right text-primary-ink">{option.dial}</span>
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-3 text-sm text-muted">No country matches that search.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
