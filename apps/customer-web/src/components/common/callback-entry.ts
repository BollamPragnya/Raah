"use client";
import { useCallback, type ChangeEvent, type ClipboardEvent } from "react";

/**
 * Entry guard for a text box: `refusal(text)` says why the box may not hold `text` (undefined when it may).
 * Typing and paste that would break the rule are stopped before the browser changes anything, so the text and the caret stay
 * exactly where they were and nothing is ever stripped or rewritten; `onRefused` gets the reason. onChange is the backstop for
 * drops, autofill and input methods, and puts the caret back. `attach` goes as a callback ref on the input, or on a wrapper
 * around it (the listener reads the real input from the event).
 */
export function useGuardedEntry(refusal: (text: string) => string | undefined, onValue: (value: string) => void, onRefused: (message: string) => void) {
  const attach = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      const beforeInput = (event: Event) => {
        const e = event as InputEvent;
        const el = e.target;
        if (!(el instanceof HTMLInputElement) || !e.inputType.startsWith("insert")) return;
        const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
        if (!text) return;
        const start = el.selectionStart ?? el.value.length;
        const end = el.selectionEnd ?? start;
        const why = refusal(el.value.slice(0, start) + text + el.value.slice(end));
        if (why) {
          e.preventDefault();
          onRefused(why);
        }
      };
      node.addEventListener("beforeinput", beforeInput);
      return () => node.removeEventListener("beforeinput", beforeInput);
    },
    [refusal, onRefused],
  );

  return {
    attach,
    onPaste(event: ClipboardEvent<HTMLInputElement>) {
      const el = event.currentTarget;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      const why = refusal(el.value.slice(0, start) + event.clipboardData.getData("text") + el.value.slice(end));
      if (why) {
        event.preventDefault();
        onRefused(why);
      }
    },
    onChange(event: ChangeEvent<HTMLInputElement>) {
      const el = event.currentTarget;
      const next = el.value;
      const why = refusal(next);
      if (!why) return onValue(next);
      onRefused(why);
      // The state keeps the old text, so React puts it back; return the caret to where the refused edit began.
      const before = el.selectionStart ?? next.length;
      requestAnimationFrame(() => {
        const old = el.value;
        const at = Math.min(old.length, Math.max(0, before - Math.max(0, next.length - old.length)));
        el.setSelectionRange(at, at);
      });
    },
  };
}

/* ---------- Travellers: a whole number from 1 to 100 ---------- */
export const TRAVELLERS_MAX = 100;

export function travellersEntryRefusal(text: string): string | undefined {
  if (!/^\d*$/u.test(text)) return "Travellers must be a whole number, with digits only.";
  if (text.startsWith("0")) return "Travellers must be 1 or more.";
  if (text.length > 3 || Number(text) > TRAVELLERS_MAX) return `At most ${TRAVELLERS_MAX} travellers.`;
  return undefined;
}

/* ---------- Travelling from (city, optional) ---------- */
export const CITY_MAX = 80;
const CITY_CHARS = /^[\p{L}\p{M} .'’-]*$/u;
const WORD = "\\p{L}[\\p{L}\\p{M}]*";
const CITY = new RegExp(`^${WORD}(?:(?: |-|'|’|\\. ?)${WORD})*\\.?$`, "u");

export const CITY_INVALID_MESSAGE = "Enter a city name, like Bengaluru or St. John's. Use letters, spaces, - ' and . only.";

export function cityEntryRefusal(text: string): string | undefined {
  if (text.length > CITY_MAX) return `City can be at most ${CITY_MAX} characters.`;
  if (!CITY_CHARS.test(text)) return "City can only contain letters, spaces, hyphens, apostrophes and periods.";
  if (text && !/^\p{L}/u.test(text)) return "A city name starts with a letter.";
  if (/ {2}|[-'’.]{2}|[-'’] /u.test(text)) return "No double spaces, repeated punctuation or a space after - or '.";
  return undefined;
}

/** The finished city. Empty is valid; trailing spaces are tidied by the form, anything else must be a real-looking name. */
export function cityError(value: string): string | undefined {
  const city = value.trim();
  if (!city) return undefined;
  if (city.length > CITY_MAX || !CITY_CHARS.test(city) || !CITY.test(city)) return CITY_INVALID_MESSAGE;
  if ((city.match(/\p{L}/gu) ?? []).length < 2) return CITY_INVALID_MESSAGE;
  return undefined;
}
