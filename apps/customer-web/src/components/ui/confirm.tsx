"use client";
import { X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Button, cx } from "@/components/ui/kit";

/**
 * Custom replacements for the browser's confirm() and prompt() boxes, usable the same way - `await` them:
 *
 *   if (await confirmDialog("Delete this?")) remove.mutate();
 *   const reason = await promptDialog({ title: "Why?", multiline: true });   // string, or null when cancelled
 *
 * <DialogHost /> must be mounted once near the root of the app. Built on the native <dialog> element, so focus is
 * trapped, Escape cancels, and the page behind is inert.
 */

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" for actions that delete, refuse, cancel or move money. Chosen from the wording when left out. */
  tone?: "primary" | "danger";
}

export interface PromptOptions {
  title: string;
  description?: string;
  label?: string;
  placeholder?: string;
  initial?: string;
  confirmLabel?: string;
  multiline?: boolean;
  type?: "text" | "number";
  required?: boolean;
  tone?: "primary" | "danger";
}

type Request =
  | { kind: "confirm"; options: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: "prompt"; options: PromptOptions; resolve: (v: string | null) => void };

// A tiny external store: requests wait here until the host shows them, one at a time.
let queue: Request[] = [];
const subscribers = new Set<() => void>();
const subscribe = (cb: () => void) => {
  subscribers.add(cb);
  return () => void subscribers.delete(cb);
};
const snapshot = () => queue;
// useSyncExternalStore needs the SAME value every time on the server; a fresh [] per call loops forever.
const NONE: Request[] = [];
const serverSnapshot = () => NONE;
const emit = () => subscribers.forEach((cb) => cb());

function dispatch(r: Request): void {
  queue = [...queue, r];
  emit();
}

function finish(): void {
  queue = queue.slice(1);
  emit();
}

const RISKY = /\b(delete|remove|cancel|suspend|reject|discard|unlink|unpublish|withdraw|decline|refund|debit|adjust|take this off|stop renewal|erase|revoke)\b/i;

/** Ask a yes/no question. Resolves true only when the person presses the confirm button. */
export function confirmDialog(input: string | ConfirmOptions): Promise<boolean> {
  const options = typeof input === "string" ? { message: input } : input;
  return new Promise((resolve) => dispatch({ kind: "confirm", options, resolve }));
}

/** Ask for a line of text (or a number). Resolves the trimmed text, or null when cancelled. */
export function promptDialog(input: string | PromptOptions): Promise<string | null> {
  const options: PromptOptions = typeof input === "string" ? { title: input, multiline: true } : input;
  return new Promise((resolve) => dispatch({ kind: "prompt", options, resolve }));
}

/** Mount once, near the root of the app. */
export function DialogHost() {
  const current = useSyncExternalStore(subscribe, snapshot, serverSnapshot)[0];
  if (!current) return null;
  const done = <T,>(resolve: (v: T) => void) => (v: T) => {
    resolve(v);
    finish();
  };
  return current.kind === "confirm" ? (
    <ConfirmView key={current.options.message} options={current.options} onDone={done(current.resolve)} />
  ) : (
    <PromptView key={current.options.title} options={current.options} onDone={done(current.resolve)} />
  );
}

/** A <dialog> that opens itself modally and reports how it was closed. */
function Modal({ title, onCancel, children }: { title: string; onCancel: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (typeof d.showModal === "function" && !d.open) d.showModal();
    else d.setAttribute("open", "");
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="app-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onCancel();
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-0 text-foreground shadow-lift backdrop:bg-foreground/40"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="app-dialog-title" className="text-lg font-bold">{title}</h2>
          <button type="button" aria-label="Close" onClick={onCancel} className="rounded-lg p-1.5 text-muted hover:bg-surface-2">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function ConfirmView({ options, onDone }: { options: ConfirmOptions; onDone: (v: boolean) => void }) {
  const danger = (options.tone ?? (RISKY.test(options.message) ? "danger" : "primary")) === "danger";
  return (
    <Modal title={options.title ?? (danger ? "Are you sure?" : "Please confirm")} onCancel={() => onDone(false)}>
      <p className="mt-2 whitespace-pre-line text-sm text-muted">{options.message}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => onDone(false)}>{options.cancelLabel ?? "Cancel"}</Button>
        {/* autoFocus on the safe choice for risky actions, so Enter never confirms by accident */}
        <Button type="button" variant={danger ? "danger" : "primary"} autoFocus={!danger} onClick={() => onDone(true)}>{options.confirmLabel ?? (danger ? "Yes, continue" : "Confirm")}</Button>
      </div>
    </Modal>
  );
}

function PromptView({ options, onDone }: { options: PromptOptions; onDone: (v: string | null) => void }) {
  const [value, setValue] = useState(options.initial ?? "");
  const required = options.required ?? true;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onDone(value.trim());
  };
  const field = cx("w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-foreground placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15");
  return (
    <Modal title={options.title} onCancel={() => onDone(null)}>
      <form onSubmit={submit} className="mt-2 space-y-4">
        {options.description && <p className="text-sm text-muted">{options.description}</p>}
        <label className="block text-sm font-semibold">
          {options.label && <span className="mb-1.5 block">{options.label}</span>}
          {options.multiline ? (
            <textarea className={cx(field, "min-h-24 font-normal")} autoFocus required={required} placeholder={options.placeholder} value={value} onChange={(e) => setValue(e.target.value)} maxLength={1000} aria-label={options.label ?? options.title} />
          ) : (
            <input className={cx(field, "font-normal")} autoFocus required={required} type={options.type ?? "text"} inputMode={options.type === "number" ? "numeric" : undefined} placeholder={options.placeholder} value={value} onChange={(e) => setValue(e.target.value)} aria-label={options.label ?? options.title} />
          )}
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => onDone(null)}>Cancel</Button>
          <Button type="submit" variant={options.tone === "danger" ? "danger" : "primary"} disabled={required && !value.trim()}>{options.confirmLabel ?? "Continue"}</Button>
        </div>
      </form>
    </Modal>
  );
}
