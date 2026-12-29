"use client";

import { ChevronDown, Search } from "lucide-react";
import { createContext, forwardRef, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ClipboardEvent, InputHTMLAttributes } from "react";
import PhoneInput, { getCountryCallingCode, isPossiblePhoneNumber, parsePhoneNumber } from "react-phone-number-input/max";
import flags from "react-phone-number-input/flags";
import type { Country, Value } from "react-phone-number-input";
import { cx } from "@/components/ui/kit";
import { limitPhoneInput, normalisePastedPhone, sanitiseCountrySearch } from "./callback-validation";

type CountryOption = { value?: Country; label: string; divider?: boolean };

const PhoneCountry = createContext<Country>("IN");

/** Rewrites over-long entry before the library formats it; other text is left alone so the caret stays put. */
const LimitedPhoneField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function LimitedPhoneField({ onChange, ...props }, ref) {
  const country = useContext(PhoneCountry);
  return (
    <input
      {...props}
      ref={ref}
      onChange={(event) => {
        const limited = limitPhoneInput(event.target.value, country);
        if (limited.replace(/\D/gu, "") !== event.target.value.replace(/\D/gu, "")) event.target.value = limited;
        onChange?.(event);
      }}
    />
  );
});

function SearchableCountrySelect({
  value,
  options,
  onChange,
  disabled,
  readOnly,
  "aria-label": ariaLabel,
  dropdownAlign = "left",
}: {
  value?: Country;
  options: CountryOption[];
  onChange: (country?: Country) => void;
  disabled?: boolean;
  readOnly?: boolean;
  "aria-label"?: string;
  dropdownAlign?: "left" | "right";
}) {
  const root = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const countries = useMemo(() => options.filter((option): option is CountryOption & { value: Country } => !!option.value && !option.divider), [options]);
  const selected = countries.find((option) => option.value === value) ?? countries.find((option) => option.value === "IN");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\+/, "");
    if (!q) return countries;
    return countries.filter((option) => {
      const code = option.value.toLowerCase();
      const dial = getCountryCallingCode(option.value);
      return option.label.toLowerCase().includes(q) || code.includes(q) || dial.includes(q);
    });
  }, [countries, query]);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const pick = (country: Country) => {
    onChange(country);
    setQuery("");
    setOpen(false);
  };
  const SelectedFlag = selected ? flags[selected.value] : undefined;

  return (
    <div ref={root} className="relative self-stretch">
      <button
        type="button"
        disabled={disabled || readOnly}
        aria-label={ariaLabel ?? "Choose country calling code"}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
        className="flex h-full min-w-[6.5rem] items-center gap-2 border-r border-border px-3 text-sm text-foreground hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
      >
        <span className="w-5 shrink-0 overflow-hidden rounded-sm" aria-hidden>{SelectedFlag && <SelectedFlag title={selected?.label ?? ""} />}</span>
        <span className="font-semibold">+{selected ? getCountryCallingCode(selected.value) : "91"}</span>
        <ChevronDown size={14} className="ml-auto shrink-0 text-muted" aria-hidden />
      </button>
      {open && (
        <div className={cx("absolute top-full z-40 mt-1 w-[min(22rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface shadow-card", dropdownAlign === "right" ? "right-0" : "left-0")}>
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search size={15} className="shrink-0 text-muted" aria-hidden />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(sanitiseCountrySearch(event.target.value))}
              onKeyDown={(event) => {
                if (event.key === "Escape") setOpen(false);
                if (event.key === "Enter" && shown[0]) {
                  event.preventDefault();
                  pick(shown[0].value);
                }
              }}
              placeholder="Search India, IN or +91"
              aria-label="Search countries"
              role="combobox"
              aria-controls={listId}
              aria-expanded="true"
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70"
            />
          </div>
          <ul id={listId} role="listbox" className="max-h-[min(16rem,45vh)] overflow-y-auto overscroll-contain py-1">
            {shown.map((option) => {
              const Flag = flags[option.value];
              const active = option.value === value;
              return (
                <li key={option.value} role="option" aria-selected={active}>
                  <button
                    type="button"
                    onClick={() => pick(option.value)}
                    className={cx("flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-primary-soft", active && "bg-primary-soft font-semibold")}
                  >
                    <span className="mt-0.5 w-6 shrink-0 overflow-hidden rounded-sm" aria-hidden>{Flag && <Flag title={option.label} />}</span>
                    <span className="min-w-0 flex-1 whitespace-normal break-words leading-5">{option.label}</span>
                    <span className="shrink-0 pt-0.5 text-xs font-semibold text-muted">{option.value}</span>
                    <span className="w-10 shrink-0 pt-0.5 text-right text-sm text-primary-ink">+{getCountryCallingCode(option.value)}</span>
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-3 py-3 text-sm text-muted">No country matches that search.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

export function CallbackPhoneInput({ value, onChange, onBlur, invalid, compact = false, dropdownAlign = "left" }: { value?: Value; onChange: (value?: Value) => void; onBlur?: () => void; invalid?: boolean; compact?: boolean; dropdownAlign?: "left" | "right" }) {
  const [country, setCountry] = useState<Country>(() => parsePhoneNumber(value ?? "")?.country ?? "IN");
  const effectiveCountry = (value ? parsePhoneNumber(value)?.country : undefined) ?? country;

  return (
    <PhoneCountry.Provider value={effectiveCountry}>
    <PhoneInput
      value={value}
      onChange={onChange}
      defaultCountry="IN"
      onCountryChange={(next) => setCountry(next ?? "IN")}
      countrySelectComponent={SearchableCountrySelect}
      countrySelectProps={{ dropdownAlign }}
      inputComponent={LimitedPhoneField}
      flags={flags}
      limitMaxLength
      smartCaret={false}
      autoComplete="tel"
      onBlur={onBlur}
      onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = normalisePastedPhone(event.clipboardData.getData("text"), effectiveCountry);
        // Anything incomplete or too long takes the normal typing path, where the country's length limit applies.
        if (pasted && isPossiblePhoneNumber(pasted)) {
          event.preventDefault();
          onChange(pasted);
          const parsed = parsePhoneNumber(pasted);
          if (parsed?.country) setCountry(parsed.country);
        }
      }}
      numberInputProps={{ inputMode: "tel", "aria-required": true, "aria-invalid": invalid || undefined, placeholder: "98765 43210", className: cx("min-w-0 flex-1 bg-transparent text-sm outline-none", compact ? "px-3 py-2" : "px-3.5 py-3") }}
      className={cx(
        "flex min-w-0 w-full overflow-visible border bg-surface text-sm transition hover:border-primary/40 focus-within:border-primary focus-within:ring-4 focus-within:ring-sky/15",
        compact ? "min-h-10 rounded-lg" : "min-h-[46px] rounded-xl",
        invalid ? "border-danger" : "border-border",
      )}
    />
    </PhoneCountry.Provider>
  );
}
