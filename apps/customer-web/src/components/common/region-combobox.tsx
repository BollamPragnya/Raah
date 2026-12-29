"use client";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { sanitiseLocationInput } from "./travel-form-validation";

/**
 * Searchable single-select: type to filter the list, or open it and pick. Submits the chosen option's value
 * under `name` (hidden input), so it drops into a plain GET form in place of a <select>.
 */
export function RegionCombobox({
  name,
  options,
  defaultValue = "",
  placeholder = "Choose a destination",
  required,
  className,
  emptyText = "No destination matches",
  onChange,
}: {
  name: string;
  options: Array<[value: string, label: string]>;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  className?: string;
  emptyText?: string;
  /** Called with the picked value, or "" once the user edits the text and nothing is picked. */
  onChange?: (value: string) => void;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const initial = options.find(([v]) => v === defaultValue);
  const [value, setValue] = useState(initial?.[0] ?? "");
  const [text, setText] = useState(initial?.[1] ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Show the full list until the user types something that is not the current pick.
  const [filtering, setFiltering] = useState(false);

  const items = useMemo(() => {
    const q = text.trim().toLowerCase();
    return filtering && q ? options.filter(([, l]) => l.toLowerCase().includes(q)) : options;
  }, [options, text, filtering]);

  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !value ? "Choose a destination from the list" : "");
  }, [required, value]);

  const pick = ([v, l]: [string, string]) => {
    setValue(v);
    setText(l);
    setFiltering(false);
    setOpen(false);
    onChange?.(v);
  };

  return (
    <div className="relative">
      <input type="hidden" name={name} value={value} />
      <input
        ref={inputRef}
        className={className}
        value={text}
        required={required}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        placeholder={placeholder}
        onChange={(e) => {
          setText(sanitiseLocationInput(e.target.value));
          setValue("");
          onChange?.("");
          setFiltering(true);
          setActive(0);
          setOpen(true);
        }}
        onFocus={(e) => {
          e.currentTarget.select();
          setOpen(true);
        }}
        onBlur={() =>
          setTimeout(() => {
            setOpen(false);
            // Typed text that matches exactly one option is accepted without needing a click.
            if (!value) {
              const hit = options.filter(([, l]) => l.toLowerCase() === text.trim().toLowerCase());
              if (hit.length === 1) pick(hit[0]!);
            }
          }, 150)
        }
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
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
      <button
        type="button"
        tabIndex={-1}
        aria-label="Show destinations"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setFiltering(false);
          setOpen((o) => !o);
          inputRef.current?.focus();
        }}
        className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-muted"
      >
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 top-full z-30 mt-3 max-h-72 overflow-auto rounded-xl border border-border bg-surface py-1 shadow-card">
          {items.map(([v, l], i) => (
            <li key={v} role="option" aria-selected={v === value}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick([v, l])}
                className={`block w-full px-3 py-2 text-left text-sm ${i === active ? "bg-primary-soft" : ""} ${v === value ? "font-semibold" : ""}`}
              >
                {l}
              </button>
            </li>
          ))}
          {items.length === 0 && <li className="px-3 py-2 text-sm text-muted">{emptyText}</li>}
        </ul>
      )}
    </div>
  );
}
