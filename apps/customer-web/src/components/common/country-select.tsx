"use client";
import { countryOptions } from "@/lib/countries";

const COUNTRY_OPTIONS = countryOptions();

/** ISO country picker. The value is an alpha-2 code, which is what the API stores (K20). */
export function CountrySelect({ value, onChange, id, className }: { value: string; onChange: (code: string) => void; id?: string; className?: string }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="country" className={className ?? "w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm"}>
      {COUNTRY_OPTIONS.map((o) => (
        <option key={o.code} value={o.code}>
          {o.name}
        </option>
      ))}
    </select>
  );
}
