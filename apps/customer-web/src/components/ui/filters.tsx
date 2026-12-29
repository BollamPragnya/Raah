import { Filter } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/kit";

/** Two-column results layout: filter sidebar on the left, results on the right (stacked on small screens). */
export function ResultsLayout({
  sidebar,
  children,
}: {
  sidebar: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-[17rem_1fr] lg:items-start">
      {sidebar}
      <div className="min-w-0 space-y-4">{children}</div>
    </div>
  );
}

export function FilterPanel({
  title,
  onReset,
  children,
}: {
  title: string;
  onReset: () => void;
  children: ReactNode;
}) {
  return (
    <Card className="space-y-5 p-5 lg:sticky lg:top-24">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 font-bold">
          <Filter className="size-4 text-primary" aria-hidden /> {title}
        </p>
        <button
          type="button"
          onClick={onReset}
          className="text-sm font-semibold text-primary-ink hover:underline"
        >
          Reset
        </button>
      </div>
      {children}
    </Card>
  );
}

export function FilterGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="space-y-2.5 border-t border-border pt-4">
      <legend className="mb-1 float-left w-full text-sm font-bold">
        {title}
      </legend>
      <div className="clear-both space-y-2.5">{children}</div>
    </fieldset>
  );
}

export function FilterCheck({
  label,
  checked,
  onChange,
  trailing,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  trailing?: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 accent-primary"
      />
      <span className="flex flex-1 items-center gap-1.5">{label}</span>
      {trailing && <span className="text-xs text-muted">{trailing}</span>}
    </label>
  );
}

/** Single-handle "up to" slider between the cheapest and dearest result. */
export function PriceFilter({
  title,
  min,
  max,
  value,
  onChange,
  format,
}: {
  title: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
}) {
  const disabled = max <= min;
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold">{title}</p>
      <input
        type="range"
        aria-label={title}
        min={min}
        max={max}
        step={1}
        value={Math.min(Math.max(value, min), max)}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-primary"
      />
      <div className="flex justify-between text-xs text-muted">
        <span>{format(min)}</span>
        <span className="font-semibold text-foreground">
          Up to {format(Math.min(Math.max(value, min), max))}
        </span>
      </div>
    </div>
  );
}
