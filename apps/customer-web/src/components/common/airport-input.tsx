"use client";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api";
import { sanitiseLocationInput } from "./travel-form-validation";

export interface Place {
  code: string;
  name: string;
  city?: string;
  country?: string;
  type: "airport" | "city";
}

const IATA = /^[A-Z]{3}$/;
/** Two lines for a chosen place: the city first, then the code and airport name (or "All airports"). Missing parts are left out. */
export function placeLines(p: Place): { primary: string; secondary: string } {
  const primary = (p.type === "city" ? p.name : p.city || p.name) || p.code;
  const secondary = [p.code, p.type === "city" ? "All airports" : p.city && p.name !== primary ? p.name : ""].filter(Boolean).join(" · ");
  return { primary, secondary };
}
const label = (p: Place) => (p.type === "city" ? `${p.name} (all airports)` : p.name);

/**
 * Worldwide airport picker: nothing is preloaded, suggestions are fetched from
 * the API as the user types. The IATA code is what the form submits (`name`).
 */
export function AirportInput({
  name,
  value,
  onCode,
  className,
  placeholder,
  ariaLabel,
  requireSelection = false,
  place,
  onPlace,
}: {
  name?: string;
  value: string;
  onCode: (code: string) => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  requireSelection?: boolean;
  /** Stacked display: when given, a chosen place shows as its city name here, and the parent shows the code and airport below. */
  place?: Place | null;
  onPlace?: (place: Place | null) => void;
}) {
  const stacked = !!onPlace;
  const listId = useId();
  const box = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(() => (onPlace && place && place.code === value ? placeLines(place).primary : value));
  const [items, setItems] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selectedCode, setSelectedCode] = useState(() => IATA.test(value) ? value : "");

  // The parent can change the code (e.g. the swap button): follow it unless it is what we just emitted.
  useEffect(() => {
    if (stacked) {
      if (IATA.test(value) && value !== selectedCode) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize controlled swaps/initial query codes
        setText(place?.code === value ? placeLines(place).primary : value);
        setSelectedCode(value);
      } else if (!value && selectedCode) {
        setText("");
        setSelectedCode("");
      }
      return;
    }
    if (IATA.test(value) && !text.toUpperCase().includes(`(${value})`) && text.toUpperCase() !== value) {
      setText(value);
      setSelectedCode(value);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (!stacked || !IATA.test(value) || place?.code === value) return;
    let live = true;
    api<Place[]>("places/suggest", { query: { q: value } })
      .then((r) => {
        const match = r.find((p) => p.code === value);
        if (!live || !match) return;
        onPlace?.(match);
        setText(placeLines(match).primary);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, place?.code]);

  useEffect(() => {
    const q = text.trim();
    if (!open || q.length < 2 || (!stacked && /\)$/.test(q)) || (stacked && !!selectedCode)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- discard stale suggestions when the picker closes
      setItems([]);
      return;
    }
    let live = true;
    setLoading(true);
    const t = setTimeout(() => {
      api<Place[]>("places/suggest", { query: { q } })
        .then((r) => {
          if (!live) return;
          setItems(r.slice(0, 8));
          setActive(0);
        })
        .catch(() => live && setItems([]))
        .finally(() => live && setLoading(false));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, open, selectedCode, stacked]);

  const pick = (p: Place) => {
    setText(stacked ? placeLines(p).primary : `${p.city && p.type === "airport" ? `${p.city} · ` : ""}${label(p)} (${p.code})`);
    onPlace?.(p);
    setSelectedCode(p.code);
    onCode(p.code);
    setOpen(false);
  };

  // Some forms require a real suggestion pick; other callers retain bare IATA-code support.
  const typedCode = IATA.test(text.trim().toUpperCase()) ? text.trim().toUpperCase() : /\(([A-Z]{3})\)$/.exec(text)?.[1] ?? "";
  const code = requireSelection ? selectedCode : typedCode;
  useEffect(() => {
    box.current?.setCustomValidity(code ? "" : "Pick an airport from the list");
    if (code !== value) onCode(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  return (
    <div className="relative">
      <input
        ref={box}
        className={className}
        value={text}
        required
        autoComplete="off"
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-label={ariaLabel}
        placeholder={placeholder ?? "City or airport"}
        onChange={(e) => {
          setText(sanitiseLocationInput(e.target.value));
          setSelectedCode("");
          setOpen(true);
        }}
        onFocus={(e) => {
          e.currentTarget.select();
          setOpen(true);
        }}
        onBlur={() => {
          // Leaving the box without choosing takes the top match instead of leaving it invalid.
          setTimeout(() => {
            setOpen(false);
            if (!code && items[0]) pick(items[0]);
          }, 150);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && items[active]) {
            e.preventDefault();
            pick(items[active]!);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {name && <input type="hidden" name={name} value={code} />}
      {open && (loading || items.length > 0 || text.trim().length >= 2) && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-xl border border-border bg-surface py-1 shadow-card">
          {items.map((p, i) => (
            <li key={`${p.type}-${p.code}`} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)} className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${i === active ? "bg-primary-soft" : ""}`}>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{label(p)}</span>
                  <span className="block truncate text-xs text-muted">{[p.city, p.country].filter(Boolean).join(", ")}</span>
                </span>
                <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-bold">{p.code}</span>
              </button>
            </li>
          ))}
          {!loading && items.length === 0 && <li className="px-3 py-2 text-sm text-muted">No airports found</li>}
          {loading && items.length === 0 && <li className="px-3 py-2 text-sm text-muted">Searching…</li>}
        </ul>
      )}
    </div>
  );
}
