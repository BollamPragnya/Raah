import { ArrowLeft, Inbox } from "lucide-react";
import Link from "next/link";
import { Children, isValidElement, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export const cx = (...c: Array<string | false | null | undefined>): string => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-primary text-primary-fg shadow-[0_6px_14px_-6px_rgb(6_121_171/0.7)] hover:bg-primary-hover",
  secondary: "border border-border bg-surface text-foreground hover:border-primary/40 hover:bg-primary-soft",
  ghost: "text-primary-ink hover:bg-primary-soft",
  danger: "bg-danger text-white shadow-[0_6px_14px_-6px_rgb(192_57_43/0.6)] hover:opacity-90",
};
const BASE = "admin-button inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none";

export function Button({ variant = "primary", className, loading, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button className={cx(BASE, VARIANTS[variant], className)} disabled={rest.disabled || loading} {...rest}>
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = "primary", className, children }: { href: string; variant?: Variant; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cx(BASE, VARIANTS[variant], className)}>
      {children}
    </Link>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span role="status" aria-label="Loading" className={cx("inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent", className)} />;
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("admin-card rounded-2xl border border-border bg-surface shadow-card", className)}>{children}</div>;
}

const FIELD = "admin-form-control rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground transition placeholder:text-muted/70 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-4 focus:ring-sky/15 disabled:bg-surface-2 disabled:text-muted";

/** True when any element inside `node` is marked `required`, so a label can show its asterisk without every page repeating it. */
function hasRequired(node: ReactNode): boolean {
  return Children.toArray(node).some((c) => isValidElement<{ required?: boolean; children?: ReactNode }>(c) && (c.props.required === true || hasRequired(c.props.children)));
}

export function Field({ label, hint, error, required, children }: { label: string; hint?: string; error?: string; required?: boolean; children: ReactNode }) {
  const mark = required ?? hasRequired(children);
  return (
    <label className="admin-field block space-y-1.5">
      <span className="text-[13px] font-semibold text-foreground">
        {label}
        {mark && <span className="ml-0.5 text-danger" aria-hidden> *</span>}
      </span>
      {children}
      {hint && !error && <span className="block text-xs text-muted">{hint}</span>}
      {error && <span className="block text-xs text-danger">{error}</span>}
    </label>
  );
}

/** Fields fill their container unless the page gives them a width of their own (a `w-*` class would otherwise lose to `w-full`). */
const fill = (c?: string) => (c && /(^|\s)w-/.test(c) ? undefined : "w-full");

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(FIELD, fill(p.className), p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(FIELD, fill(p.className), p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(FIELD, fill(p.className), "min-h-24", p.className)} />;

export type Tone = "neutral" | "success" | "warning" | "danger" | "info";
const TONES: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-primary-soft text-primary-ink",
};
const ALERT_TONES: Record<Tone, string> = {
  neutral: "border-border bg-surface-2 text-foreground",
  success: "border-success/25 bg-success-soft text-success",
  warning: "border-warning/25 bg-warning-soft text-warning",
  danger: "border-danger/25 bg-danger-soft text-danger",
  info: "border-primary/25 bg-primary-soft text-primary-ink",
};
export const Badge = ({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) => (
  <span data-tone={tone} className={cx("admin-badge inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", TONES[tone], className)}>{children}</span>
);

export function Alert({ tone = "danger", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cx("rounded-xl border px-4 py-3 text-sm", ALERT_TONES[tone])}>
      {children}
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cx("animate-pulse rounded-xl bg-surface-2", className)} />;

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="admin-empty rounded-2xl border border-dashed border-border bg-surface px-6 py-14 text-center">
      <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary" aria-hidden>
        <Inbox className="size-5" />
      </span>
      <p className="font-bold">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

export const BOOKING_TONE: Record<string, Tone> = {
  CONFIRMED: "success",
  FULFILLED: "success",
  COMPLETED: "success",
  HELD: "warning",
  PAYMENT_PENDING: "warning",
  DRAFT: "neutral",
  CANCELLED: "danger",
  EXPIRED: "danger",
  REFUNDED: "info",
};

export const TICKET_TONE: Record<string, Tone> = { OPEN: "warning", PENDING: "info", RESOLVED: "success", CLOSED: "neutral" };
export const LEAD_TONE: Record<string, Tone> = { NEW: "warning", CONTACTED: "info", QUOTED: "info", WON: "success", LOST: "danger", DUPLICATE: "neutral", CANCELLED: "neutral" };

const BACK_CLASS = "group inline-flex w-fit items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-sm font-semibold text-primary-ink shadow-sm transition hover:-translate-x-0.5 hover:border-primary/40 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Pill-style "back" link (or button, when given onClick) used at the top of detail pages. */
export function BackLink({ href, onClick, children }: { href?: string; onClick?: () => void; children: ReactNode }) {
  const inner = (
    <>
      <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" aria-hidden />
      {children}
    </>
  );
  return href ? (
    <Link href={href} className={BACK_CLASS}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={BACK_CLASS}>
      {inner}
    </button>
  );
}
