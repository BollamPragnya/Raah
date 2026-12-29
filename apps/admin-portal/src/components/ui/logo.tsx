import { cx } from "@/components/ui/kit";

/** The Raah logo (public/images/anytymfly-logo-480.png) with this portal's name beside it. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo; next/image adds nothing here */}
      <img src="/raah-logo.svg" alt="Raah" width={180} height={52} className="h-10 w-auto" />
      <span className="border-l border-border pl-2.5 text-[10px] font-bold uppercase leading-tight tracking-[0.22em] text-muted">Ops console</span>
    </span>
  );
}
