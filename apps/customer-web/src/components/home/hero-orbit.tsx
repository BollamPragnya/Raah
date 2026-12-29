"use client";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Photo } from "@/components/common/media";
import { cx } from "@/components/ui/kit";
import { rupees } from "@/lib/format";
import type { HomeFeed } from "@/types/home";

type Stop = HomeFeed["heroStops"][number];

const TOUR_MS = 4000;
/** We sell flights, coaches and cruises, so each hop round the ring is made by the next one in turn. */
const VEHICLES = ["plane", "bus", "ship"] as const;
type Vehicle = (typeof VEHICLES)[number];
/** The trail each one leaves: a brass contrail, a navy road, a sea-blue wake. */
const TRAIL: Record<Vehicle, string> = { plane: "var(--brass)", bus: "#1c2f45", ship: "#3f8aa0" };
const R = 45; // orbit radius in the 100x100 drawing
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * The hero's right side: the logo come alive. The Raah plane flies round a ring of destinations; where it lands,
 * the trip card shows the trip that leaves next (dates, seats, price) with ways to book it. It moves on every few
 * seconds; pointing at a place or its tab flies there and holds it, hovering the card holds it, clicking stops the tour.
 */
export function HeroOrbit({ stops }: { stops: Stop[] }) {
  const n = stops.length;
  const [active, setActive] = useState(0);
  const [dateIdx, setDateIdx] = useState(0);
  const [landedAt, setLandedAt] = useState(0); // bumps on every landing, to replay the touchdown and the date shine

  const panel = useRef<HTMLDivElement>(null);
  const arm = useRef<HTMLDivElement>(null);
  const vehicleIcon = useRef<HTMLSpanElement>(null);
  const [vehicle, setVehicle] = useState<Vehicle>("plane");
  const trail = useRef<SVGGElement>(null);
  const route = useRef<SVGPathElement>(null);
  const routeSvg = useRef<SVGSVGElement>(null);
  const dot = useRef<HTMLSpanElement>(null);
  const stationEls = useRef<Array<HTMLButtonElement | null>>([]);
  const st = useRef({ angle: 0, flying: false, pending: null as number | null, auto: true, paused: false, offscreen: false, active: 0, reduce: false, vehicle: -1 });

  // The flight function, kept in a ref so a landing can start the next flight (a place hovered meanwhile).
  const goToRef = useRef<(i: number, mode: "cw" | "short") => void>(() => {});
  const angleOf = useCallback((i: number) => (i * 360) / Math.max(1, n), [n]);

  const land = useCallback((i: number) => {
    st.current.active = i;
    setActive(i);
    setDateIdx(0);
    setLandedAt((x) => x + 1);
  }, []);

  const goTo = useCallback(
    (i: number, mode: "cw" | "short") => {
      const s = st.current;
      const placePlane = (a: number, dir: number) => {
        if (arm.current) arm.current.style.transform = `rotate(${a}deg)`;
        const icon = vehicleIcon.current;
        if (!icon) return;
        if ((VEHICLES[s.vehicle] ?? "plane") === "plane") icon.style.transform = dir < 0 ? "scaleX(-1)" : "";
        else {
          // A coach or a ship stays upright: undo the ring's turn, then face the way it is going.
          const right = Math.cos((a * Math.PI) / 180) * dir >= 0;
          icon.style.transform = `rotate(${-a}deg) scaleX(${right ? 1 : -1})`;
        }
      };
      // The trail: three arcs ending at the plane, thinner and fainter towards the tail (the curve in the logo).
      const drawTrail = (a: number, length: number, dir: number) => {
        const g = trail.current;
        if (!g) return;
        const arcs = [[1, 1.1, 0.9], [0.66, 0.8, 0.6], [0.33, 0.5, 0.35]] as const;
        // The three arcs are made once and then only moved, rather than rebuilt on every frame.
        while (g.childElementCount < arcs.length) {
          const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          for (const [k, v] of Object.entries({ cx: 50, cy: 50, r: R, fill: "none", "stroke-linecap": "round", pathLength: 360 })) c.setAttribute(k, String(v));
          g.appendChild(c);
        }
        const stroke = TRAIL[VEHICLES[s.vehicle] ?? "plane"];
        arcs.forEach(([f, w, o], i) => {
          const c = g.children[i] as SVGCircleElement;
          const L = Math.max(0, length * f);
          // An arc shorter than one degree is not drawn at all.
          c.setAttribute("visibility", L < 1 ? "hidden" : "visible");
          if (L < 1) return;
          c.setAttribute("stroke", stroke);
          c.setAttribute("stroke-width", String(w));
          c.setAttribute("opacity", String(o));
          c.setAttribute("stroke-dasharray", `${L} ${360 - L}`);
          c.setAttribute("transform", `rotate(${(dir > 0 ? a - L : a) - 90} 50 50)`);
        });
      };
      const fadeTrail = () => {
        let o = 1;
        const step = () => {
          o -= 0.06;
          trail.current?.setAttribute("opacity", String(Math.max(0, o)));
          if (o > 0) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      };

      if (s.flying) {
        if (mode === "short") s.pending = i;
        return;
      }
      const to = angleOf(i);
      const delta = mode === "short" ? ((to - s.angle + 540) % 360) - 180 : (((to - s.angle) % 360) + 360) % 360;
      if (Math.abs(delta) < 0.5) {
        placePlane(to, 1);
        if (i !== s.active || s.reduce) land(i);
        return;
      }
      if (s.reduce) {
        s.angle = to;
        placePlane(to, 1);
        return land(i);
      }
      const ms = mode === "short" ? 650 + Math.abs(delta) * 2 : 900 + Math.abs(delta) * 6;
      const from = s.angle;
      const dir = Math.sign(delta) || 1;
      const t0 = performance.now();
      s.flying = true;
      s.vehicle = (s.vehicle + 1) % VEHICLES.length;
      setVehicle(VEHICLES[s.vehicle]!);
      if (arm.current) arm.current.dataset.flying = "1";
      trail.current?.setAttribute("opacity", "1");
      const frame = (now: number) => {
        const p = Math.min(1, (now - t0) / ms);
        const a = from + delta * ease(p);
        placePlane(a, dir);
        drawTrail(a, Math.min(70, Math.abs(delta * ease(p))), dir);
        if (p < 1) return void requestAnimationFrame(frame);
        s.angle = ((to % 360) + 360) % 360;
        s.flying = false;
        if (arm.current) arm.current.dataset.flying = "0";
        fadeTrail();
        land(i);
        const next = s.pending;
        s.pending = null;
        if (next !== null && next !== i) goToRef.current(next, "short");
      };
      requestAnimationFrame(frame);
    },
    [angleOf, land],
  );

  useEffect(() => {
    goToRef.current = goTo;
  }, [goTo]);

  // Takeoff onto the ring, landing on the first place.
  useEffect(() => {
    if (n === 0) return;
    const s = st.current;
    s.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (s.reduce) return;
    s.angle = -130;
    if (arm.current) arm.current.style.transform = "rotate(-130deg)";
    const t = setTimeout(() => goTo(0, "cw"), 300);
    return () => clearTimeout(t);
  }, [n, goTo]);

  // Nobody sees the tour while the hero is scrolled out of view, so it waits there instead of flying.
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      st.current.offscreen = !e?.isIntersecting;
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // The tour: on to the next place every few seconds, unless held or stopped.
  const [tourKey, setTourKey] = useState(0);
  useEffect(() => {
    if (n < 2) return;
    const t = setInterval(() => {
      const s = st.current;
      if (!s.reduce && s.auto && !s.paused && !s.offscreen && !s.flying) goTo((s.active + 1) % n, "cw");
    }, TOUR_MS);
    return () => clearInterval(t);
  }, [n, goTo, tourKey]);

  const choose = (i: number) => {
    st.current.auto = false;
    goTo(i, "short");
  };
  const peek = (i: number) => {
    st.current.paused = true;
    goTo(i, "short");
  };
  const hold = () => {
    st.current.paused = true;
  };
  const release = () => {
    st.current.paused = false;
    setTourKey((k) => k + 1); // the next hop is a full interval away
  };

  // A dotted flight path from the active place down to the card's dot.
  const drawRoute = useCallback(() => {
    const box = panel.current?.getBoundingClientRect();
    const a = stationEls.current[st.current.active]?.getBoundingClientRect();
    const b = dot.current?.getBoundingClientRect();
    if (!box || !a || !b || !route.current || !routeSvg.current) return;
    const x1 = a.left + a.width / 2 - box.left;
    const y1 = a.top + a.height / 2 - box.top;
    const x2 = b.left + b.width / 2 - box.left;
    const y2 = b.top + b.height / 2 - box.top;
    const out = x1 < box.width / 2 ? -1 : 1;
    routeSvg.current.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
    route.current.setAttribute("d", `M${x1} ${y1} C${x1 + out * 70} ${y1 + 40} ${x2 - 40} ${y2 - 70} ${x2} ${y2}`);
  }, []);
  useLayoutEffect(() => {
    drawRoute();
    const ro = new ResizeObserver(drawRoute);
    if (panel.current) ro.observe(panel.current);
    return () => ro.disconnect();
  }, [drawRoute, active, landedAt]);

  if (n === 0) return null;
  const stop = stops[active] ?? stops[0]!;
  const trip = stop.trip;
  const slot = trip?.dates[dateIdx];
  const fast = slot && trip?.groupSize ? slot.seatsLeft <= Math.max(3, Math.round(trip.groupSize * 0.25)) : false;
  const length = trip ? (trip.durationNights !== undefined && trip.durationDays ? `${trip.durationDays}D / ${trip.durationNights}N` : trip.durationHours ? `${trip.durationHours} hrs` : "") : "";

  return (
    <div ref={panel} className="relative mx-auto w-full max-w-[560px]">
      <svg ref={routeSvg} aria-hidden className="pointer-events-none absolute inset-0 z-[2] size-full overflow-visible">
        <path ref={route} fill="none" stroke="var(--brass)" strokeWidth="1.6" strokeDasharray="2 6" strokeLinecap="round" opacity="0.7" />
      </svg>

      <div className="relative z-[1] mx-auto aspect-square w-[min(460px,94%)]">
        <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full">
          <circle cx="50" cy="50" r={R} fill="none" stroke="rgb(14 27 43 / 0.22)" strokeWidth="0.45" strokeDasharray="0.6 2.2" strokeLinecap="round" />
          <g ref={trail} opacity="0" />
        </svg>

        <Link href={trip?.href ?? stop.placeHref} aria-label={`${trip?.title ?? stop.place}: open`} className="absolute inset-[16%] rounded-full bg-[var(--ink)] p-[2.6%] shadow-[0_30px_60px_-25px_rgb(14_27_43/0.6)]">
          <span className="relative block size-full overflow-hidden rounded-full">
            {stops.map((s, k) => (
              <Photo key={s.key} media={s.image} seed={s.key} priority={k === 0} play={k === active} className={cx("absolute inset-0 size-full transition-all duration-[1200ms] ease-out motion-reduce:transition-none", k === active ? "scale-100 opacity-100" : "scale-[1.08] opacity-0")} />
            ))}
          </span>
        </Link>

        {stops.map((s, k) => {
          const a = (angleOf(k) * Math.PI) / 180;
          const on = k === active;
          return (
            <button
              key={s.key}
              ref={(el) => {
                stationEls.current[k] = el;
              }}
              type="button"
              aria-label={`Show ${s.place}`}
              aria-pressed={on}
              onClick={() => choose(k)}
              onMouseEnter={() => peek(k)}
              onMouseLeave={release}
              onFocus={() => peek(k)}
              onBlur={release}
              style={{ left: `${(50 + R * Math.sin(a)).toFixed(4)}%`, top: `${(50 - R * Math.cos(a)).toFixed(4)}%` }}
              className={cx("group absolute z-[3] -ml-8 -mt-8 size-16 rounded-full border-4 bg-[var(--ink)] transition duration-300", on ? "scale-[1.14] border-[var(--brass)]" : "border-white")}
            >
              <Photo media={s.image} seed={s.key} play={false} className={cx("size-full rounded-full transition duration-300", on ? "" : "grayscale-[40%] group-hover:grayscale-0")} />
              {on && <span key={landedAt} aria-hidden className="pointer-events-none absolute -inset-1 animate-[touchdown_900ms_ease-out_both] rounded-full border-2 border-[var(--brass)] opacity-0 motion-reduce:animate-none" />}
            </button>
          );
        })}

        <div ref={arm} aria-hidden data-flying="0" className="vehicle-arm pointer-events-none absolute inset-0 z-[4]">
          <span className="absolute left-1/2 top-[5%] -ml-[25px] -mt-[25px] grid size-[50px] place-items-center rounded-full bg-[var(--brass)] shadow-[0_6px_14px_-4px_rgb(168_117_42/0.7)] ring-[3px] ring-white">
            <span ref={vehicleIcon} className="grid place-items-center">
              <VehicleArt kind={vehicle} />
            </span>
          </span>
        </div>
      </div>

      <article onMouseEnter={hold} onMouseLeave={release} aria-live="polite" className="relative z-[3] mt-7 overflow-hidden rounded-[22px] border border-[var(--ink)]/10 bg-white py-5 pl-[26px] pr-[22px] shadow-[0_24px_50px_-28px_rgb(14_27_43/0.55)] before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-[var(--brass)]">
        <div key={`${stop.key}-${landedAt}`} className="animate-[rise-in_350ms_ease-out_both] motion-reduce:animate-none">
          <p className="flex items-center justify-between gap-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[#996a26]">
            <span>
              <span ref={dot} className={cx("mr-2 inline-block size-2 rounded-full align-[1px]", trip ? "bg-success" : "bg-muted")} />
              {trip ? "Next departure" : "Dates on request"} · {stop.place}
            </span>
            {length && <span className="tracking-[0.08em] text-muted">{length}</span>}
          </p>
          <h2 className="mt-2 font-display text-2xl font-extrabold leading-tight tracking-tight text-[var(--ink)] [text-wrap:balance]">{trip?.title ?? `Trips to ${stop.place}`}</h2>

          {trip && trip.dates.length > 0 ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              {trip.dates.map((d, k) => (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => {
                    st.current.auto = false;
                    setDateIdx(k);
                  }}
                  className={cx("rounded-[10px] border px-3 py-1.5 text-[13px] font-bold tabular-nums transition", k === dateIdx ? "border-[var(--brass)] bg-[var(--brass)] text-white" : "border-[var(--ink)]/10 bg-white text-[var(--ink)] hover:border-[var(--brass)]", k === 0 && k === dateIdx && "animate-[shine_900ms_ease] motion-reduce:animate-none")}
                >
                  {day(d.date)}
                </button>
              ))}
              {slot && (
                <span className="text-[13px] font-semibold text-[var(--ink)] sm:ml-auto">
                  {trip.groupSize ? `${slot.seatsLeft} of ${trip.groupSize} seats left` : `${slot.seatsLeft} seats left`}
                  {fast && <span className="ml-1.5 text-[var(--brass)]">Filling fast</span>}
                </span>
              )}
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">Tell us when you want to go and a consultant will find you a date.</p>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-[var(--ink)]/10 pt-3.5">
            {trip?.href.startsWith("/experiences/") && trip.priceFromPaise !== undefined ? (
              <p className="leading-tight">
                <span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-muted">From</span>
                <span className="font-display text-2xl font-extrabold tabular-nums text-[var(--ink)]">{rupees(trip.priceFromPaise)}</span>
                <span className="text-[13px] text-muted"> /person</span>
              </p>
            ) : (
              <span />
            )}
            <span className="flex items-center gap-4">
              <Link href={trip ? `${trip.href}#book` : stop.placeHref} className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ink)] px-5 py-3 text-sm font-bold text-white transition hover:bg-[var(--brass)]">
                {trip ? "See dates & book" : "See trips"} <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link href={`/callback?interest=${encodeURIComponent(trip?.title ?? stop.place)}`} className="text-sm font-bold text-[var(--brass)] hover:underline">
                {trip ? "Plan with us" : "Ask for dates"}
              </Link>
            </span>
          </div>
        </div>
      </article>

      <div role="tablist" aria-label="Destinations" onMouseLeave={release} className="mt-4 flex gap-1 overflow-x-auto border-b border-[var(--ink)]/10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {stops.map((s, k) => {
          const on = k === active;
          return (
            <button key={s.key} type="button" role="tab" aria-selected={on} onClick={() => choose(k)} onMouseEnter={() => peek(k)} className="relative flex-[1_0_auto] px-3 pb-3 pt-2.5 text-center">
              <span className={cx("block text-sm font-bold", on ? "text-[var(--brass)]" : "text-[var(--ink)]")}>{s.place}</span>
              <span className="mt-0.5 block text-xs tabular-nums text-muted">{s.trip?.href.startsWith("/experiences/") && s.trip.priceFromPaise !== undefined ? `from ${rupees(s.trip.priceFromPaise)}` : "on request"}</span>
              {on && <span aria-hidden className="absolute inset-x-3 -bottom-px h-0.5 rounded bg-[var(--brass)]" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The three ways we take people, drawn like the plane: one bold white shape on the brass badge, details cut out so the
 * brass shows through. The parts that move while travelling are separate (wheels, waves, smoke, speed lines).
 */
function VehicleArt({ kind }: { kind: Vehicle }) {
  if (kind === "bus")
    return (
      <svg viewBox="0 0 24 24" className="veh-bus size-[30px] overflow-visible">
        <g className="veh-speed" fill="none" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" opacity="0">
          <path d="M-3.5 8.5h3M-5 11.5h4.5M-3.5 14.5h3" />
        </g>
        <g className="veh-body">
          {/* coach body with the windscreen raked forward; windows, door and headlight cut out */}
          <path
            fillRule="evenodd"
            fill="#ffffff"
            d="M3.6 4.5h13.1c1 0 1.9.6 2.4 1.5l2.3 4.4c.2.4.3.8.3 1.2v4.2c0 .7-.6 1.2-1.2 1.2H2.9c-.7 0-1.2-.5-1.2-1.2V6.4c0-1 .8-1.9 1.9-1.9zM3.6 6.6v3.6h3.1V6.6zM7.8 6.6v3.6h3.1V6.6zM12 6.6v3.6h3.1V6.6zM16.3 6.6v3.6h3.9l-1.6-3.1c-.2-.3-.5-.5-.9-.5zM16.6 11.6v3.4h1.5v-3.4zM20.4 12.6h1.2v1.2h-1.2z"
          />
          <path d="M1.7 12.2h14.2" stroke="#a8752a" strokeWidth="0.7" />
        </g>
        {[6.4, 17.4].map((cx) => (
          <g key={cx} className="veh-wheel">
            <circle cx={cx} cy="17.2" r="2.55" fill="#ffffff" stroke="#a8752a" strokeWidth="1.1" />
            <circle cx={cx} cy="17.2" r="0.95" fill="#a8752a" />
            <path d={`M${cx - 1.7} 17.2h3.4`} stroke="#a8752a" strokeWidth="0.5" />
          </g>
        ))}
      </svg>
    );
  if (kind === "ship")
    return (
      <svg viewBox="0 0 24 24" className="veh-ship size-[30px] overflow-visible">
        <g className="veh-smoke" fill="#ffffff">
          <circle cx="15.4" cy="2.6" r="1" opacity="0" />
          <circle cx="15.4" cy="2.6" r="1" opacity="0" />
        </g>
        <g className="veh-hull">
          {/* raked funnel with a brass band */}
          <path fillRule="evenodd" fill="#ffffff" d="M13.4 8.3l.6-3.6c.1-.4.4-.7.8-.7h1.6c.5 0 .8.4.7.9l-.6 3.4zM13.9 6.1l.2-.9h2.6l-.2.9z" />
          {/* upper deck with its bridge windows */}
          <path fillRule="evenodd" fill="#ffffff" d="M7.6 11V9.1c0-.5.4-.9.9-.9h8.6c.4 0 .7.2.8.6l.9 2.2zM9 9.3v.9h7.6v-.9z" />
          {/* main deck with a row of portholes */}
          <path
            fillRule="evenodd"
            fill="#ffffff"
            d="M4.2 13.9v-2.3c0-.5.4-.9.9-.9h14.4c.4 0 .7.2.8.6l1 2.6zM6.4 12.3a.55.55 0 1 0 1.1 0 .55.55 0 1 0-1.1 0zM8.7 12.3a.55.55 0 1 0 1.1 0 .55.55 0 1 0-1.1 0zM11 12.3a.55.55 0 1 0 1.1 0 .55.55 0 1 0-1.1 0zM13.3 12.3a.55.55 0 1 0 1.1 0 .55.55 0 1 0-1.1 0zM15.6 12.3a.55.55 0 1 0 1.1 0 .55.55 0 1 0-1.1 0z"
          />
          {/* hull with a pointed bow and a brass waterline */}
          <path fillRule="evenodd" fill="#ffffff" d="M1.4 14.4h21.9l-2.9 4.2c-.3.4-.7.6-1.2.6H4.6c-.5 0-.9-.2-1.2-.6zM3.3 16.6h17.8l-.5.8H3.9z" />
        </g>
        <g className="veh-waves">
          <path d="M-4 21.2c1.2 0 1.2-.9 2.4-.9s1.2.9 2.4.9 1.2-.9 2.4-.9 1.2.9 2.4.9 1.2-.9 2.4-.9 1.2.9 2.4.9 1.2-.9 2.4-.9 1.2.9 2.4.9 1.2-.9 2.4-.9 1.2.9 2.4.9 1.2-.9 2.4-.9 1.2.9 2.4.9 1.2-.9 2.4-.9 1.2.9 2.4.9" fill="none" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" opacity="0.85" />
        </g>
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" className="size-[26px] fill-white">
      <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z" transform="rotate(90 12 12)" />
    </svg>
  );
}
