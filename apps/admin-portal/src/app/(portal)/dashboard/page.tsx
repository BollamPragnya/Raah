"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays, Download, IndianRupee, Plane, TrendingDown, TrendingUp, UserCheck, UsersRound } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentType, type ReactNode } from "react";
import { Alert, Skeleton, cx } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { compactRupees, date, longDay, plural, rupees, shortDay, statusLabel } from "@/lib/format";
import type { Lead, StaffBooking } from "@/types/staff";
import "./dashboard.css";

interface Dashboard {
  range: { from: string; to: string };
  totals: { bookings: number; gmvPaise: number; refundedPaise: number; started: number; confirmed: number; conversionPct: number; leads: number; customers: number };
  gmvDaily: Array<{ day: string; bookings: number; gmv_paise: number }>;
  bookingStatus: Record<string, number>;
}

const DAY = 86_400_000;
const istDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const greeting = () => { const h = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" })); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const travellerName = (b: StaffBooking) => { const t = b.travellers[0]; return t ? `${t.firstName} ${t.lastName}`.trim() : b.contact.email || b.contact.phone || "Guest"; };
const ago = (iso: string) => { const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60_000)); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
const BOOKING_PILL: Record<string, string> = { CONFIRMED: "blue", FULFILLED: "blue", COMPLETED: "green", HELD: "amber", PAYMENT_PENDING: "amber", CANCELLED: "red", EXPIRED: "red", REFUNDED: "red" };
const LEAD_PILL: Record<string, string> = { NEW: "blue", CONTACTED: "grey", QUOTED: "amber", WON: "green", LOST: "red" };

