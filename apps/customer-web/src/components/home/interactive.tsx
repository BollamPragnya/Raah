"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/components/ui/kit";

/** A row of cards that scrolls sideways (swipe, trackpad or the arrow buttons). */
export function Scroller({ children, label, itemClass = "w-[78%] sm:w-[46%] lg:w-[calc((100%-3rem)/4)]", hint }: { children: ReactNode[]; label: string; itemClass?: string; hint?: string }) {
  const row = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const update = () => {
    const el = row.current;
    if (el) setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
  };
  useEffect(() => {
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [children.length]);
  const move = (dir: 1 | -1) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.9, behavior: "smooth" });
  return (
    <div className="relative">
      <div ref={row} onScroll={update} role="region" aria-label={label} className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        {children.map((c, i) => (
          <div key={i} className={cx("shrink-0 snap-start", itemClass)}>
            {c}
          </div>
        ))}
      </div>
      {!edge.start && (
        <button type="button" onClick={() => move(-1)} aria-label="Previous" className="absolute -left-4 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-white text-foreground shadow-lift ring-1 ring-border transition hover:scale-105 sm:grid">
          <ChevronLeft className="size-5" aria-hidden />
        </button>
      )}
      {!edge.end && (
        <button type="button" onClick={() => move(1)} aria-label="Next" className="absolute -right-4 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-white text-foreground shadow-lift ring-1 ring-border transition hover:scale-105 sm:grid">
          <ChevronRight className="size-5" aria-hidden />
        </button>
      )}
      {hint && (
        <div className="mt-3 flex items-center justify-between gap-3 sm:hidden">
          <button type="button" onClick={() => move(-1)} aria-label="Scroll to previous destinations" disabled={edge.start} className="grid size-10 shrink-0 place-items-center rounded-full border border-[var(--ink)]/10 bg-white text-[var(--ink)] shadow-sm transition enabled:active:scale-95 disabled:opacity-35">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <p className="flex items-center gap-2 text-xs font-semibold text-muted"><span aria-hidden className="flex gap-0.5 text-[var(--brass)]"><ChevronLeft className="size-3" /><ChevronRight className="size-3" /></span>{hint}</p>
          <button type="button" onClick={() => move(1)} aria-label="Scroll to more destinations" disabled={edge.end} className="grid size-10 shrink-0 place-items-center rounded-full border border-[var(--ink)]/10 bg-white text-[var(--ink)] shadow-sm transition enabled:active:scale-95 disabled:opacity-35">
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
/** Counts up to the number once it scrolls into view (shows the real number straight away without JS or with reduced motion). */
export function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - start) / 1200);
        setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      setShown(0);
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);
  return <span ref={ref}>{shown.toLocaleString("en-IN")}</span>;
}

