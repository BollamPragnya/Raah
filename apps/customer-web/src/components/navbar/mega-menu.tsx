"use client";
import { ArrowRight, ChevronDown, MapPin } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Photo } from "@/components/common/media";
import { cx } from "@/components/ui/kit";
import { rupees } from "@/lib/format";
import type { HomeMenu } from "@/types/home";

/** The Holidays menu: destinations in India and abroad with their "from" price, trip themes and top picks, all from the database. */
export function HolidaysMenu({ menu, label, href, active }: { menu: HomeMenu; label: string; href: string; active: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", down);
    };
  }, [open]);
  const enter = () => {
    clearTimeout(timer.current);
    setOpen(true);
  };
  const leave = () => {
    timer.current = setTimeout(() => setOpen(false), 150);
  };
  const close = () => setOpen(false);

  const column = (title: string, items: HomeMenu["india"], all: string) =>
    items.length > 0 && (
      <div>
        <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--brass)]">{title}</p>
        <ul className="space-y-0.5">
          {items.map((d) => (
            <li key={d.slug}>
              <Link href={`/destinations/${d.slug}`} onClick={close} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-[var(--paper)]">
                <span className="font-medium">{d.name}</span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href={all} onClick={close} className="mt-2 inline-flex items-center gap-1 px-2 text-xs font-semibold text-[var(--ink)] hover:underline">
          All {title.toLowerCase()} <ArrowRight className="size-3" aria-hidden />
        </Link>
      </div>
    );

  return (
    <div ref={box} onMouseEnter={enter} onMouseLeave={leave}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className={cx("nav-item", (active) && "is-active")}
      >
        {label}
        <ChevronDown className={cx("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-50 pt-1">
          <div className="container-page">
            <div className="grid gap-8 rounded-2xl border border-[var(--ink)]/10 bg-white p-6 shadow-lift lg:grid-cols-[1fr_1fr_0.8fr_1.6fr]">
              {column("Closer to home", menu.india, "/destinations?category=india")}
              {column("Passport ready", menu.international, "/destinations?category=international")}
              <div className="space-y-6">
                {menu.themes.length > 0 && (
                  <div>
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--brass)]">By feeling</p>
                    <ul className="space-y-0.5">
                      {menu.themes.map((t) => (
                        <li key={t.href}>
                          <Link href={t.href} onClick={close} className="block rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-[var(--paper)]">
                            {t.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <Link href={href} onClick={close} className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ink)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brass)]">
                  All holidays <ArrowRight className="size-4" aria-hidden />
                </Link>
              </div>
              {menu.topPicks.length > 0 && (
                <div>
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--brass)]">Crew favourites</p>
                  <ul className="grid grid-cols-3 gap-3">
                    {menu.topPicks.map((c) => (
                      <li key={c.key}>
                        <Link href={c.href} onClick={close} className="group block">
                          <span className="relative block overflow-hidden rounded-xl">
                            <Photo media={c.image} seed={c.key} className="aspect-[4/5] w-full transition-transform duration-500 group-hover:scale-105" />
                            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-2 pt-8 text-white">
                              <span className="flex items-center gap-1 text-[10px]">
                                <MapPin className="size-3" aria-hidden /> {c.location}
                              </span>
                            </span>
                          </span>
                          <span className="mt-1.5 line-clamp-2 block text-xs font-semibold leading-snug group-hover:text-[var(--brass)]">{c.title}</span>
                          {c.kind === "experience" && c.priceFromPaise !== undefined && <span className="text-xs text-muted">from {rupees(c.priceFromPaise)}</span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