export default function DashboardPage() {
  const { user, can } = useSession();
  const [days, setDays] = useState(7);
  const range = (offset: number) => ({ from: istDay(Date.now() - (offset + days - 1) * DAY), to: istDay(Date.now() - offset * DAY) });
  // Changing the period keeps the previous figures on screen (dimmed) instead of flashing a skeleton.
  const q = useQuery({ queryKey: ["dashboard", days], placeholderData: keepPreviousData, queryFn: () => api<Dashboard>("admin/reports/dashboard", { query: range(0) }) });
  const previous = useQuery({ queryKey: ["dashboard-previous", days], queryFn: () => api<Dashboard>("admin/reports/dashboard", { query: range(days) }) });
  const d = q.data;
  const p = previous.data?.totals;
  const firstName = (user?.name ?? "").split(" ")[0] || "there";

  function exportReport() {
    if (!d) return;
    const rows = [["Date", "Bookings", "Booking value (INR)"], ...d.gmvDaily.map((r) => [r.day.slice(0, 10), r.bookings, Number(r.gmv_paise) / 100])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `dashboard-${d.range.from}-${d.range.to}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="dash">
      <title>Dashboard | Raah Ops</title>
      <header className="dash-head">
        <div>
          <p className="dash-eyebrow">Overview</p>
          <h1>{greeting()}, {firstName}</h1>
          <p>Here&apos;s what&apos;s moving across your travel business {days === 7 ? "this week" : `in the last ${days} days`}.</p>
        </div>
        <div className="dash-head-actions">
          <label className="dash-period"><CalendarDays size={17} aria-hidden /><select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label>
          <button className="dash-primary" onClick={exportReport} disabled={!d}><Download size={17} aria-hidden />Export report</button>
        </div>
      </header>

      {q.isLoading ? <div className="dash-kpis">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36" />)}</div> : q.error || !d ? <Alert>{errorText(q.error)}</Alert> : (
        <div className={cx("dash-body", q.isPlaceholderData && "is-stale")}>
          <section className="dash-kpis" aria-label="Key figures">
            <Kpi href="/bookings" label="Total bookings" value={d.totals.bookings.toLocaleString("en-IN")} icon={Plane} tone="blue" current={d.totals.bookings} previous={p?.bookings} />
            <Kpi href={can("ADMIN", "OPS_MANAGER", "CONSULTANT") ? "/leads" : undefined} label="Total leads" value={d.totals.leads.toLocaleString("en-IN")} icon={UsersRound} tone="orange" current={d.totals.leads} previous={p?.leads} />
            <Kpi href="/payments" label="Total revenue" value={rupees(d.totals.gmvPaise)} icon={IndianRupee} tone="dark" current={d.totals.gmvPaise} previous={p?.gmvPaise} />
            <Kpi label="Active customers" value={d.totals.customers.toLocaleString("en-IN")} icon={UserCheck} tone="green" current={d.totals.customers} previous={p?.customers} />
          </section>

          <div className="dash-row dash-row-charts">
            <TrendCard data={d} />
            <StatusCard counts={d.bookingStatus} />
          </div>

          <UpcomingDepartures />

          <div className="dash-row dash-row-lists">
            <RecentBookings />
            {can("ADMIN", "OPS_MANAGER", "CONSULTANT") && <RecentLeads />}
          </div>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, icon: Icon, tone, current, previous, href }: { label: string; value: string; icon: ComponentType<{ size?: number }>; tone: string; current: number; previous?: number; href?: string }) {
  const delta = previous ? Math.round(((current - previous) / previous) * 100) : undefined;
  const body = <>
    <div className="dash-kpi-top"><p>{label}</p><span className="dash-kpi-icon" aria-hidden><Icon size={19} /></span></div>
    <p className="dash-kpi-value">{value}</p>
    <p className="dash-kpi-trend">{delta !== undefined ? <><strong className={delta < 0 ? "is-down" : ""}>{delta < 0 ? <TrendingDown size={13} aria-hidden /> : <TrendingUp size={13} aria-hidden />}{Math.abs(delta)}%</strong> vs previous period</> : previous === 0 && current > 0 ? "New this period" : "No change vs previous period"}</p>
  </>;
  return href ? <Link href={href} className={`dash-kpi tone-${tone}`}>{body}</Link> : <div className={`dash-kpi tone-${tone}`}>{body}</div>;
}

/** Steps of 1, 2, 2.5 or 5 so the axis reads in round numbers. */
function niceMax(max: number) {
  if (max <= 0) return 4;
  const raw = max / 4, base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * base).find((s) => s >= raw) ?? 10 * base;
  return Math.max(4, Math.ceil(step) * 4);
}

function TrendCard({ data }: { data: Dashboard }) {
  const [metric, setMetric] = useState<"bookings" | "revenue">("bookings");
  const byDay = new Map(data.gmvDaily.map((r) => [r.day.slice(0, 10), r]));
  const start = Date.parse(`${data.range.from.slice(0, 10)}T00:00:00Z`), end = Date.parse(`${data.range.to.slice(0, 10)}T00:00:00Z`);
  const bars = Array.from({ length: Math.round((end - start) / DAY) + 1 }, (_, i) => {
    const day = new Date(start + i * DAY).toISOString().slice(0, 10);
    const r = byDay.get(day);
    return { day, bookings: Number(r?.bookings ?? 0), revenue: Number(r?.gmv_paise ?? 0) };
  });
  const values = bars.map((b) => b[metric]);
  const top = niceMax(Math.max(...values));
  const fmt = metric === "bookings" ? (n: number) => String(n) : compactRupees;
  const every = Math.ceil(bars.length / 8);
  const showValues = bars.length <= 14;

  return (
    <section className="dash-card dash-trend" aria-labelledby="trend-title">
      <div className="dash-card-head">
        <div><h2 id="trend-title">Booking trends</h2><p>Daily {metric === "bookings" ? "confirmed bookings" : "booking value"}, {shortDay(data.range.from)} – {shortDay(data.range.to)}</p></div>
        <div className="dash-toggle" role="group" aria-label="Chart metric">
          <button aria-pressed={metric === "bookings"} onClick={() => setMetric("bookings")}>Bookings</button>
          <button aria-pressed={metric === "revenue"} onClick={() => setMetric("revenue")}>Revenue</button>
        </div>
      </div>
      <div className="dash-chart">
        <div className="dash-chart-axis" aria-hidden><div>{[0, 1, 2, 3, 4].map((i) => <span key={i} style={{ bottom: `${i * 25}%` }}>{fmt((top / 4) * i)}</span>)}</div></div>
        <div className="dash-chart-plot">
          <div className="dash-grid" aria-hidden>{[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ bottom: `${i * 25}%` }} />)}</div>
          <ol className="dash-bars" style={{ gap: bars.length > 40 ? 2 : bars.length > 14 ? 5 : 14 }}>
            {bars.map((b, i) => {
              const v = b[metric];
              return (
                <li key={b.day} className={cx(i === bars.length - 1 && "is-latest")} title={`${longDay(b.day)}: ${metric === "bookings" ? plural(v, "booking") : rupees(v)}`}>
                  <div className="dash-bar-track">
                    <div className="dash-bar" style={{ height: `${(v / top) * 100}%` }}>{showValues && <span>{fmt(v)}</span>}</div>
                  </div>
                  <small aria-hidden>{(bars.length - 1 - i) % every === 0 ? shortDay(b.day) : ""}</small>
                  <span className="sr-only">{longDay(b.day)}: {metric === "bookings" ? plural(v, "booking") : rupees(v)}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}

function StatusCard({ counts }: { counts: Record<string, number> }) {
  const n = (...keys: string[]) => keys.reduce((s, k) => s + (counts[k] ?? 0), 0);
  const parts = [
    { label: "Confirmed", value: n("CONFIRMED", "FULFILLED"), color: "#1f5eff" },
    { label: "Pending", value: n("HELD", "PAYMENT_PENDING"), color: "#ffb340" },
    { label: "Cancelled", value: n("CANCELLED", "EXPIRED", "REFUNDED"), color: "#ff6a2b" },
    { label: "Completed", value: n("COMPLETED"), color: "#0f1c3f" },
  ];
  const total = parts.reduce((s, x) => s + x.value, 0);
  const R = 62, C = 2 * Math.PI * R, gap = total && parts.filter((x) => x.value).length > 1 ? 4 : 0;
  let offset = 0;
  return (
    <section className="dash-card dash-status" aria-labelledby="status-title">
      <div className="dash-card-head"><div><h2 id="status-title">Booking status</h2><p>All bookings this period</p></div></div>
      <div className="dash-donut">
        <svg viewBox="0 0 160 160" role="img" aria-label={parts.map((x) => `${x.label} ${x.value}`).join(", ")}>
          <circle cx="80" cy="80" r={R} fill="none" stroke="#eef1f6" strokeWidth="20" />
          {total > 0 && parts.map((x) => {
            const len = (x.value / total) * C;
            const seg = <circle key={x.label} cx="80" cy="80" r={R} fill="none" stroke={x.color} strokeWidth="20" strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 80 80)" />;
            offset += len;
            return x.value ? seg : null;
          })}
        </svg>
        <div className="dash-donut-center"><strong>{total.toLocaleString("en-IN")}</strong><span>bookings</span></div>
      </div>
      <ul className="dash-legend">
        {parts.map((x) => <li key={x.label}><i style={{ background: x.color }} aria-hidden />{x.label}<strong>{x.value}</strong><span>{total ? Math.round((x.value / total) * 100) : 0}%</span></li>)}
      </ul>
    </section>
  );
}

function UpcomingDepartures() {
  const q = useQuery({ queryKey: ["dashboard-upcoming"], queryFn: () => api<{ items: StaffBooking[] }>("admin/bookings", { query: { upcoming: true, page: 1, pageSize: 3 } }) });
  const [today] = useState(() => Date.parse(`${istDay(Date.now())}T00:00:00Z`));
  return (
    <section aria-labelledby="departures-title">
      <div className="dash-section-head"><h2 id="departures-title">Upcoming departures</h2><Link href="/bookings">View all bookings <ArrowRight size={15} aria-hidden /></Link></div>
      {q.isLoading ? <div className="dash-trips">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}</div> : q.error ? <Alert>{errorText(q.error)}</Alert> : !q.data?.items.length ? <div className="dash-card dash-empty">No confirmed trips are departing soon.</div> : (
        <div className="dash-trips">
          {q.data.items.map((b, i) => {
            const inDays = b.tripStartDate ? Math.round((Date.parse(`${b.tripStartDate.slice(0, 10)}T00:00:00Z`) - today) / DAY) : null;
            return (
              <Link key={b.id} href={`/bookings/${b.ref}`} className="dash-trip">
                <div className="dash-trip-art"><Scene index={i} />{inDays !== null && <span>{inDays <= 0 ? "Departs today" : inDays === 1 ? "Departs tomorrow" : `Departs in ${inDays} days`}</span>}</div>
                <div className="dash-trip-body">
                  <p className="dash-trip-meta"><code>{b.ref}</code><span>{date(b.tripStartDate)}</span></p>
                  <p className="dash-trip-title"><Plane size={15} aria-hidden /><strong>{b.items[0]?.title ?? "Trip"}</strong></p>
                  <p className="dash-trip-who">{travellerName(b)} · {plural(b.travellers.length || 1, "traveller")}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ListCard({ title, href, children }: { title: string; href: string; children: ReactNode }) {
  return <section className="dash-card dash-list"><div className="dash-card-head"><h2>{title}</h2><Link href={href}>View all</Link></div>{children}</section>;
}

function RecentBookings() {
  const q = useQuery({ queryKey: ["dashboard-recent-bookings"], queryFn: () => api<{ items: StaffBooking[] }>("admin/bookings", { query: { page: 1, pageSize: 3 } }) });
  return (
    <ListCard title="Recent bookings" href="/bookings">
      {q.isLoading ? <Skeleton className="h-48" /> : q.error ? <Alert>{errorText(q.error)}</Alert> : !q.data?.items.length ? <p className="dash-empty">No bookings yet.</p> : (
        <ul>{q.data.items.map((b, i) => (
          <li key={b.id}><Link href={`/bookings/${b.ref}`}>
            <span className="dash-thumb" aria-hidden><Scene index={i} /></span>
            <span className="dash-list-main"><strong>{travellerName(b)}</strong><small>{b.items[0]?.title ?? "Booking"} · <code>{b.ref}</code></small></span>
            <span className="dash-list-end"><strong>{rupees(b.totalPaise)}</strong><em className={`dash-pill pill-${BOOKING_PILL[b.status] ?? "grey"}`}>{statusLabel(b.status)}</em></span>
          </Link></li>
        ))}</ul>
      )}
    </ListCard>
  );
}

function RecentLeads() {
  const q = useQuery({ queryKey: ["dashboard-recent-leads"], queryFn: () => api<{ items: Lead[] }>("ops/leads", { query: { page: 1, pageSize: 3 } }) });
  return (
    <ListCard title="Recent leads" href="/leads">
      {q.isLoading ? <Skeleton className="h-48" /> : q.error ? <Alert>{errorText(q.error)}</Alert> : !q.data?.items.length ? <p className="dash-empty">No leads yet.</p> : (
        <ul>{q.data.items.map((l, i) => (
          <li key={l.id}><Link href={`/leads/${l.id}`}>
            <span className={`dash-avatar tint-${i % 3}`} aria-hidden>{(l.name ?? l.phone).split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase()}</span>
            <span className="dash-list-main"><strong>{l.name ?? "Unknown"}</strong><small>{l.productTitle ?? l.destinationInterest ?? statusLabel(l.source)} · {ago(l.createdAt)}</small></span>
            <span className="dash-list-end"><em className={`dash-pill pill-${LEAD_PILL[l.status] ?? "grey"}`}>{statusLabel(l.status)}</em></span>
          </Link></li>
        ))}</ul>
      )}
    </ListCard>
  );
}

/** Flat skyline illustrations so trip cards have a picture without depending on product images. */
function Scene({ index }: { index: number }) {
  const s = index % 3;
  if (s === 0) return (
    <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width="360" height="150" fill="#f6a98a" /><rect y="70" width="360" height="80" fill="#f28c75" />
      <circle cx="285" cy="45" r="26" fill="#fde7cf" />
      <path d="M0 95h40v-30h25v30h30v-10h20v65H0z" fill="#d9726a" /><path d="M250 150v-60h35v-25h30v25h45v60z" fill="#d9726a" />
      <circle cx="92" cy="92" r="30" fill="none" stroke="#4a2c46" strokeWidth="4" /><path d="M92 92l-16 58M92 92l16 58M92 62v60M62 92h60" stroke="#4a2c46" strokeWidth="2.5" />
      <path d="M150 150V70l12-28 12 28v80z" fill="#4a2c46" /><circle cx="162" cy="78" r="6" fill="#fde7cf" /><path d="M174 150v-38h70v38z" fill="#5b3555" />
      <rect y="140" width="360" height="10" fill="#3b2238" />
    </svg>
  );
  if (s === 1) return (
    <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width="360" height="150" fill="#ffd38a" /><rect y="80" width="360" height="70" fill="#f8b968" />
      <circle cx="110" cy="50" r="24" fill="#fff1d0" />
      <path d="M10 150V80h25v70zM40 150V68h28v82zM72 150V90h22v60zM240 150V62h26v88zM272 150V86h30v64zM306 150V72h32v78z" fill="#e3995a" />
      <path d="M168 150l12-140 12 140z" fill="#5a3324" /><path d="M210 150l12-92 26 92z" fill="#6b3d2a" /><path d="M222 58v92" stroke="#3d2219" strokeWidth="2" />
      <rect y="142" width="360" height="8" fill="#c7743c" />
    </svg>
  );
  return (
    <svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width="360" height="150" fill="#6c5fb5" /><rect y="75" width="360" height="75" fill="#5d4fa3" />
      <circle cx="75" cy="22" r="22" fill="#ffcf6b" />
      <path d="M0 150V90h28v60zM300 150V78h26v72zM330 150V96h30v54z" fill="#7d6fc4" />
      <path d="M120 60h160l-6 10H126z" fill="#2c2350" /><path d="M140 70h18l-4 80h-10zM190 70h18l-3 80h-12zM240 70h18l-4 80h-10z" fill="#2c2350" />
      <path d="M48 70l14 14-6 66h-4l-6-66zM300 70l14 14-6 66h-4l-6-66z" fill="#2c2350" /><path d="M40 70h30l-15 16zM292 70h30l-15 16z" fill="#2c2350" />
      <rect y="142" width="360" height="8" fill="#241c45" />
    </svg>
  );
}
