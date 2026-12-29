"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { blockedSearchInput, isUnrecoverable, normaliseSearch, searchError, searchQuery, type SearchKind } from "@/lib/admin-input-validation";

/** Long enough that typing "123 Main Street" does not flash an error at the "123". */
const TYPING_PAUSE_MS = 800;

/** When an edit is refused the browser would drop the cursor at the end; this puts it back where the edit was made. */
export function useRefusedEditCaret() {
  const target = useRef<{ input: HTMLInputElement | HTMLTextAreaElement; position: number } | undefined>(undefined);
  const [, redraw] = useState(0);
  useLayoutEffect(() => {
    if (!target.current) return;
    const { input, position } = target.current;
    target.current = undefined;
    input.setSelectionRange(position, position);
  });
  return (input: HTMLInputElement | HTMLTextAreaElement, previousLength: number) => {
    const inserted = Math.max(0, input.value.length - previousLength);
    target.current = { input, position: Math.max(0, (input.selectionStart ?? input.value.length) - inserted) };
    redraw((n) => n + 1);
  };
}

/**
 * A search box that only holds and searches valid input. `applied` is what to search for: it keeps the last valid search
 * while the text is incomplete, so results do not change behind an error. `commit` is for Enter, blur and submit.
 */
export function useValidatedSearch(kind: SearchKind, initial = "", onApplied?: () => void) {
  const startsValid = !searchError(initial, kind);
  const [value, setValue] = useState(blockedSearchInput(initial, kind) ? "" : initial);
  const [applied, setApplied] = useState(startsValid ? searchQuery(initial, kind) : "");
  const [error, setError] = useState(startsValid ? undefined : searchError(initial, kind));
  const refusal = useRef(false);
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refuseCaret = useRefusedEditCaret();
  useEffect(() => () => clearTimeout(pause.current), []);

  const apply = (text: string) => {
    const next = searchQuery(text, kind);
    if (next !== applied) {
      setApplied(next);
      onApplied?.();
    }
    return next;
  };

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const inputType = (event.nativeEvent as InputEvent).inputType ?? "";
    const pasted = inputType === "insertFromPaste";
    const text = pasted ? normaliseSearch(event.target.value) : event.target.value;
    clearTimeout(pause.current);
    // Deleting always works, or a field could get stuck on text it would no longer accept.
    const blocked = inputType.startsWith("delete") ? undefined : blockedSearchInput(text, kind);
    if (blocked) {
      refusal.current = true;
      setError(blocked);
      refuseCaret(event.target, value.length);
      return;
    }
    const problem = searchError(text, kind);
    const showing = error && !refusal.current;
    refusal.current = false;
    setValue(text);
    if (!problem) {
      setError(undefined);
      apply(text);
    } else if (pasted || showing || isUnrecoverable(text)) {
      setError(problem);
    } else {
      setError(undefined);
      pause.current = setTimeout(() => setError(problem), TYPING_PAUSE_MS);
    }
  }

  /** Tidies and checks the text. Returns the query to search for, or undefined when the text is invalid. */
  function commit(): string | undefined {
    clearTimeout(pause.current);
    const text = normaliseSearch(value);
    const problem = searchError(text, kind);
    refusal.current = false;
    setValue(text);
    setError(problem);
    return problem ? undefined : apply(text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") commit();
  }

  function reset() {
    clearTimeout(pause.current);
    refusal.current = false;
    setValue("");
    setError(undefined);
    apply("");
  }

  return { value, applied, error, commit, reset, inputProps: { value, onChange, onBlur: commit, onKeyDown, "aria-invalid": !!error } };
}
