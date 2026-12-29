import { ArrowLeft, Compass } from "lucide-react";
import Link from "next/link";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

export const cx = (...c: Array<string | false | null | undefined>): string =>
  c.filter(Boolean).join(" ");

type Variant = "primary" | "blue" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent text-white shadow-card hover:bg-accent-hover hover:shadow-lift",
  blue: "bg-primary text-primary-fg shadow-card hover:bg-primary-hover hover:shadow-lift",
  secondary:
    "border border-border bg-surface text-foreground hover:border-primary/40 hover:bg-primary-soft",
  ghost: "text-primary-ink hover:bg-primary-soft",
  danger: "bg-danger text-white hover:opacity-90",
};
const BASE =
  "inline-flex items-center justify-center gap-2 rounded-md px-6 py-3 text-sm font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none";

export function Button({
  variant = "primary",
  className,
  loading,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  loading?: boolean;
}) {
  return (
    <button
      className={cx(BASE, VARIANTS[variant], className)}
      disabled={rest.disabled || loading}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = "primary",
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={cx(BASE, VARIANTS[variant], className)}>
      {children}
    </Link>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cx(
        "inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent",
        className,
      )}
    />
  );
}

/** Centered spinner for a block that is still loading. Size it with className (for example h-40). */
export function Loading({
  label = "Loading...",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "flex items-center justify-center gap-3 rounded-xl text-sm text-muted",
        className,
      )}
      aria-busy="true"
    >
      <Spinner className="size-6 text-primary" />
      <span>{label}</span>
    </div>
  );
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cx(
        "rounded-lg border border-border bg-surface shadow-card",
        className,
      )}
    >
      {children}
    </div>
  );
}

export const FIELD =
  "w-full rounded-md border border-border bg-surface px-3.5 py-3 text-sm text-foreground transition placeholder:text-muted/70 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-4 focus:ring-sky/15";

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[13px] font-semibold text-foreground">{label}</span>
      {children}
      {hint && !error && (
        <span className="block text-xs text-muted">{hint}</span>
      )}
      {error && <span className="block text-xs text-danger">{error}</span>}
    </label>
  );
}

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => (
  <input {...p} className={cx(FIELD, p.className)} />
);
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={cx(FIELD, p.className)} />
);
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx(FIELD, "min-h-24", p.className)} />
);

type Tone = "neutral" | "success" | "warning" | "danger" | "info";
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
export const Badge = ({
  tone = "neutral",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) => (
  <span
    className={cx(
      "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
      TONES[tone],
    )}
  >
    {children}
  </span>
);

export function Alert({
  tone = "danger",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cx("rounded-xl border px-4 py-3 text-sm", ALERT_TONES[tone])}
    >
      {children}
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => (
  <div className={cx("animate-pulse rounded-xl bg-surface-2", className)} />
);

export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-14 text-center">
      <span
        className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary"
        aria-hidden
      >
        <Compass className="size-6" />
      </span>
      <p className="text-lg font-bold">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

/** A section title with an optional eyebrow and a right-hand action (usually a "See all" link). */
export function SectionHeading({
  id,
  eyebrow,
  title,
  subtitle,
  action,
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && (
          <p className="mb-1.5 text-xs font-bold uppercase tracking-[0.18em] text-accent-ink">
            {eyebrow}
          </p>
        )}
        <h2
          id={id}
          className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl"
        >
          {title}
        </h2>
        {subtitle && <p className="mt-1.5 max-w-2xl text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export const BOOKING_TONE: Record<string, Tone> = {
  CONFIRMED: "success",
  FULFILLED: "success",
  COMPLETED: "neutral",
  HELD: "warning",
  PAYMENT_PENDING: "warning",
  DRAFT: "neutral",
  CANCELLED: "danger",
  EXPIRED: "danger",
  REFUNDED: "info",
};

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
