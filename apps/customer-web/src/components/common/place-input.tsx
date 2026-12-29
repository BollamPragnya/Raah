"use client";
import { useEffect, useId, useState } from "react";
import { api } from "@/lib/api";
import { sanitiseLocationInput } from "./travel-form-validation";

interface HotelPlace {
  name: string;
  country?: string;
}

/**
 * Hotel destination picker: suggestions (cities / areas, not airports) come from
 * the hotel supplier as the user types. Typed text is accepted as-is too.
 */
export function PlaceInput({ value, onCode, className, ariaLabel }: { value: string; onCode: (name: string) => void; className?: string; ariaLabel?: string }) {
  const listId = useId();
  const [text, setText] = useState(value);
  const [items, setItems] = useState<HotelPlace[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState(value);

  useEffect(() => {
    const q = text.trim();
    if (!open || q.length < 2 || q === picked) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- discard stale suggestions when closed or picked
      setItems([]);
      return;
    }
    let live = true;
    setLoading(true);
    const t = setTimeout(() => {
      api<HotelPlace[]>("hotels/places/suggest", { query: { q } })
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
  }, [text, open, picked]);

  const pick = (p: HotelPlace) => {
    setText(p.name);
    setPicked(p.name);
    onCode(p.name);
    setOpen(false);
  };

  return (
    <div className="relative">
      <input
        className={className}
        value={text}
        required
        maxLength={80}
        autoComplete="off"
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-label={ariaLabel}
        placeholder="City or area"
        onChange={(e) => {
          const next = sanitiseLocationInput(e.target.value).slice(0, 80);
          setText(next);
          onCode(next.trim());
          setOpen(true);
        }}
        onFocus={(e) => {
          e.currentTarget.select();
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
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
      {open && (loading || items.length > 0) && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-xl border border-border bg-surface py-1 shadow-card">
          {items.map((p, i) => (
            <li key={`${p.name}-${p.country}`} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)} className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${i === active ? "bg-primary-soft" : ""}`}>
                <span className="truncate font-semibold">{p.name}</span>
                {p.country && <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-bold">{p.country}</span>}
              </button>
            </li>
          ))}
          {loading && items.length === 0 && <li className="px-3 py-2 text-sm text-muted">Searching…</li>}
        </ul>
      )}
    </div>
  );
}
