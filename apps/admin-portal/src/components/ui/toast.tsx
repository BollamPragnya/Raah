"use client";
import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { cx } from "@/components/ui/kit";

/**
 * Small notifications in the corner, for results the person should notice without being interrupted:
 *
 *   toast.success("Prakruthitravel is now active");
 *   toast.error("The business needs a subscription before it can be activated");
 *
 * <ToastHost /> is mounted once in the root layout. Success and info fade out by themselves; errors stay longer.
 */
type Kind = "success" | "error" | "info";
interface ToastItem {
  id: number;
  kind: Kind;
  message: string;
}

let items: ToastItem[] = [];
let nextId = 1;
const subscribers = new Set<() => void>();
const subscribe = (cb: () => void) => {
  subscribers.add(cb);
  return () => void subscribers.delete(cb);
};
const snapshot = () => items;
// useSyncExternalStore needs the SAME value every time on the server; a fresh [] per call loops forever.
const NONE: ToastItem[] = [];
const serverSnapshot = () => NONE;
const emit = () => subscribers.forEach((cb) => cb());
const LIFETIME: Record<Kind, number> = { success: 4000, info: 4000, error: 8000 };
const MAX_VISIBLE = 4;

function dismiss(id: number): void {
  items = items.filter((t) => t.id !== id);
  emit();
}

function show(kind: Kind, message: string): void {
  const id = nextId++;
  // The same message twice in a row (a double click) is shown once.
  items = [...items.filter((t) => !(t.kind === kind && t.message === message)), { id, kind, message }].slice(-MAX_VISIBLE);
  emit();
  setTimeout(() => dismiss(id), LIFETIME[kind]);
}

export const toast = {
  success: (message: string) => show("success", message),
  error: (message: string) => show("error", message),
  info: (message: string) => show("info", message),
};

const STYLE: Record<Kind, { box: string; icon: typeof Info }> = {
  success: { box: "border-success/30 bg-success-soft text-success", icon: CheckCircle2 },
  error: { box: "border-danger/30 bg-danger-soft text-danger", icon: TriangleAlert },
  info: { box: "border-primary/30 bg-primary-soft text-primary-ink", icon: Info },
};

export function ToastHost() {
  const list = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const host = useRef<HTMLDivElement>(null);
  // A native <dialog> opened with showModal() sits in the browser's top layer, above every z-index, and its backdrop would
  // dim the toast. Showing the toasts as a popover puts them in the top layer too; re-showing on each change keeps them last, so on top.
  useEffect(() => {
    const el = host.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el?.showPopover) return;
    try {
      if (el.matches(":popover-open")) el.hidePopover?.();
      el.showPopover();
    } catch {
      /* popover unsupported or already shown: z-index still applies */
    }
  }, [list]);
  if (list.length === 0) return null;
  return (
    <div ref={host} {...({ popover: "manual" } as object)} className="pointer-events-none fixed inset-auto right-4 top-4 z-[100] m-0 flex overflow-visible border-0 bg-transparent p-0 w-[min(24rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {list.map((t) => {
        const { box, icon: Icon } = STYLE[t.kind];
        return (
          <div key={t.id} role={t.kind === "error" ? "alert" : "status"} className={cx("pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-lift", box)}>
            <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 break-words text-foreground">{t.message}</p>
            <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="shrink-0 rounded p-0.5 text-muted hover:bg-black/5">
              <X className="size-4" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
