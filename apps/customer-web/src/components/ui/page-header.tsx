import type { ReactNode } from "react";

/** The soft sky banner that opens listing and tool pages: title, a line of context and optional actions. */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <section className="relative isolate mb-8 overflow-hidden bg-primary-soft rounded-tl-[3rem] rounded-br-[3rem] px-6 py-10 sm:px-10 sm:py-12">
      <svg
        viewBox="0 0 520 220"
        preserveAspectRatio="xMaxYMax meet"
        className="pointer-events-none absolute bottom-0 right-0 -z-10 h-full max-h-60 w-auto opacity-30 md:opacity-70"
        aria-hidden
        focusable="false"
      >
        <circle cx="400" cy="70" r="34" fill="#fff4d6" />
        <circle cx="400" cy="70" r="58" fill="#fff4d6" opacity="0.4" />
        <path
          d="M0 220 L80 120 L140 170 L220 80 L310 180 L380 120 L520 200 V220Z"
          fill="#b9dace"
        />
        <path
          d="M60 220 C140 170 220 190 300 180 S440 150 520 190 V220Z"
          fill="#88b4a6"
        />
        <path
          d="M0 220 C120 200 260 205 380 205 S480 195 520 205 V220Z"
          fill="#5fb0d6"
        />
      </svg>
      {eyebrow && (
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-accent-ink">
          {eyebrow}
        </p>
      )}
      <h1 className="max-w-2xl journal-heading">
        {title}
      </h1>
      {subtitle && (
        <p className="mt-2 max-w-2xl text-base leading-7 text-foreground/70">
          {subtitle}
        </p>
      )}
      {children && <div className="mt-6">{children}</div>}
    </section>
  );
}
