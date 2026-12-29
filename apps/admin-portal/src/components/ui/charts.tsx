"use client";
import { Table2, ChartColumn } from "lucide-react";
import { useState } from "react";
import { cx } from "@/components/ui/kit";

export interface BarDatum {
  key: string;
  /** Full label for the tooltip and the table. */
  label: string;
  /** Short label for the x axis. */
  short: string;
  value: number;
  /** Optional second line in the tooltip, e.g. "3 bookings". */
  detail?: string;
}

/** Round a maximum up to a clean axis end (1, 2, 2.5, 5 or 10 times a power of ten). */
function niceMax(max: number): number {
  const pow = 10 ** Math.floor(Math.log10(Math.max(1, max)));
  const n = max / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

const TICKS = 4;

/**
 * One-series column chart: thin bars with a rounded top, hairline grid, a tooltip on hover and keyboard focus,
 * and a table view so every value is reachable without hovering.
 */
export function BarChart({ data, formatValue, formatTick, ariaLabel, valueHeader = "Value", busy }: { data: BarDatum[]; formatValue: (n: number) => string; formatTick: (n: number) => string; ariaLabel: string; valueHeader?: string; busy?: boolean }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const top = niceMax(Math.max(1, ...data.map((d) => d.value)));
  const mid = Math.floor(data.length / 2);
  const showTick = (i: number) => i === 0 || i === data.length - 1 || (data.length > 8 && i === mid);

  return (
    <div className={cx("transition-opacity", busy && "opacity-60")}>
      <div className="mb-3 flex justify-end">
        <div role="group" aria-label="Chart view" className="flex gap-0.5 rounded-full border border-border bg-surface p-0.5 text-xs font-semibold">
          {(
            [
              ["chart", "Chart", ChartColumn],
              ["table", "Table", Table2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={cx("flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors", view === id ? "bg-primary-soft text-primary-ink" : "text-muted hover:text-foreground")}>
              <Icon className="size-3.5" aria-hidden /> {label}
            </button>
          ))}
        </div>
      </div>

      {view === "table" ? (
        <div className="max-h-64 overflow-y-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-surface-2 text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2 font-bold">Day</th>
                <th className="px-4 py-2 text-right font-bold">{valueHeader}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {data.map((d) => (
                <tr key={d.key}>
                  <td className="px-4 py-2">{d.label}</td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatValue(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-3">
          <div className="relative h-52 w-12 shrink-0 text-right text-[11px] tabular-nums text-muted" aria-hidden>
            {Array.from({ length: TICKS + 1 }, (_, i) => (
              <span key={i} className="absolute right-0 -translate-y-1/2" style={{ bottom: `${(i / TICKS) * 100}%` }}>
                {formatTick((top * i) / TICKS)}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative h-52">
              {Array.from({ length: TICKS + 1 }, (_, i) => (
                <div key={i} className="absolute inset-x-0 border-t border-border/80" style={{ bottom: `${(i / TICKS) * 100}%` }} aria-hidden />
              ))}
              <div role="list" aria-label={ariaLabel} className="absolute inset-0 flex items-end">
                {data.map((d, i) => {
                  const side = i < 3 ? "left-0" : i > data.length - 4 ? "right-0" : "left-1/2 -translate-x-1/2";
                  return (
                    <div key={d.key} role="listitem" tabIndex={0} aria-label={`${d.label}: ${formatValue(d.value)}`} className="group flex h-full min-w-0 flex-1 items-end justify-center px-px outline-none">
                      <div className="relative w-full max-w-6" style={{ height: `${Math.max(1.5, (d.value / top) * 100)}%` }}>
                        <div className="h-full rounded-t-[4px] bg-primary transition-colors group-hover:bg-sky group-focus-visible:bg-sky group-focus-visible:ring-2 group-focus-visible:ring-ring" />
                        <div className={cx("pointer-events-none absolute bottom-full z-10 mb-2 hidden whitespace-nowrap rounded-xl border border-border bg-surface px-3 py-2 text-left shadow-lift group-hover:block group-focus-visible:block", side)}>
                          <p className="text-sm font-extrabold text-foreground">{formatValue(d.value)}</p>
                          <p className="text-xs text-muted">{d.label}</p>
                          {d.detail && <p className="text-xs text-muted">{d.detail}</p>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="relative mt-2 flex h-4 text-[11px] text-muted" aria-hidden>
              {data.map((d, i) => (
                <span key={d.key} className="relative min-w-0 flex-1">
                  {showTick(i) && <span className={cx("absolute top-0 whitespace-nowrap", i === 0 ? "left-0" : i === data.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2")}>{d.short}</span>}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
