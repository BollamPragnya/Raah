"use client";
import { useState, type InputHTMLAttributes } from "react";
import { cx, FIELD } from "@/components/ui/kit";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type" | "min" | "max"
> & {
  value: number;
  min?: number;
  max?: number;
  onValueChange: (n: number) => void;
};

/**
 * Whole-number field you can clear and retype. While typing it only accepts digits (and caps at `max`);
 * the value is pushed up as soon as it is valid and snapped into [min, max] when the field loses focus.
 */
export function NumberInput({
  value,
  min = 0,
  max = 999,
  onValueChange,
  className,
  ...rest
}: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      value={draft ?? String(value)}
      className={cx(FIELD, "text-base font-semibold", className)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const raw = e.target.value
          .replace(/\D/g, "")
          .slice(0, String(max).length);
        if (raw === "") return setDraft("");
        const n = Math.min(max, Number(raw));
        setDraft(String(n));
        if (n >= min) onValueChange(n);
      }}
      onBlur={() => {
        if (draft === null) return;
        onValueChange(
          draft === "" ? min : Math.min(max, Math.max(min, Number(draft))),
        );
        setDraft(null);
      }}
    />
  );
}
