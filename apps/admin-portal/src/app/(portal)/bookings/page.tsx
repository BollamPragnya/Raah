"use client";

import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import {
  CalendarDays,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Home,
  Search,
  Square,
  X,
} from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Alert, Skeleton } from "@/components/ui/kit";
import { useValidatedSearch } from "@/hooks/use-validated-search";
import { api, errorText } from "@/lib/api";
import { dateTime, rupees, statusLabel } from "@/lib/format";
import type { StaffBooking } from "@/types/staff";
import "./bookings.css";

const STATUSES = [
  "HELD",
  "PAYMENT_PENDING",
  "CONFIRMED",
  "FULFILLED",
  "COMPLETED",
  "EXPIRED",
  "CANCELLED",
  "REFUNDED",
];

const TABS = [
  { status: "", label: "All bookings" },
  { status: "COMPLETED", label: "Completed" },
  { status: "EXPIRED", label: "Expired" },
  { status: "REFUNDED", label: "Refunded" },
  { status: "FULFILLED", label: "Fulfilled" },
];

type BookingPage = { items: StaffBooking[]; total: number; pageSize: number };
const PAGE_SIZE = 20;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  return `"${(/^[=+@\-\t\r]/.test(text) ? "'" + text : text).replace(/"/g, '""')}"`;
};

export default function BookingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <BookingsPageContent />
    </Suspense>
  );
}

function BookingsPageContent() {
  const searchParams = useSearchParams();
  const [status, setStatus] = useState("");
  const [business, setBusiness] = useState("");
  const [page, setPage] = useState(1);
  const search = useValidatedSearch("booking", searchParams.get("q") ?? "", () => setPage(1));
  const [range, setRange] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string>();
  const [selectedRefs, setSelectedRefs] = useState<Set<string>>(new Set());
  const [copiedRefs, setCopiedRefs] = useState(false);

  const invalidDates = range === "custom" && Boolean(from && to && from > to);
  const dates =
    range === "custom"
      ? { from, to }
      : range
      ? {
          from: new Date(Date.parse(today()) - (Number(range) - 1) * 86400000)
            .toISOString()
            .slice(0, 10),
          to: today(),
        }
      : { from: "", to: "" };

  const filters = {
    q: search.applied || undefined,
    tenantId: business || undefined,
    from:
      dates.from && !invalidDates
        ? new Date(`${dates.from}T00:00:00+05:30`).toISOString()
        : undefined,
    to:
      dates.to && !invalidDates
        ? new Date(`${dates.to}T23:59:59.999+05:30`).toISOString()
        : undefined,
  };

  const query = useQuery({
    queryKey: ["bookings", filters, status, page],
    queryFn: () =>
      api<BookingPage>("admin/bookings", {
        query: { ...filters, status: status || undefined, page, pageSize: PAGE_SIZE },
      }),
    placeholderData: keepPreviousData,
    enabled: !invalidDates,
  });

  const counts = useQueries({
    queries: TABS.map((tab) => ({
      queryKey: ["booking-tab-count", filters, tab.status],
      queryFn: () =>
        api<BookingPage>("admin/bookings", {
          query: { ...filters, status: tab.status || undefined, page: 1, pageSize: 1 },
        }),
      enabled: !invalidDates,
    })),
  });

  const businesses = useQuery({ queryKey: ["tenants", "all-for-filter"], queryFn: () => api<{ items: Array<{ id: string; name: string; type: string }> }>("admin/tenants", { query: {} }), staleTime: 5 * 60_000 });
  const total = query.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const changeStatus = (value: string) => {
    setStatus(value);
    setPage(1);
    setSelectedRefs(new Set());
  };

  // Selection Logic
  const visibleItems = query.data?.items ?? [];
  const allCurrentSelected =
    visibleItems.length > 0 && visibleItems.every((item) => selectedRefs.has(item.ref));

  const toggleSelectAll = () => {
    const next = new Set(selectedRefs);
    if (allCurrentSelected) {
      for (const item of visibleItems) {
        next.delete(item.ref);
      }
    } else {
      for (const item of visibleItems) {
        next.add(item.ref);
      }
    }
    setSelectedRefs(next);
  };

  const toggleSelect = (ref: string) => {
    const next = new Set(selectedRefs);
    if (next.has(ref)) {
      next.delete(ref);
    } else {
      next.add(ref);
    }
    setSelectedRefs(next);
  };

  const copySelectedRefs = async () => {
    if (selectedRefs.size === 0) return;
    const text = Array.from(selectedRefs).join(", ");
    await navigator.clipboard.writeText(text);
    setCopiedRefs(true);
    setTimeout(() => setCopiedRefs(false), 2500);
  };

  // Export Bookings (Selected or Filtered)
  async function exportBookings(onlySelected = false) {
    setExporting(true);
    setExportError(undefined);
    try {
      let rows: StaffBooking[] = [];
      if (onlySelected && selectedRefs.size > 0) {
        rows = visibleItems.filter((b) => selectedRefs.has(b.ref));
      } else {
        for (let current = 1; ; current++) {
          const batch = await api<BookingPage>("admin/bookings", {
            query: { ...filters, status: status || undefined, page: current, pageSize: 100 },
          });
          rows.push(...batch.items);
          if (rows.length >= batch.total || !batch.items.length) break;
        }
      }

      const csv = [
        ["Reference", "Trip", "Contact", "Sold by", "Website", "Created", "Status", "Risk", "Total INR"],
        ...rows.map((b) => [
          b.ref,
          b.items.map((item) => item.title).join(" / "),
          b.contact.phone || b.contact.email || "",
          b.business && b.business.type !== "PLATFORM" ? b.business.name : "Raah Direct",
          b.business?.hostname ?? "",
          b.createdAt,
          statusLabel(b.status),
          b.fraudDecision || "",
          (b.totalPaise / 100).toFixed(2),
        ]),
      ]
        .map((row) => row.map(csvCell).join(","))
        .join("\r\n");

      const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `bookings-${onlySelected ? "selected-" : ""}${today()}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(errorText(error));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="bookings-workspace relative pb-16">
      <title>Bookings | Raah Ops</title>
      <nav className="bookings-breadcrumb" aria-label="Booking breadcrumb">
        <Link href="/" aria-label="Home">
          <Home size={17} />
        </Link>
        <span>/</span>
        <span>Operations</span>
        <span>/</span>
        <strong>Bookings</strong>
      </nav>

      <header className="bookings-heading">
        <div>
          <h1>Bookings</h1>
          <p>Manage and track every reservation</p>
        </div>
        <button
          className="bookings-export cursor-pointer"
          onClick={() => exportBookings(false)}
          disabled={exporting || invalidDates}
        >
          <Download size={19} />
          {exporting ? "Exporting..." : "Export All"}
        </button>
      </header>

      <div className="bookings-tabs" role="group" aria-label="Booking status filters">
        {TABS.map((tab, index) => (
          <button
            key={tab.status}
            aria-pressed={status === tab.status}
            onClick={() => changeStatus(tab.status)}
            className="cursor-pointer"
          >
            {tab.label}
            <span className={`booking-count count-${tab.status.toLowerCase() || "all"}`}>
              {counts[index].data?.total ?? "—"}
            </span>
          </button>
        ))}
      </div>

      {exportError && <Alert>{exportError}</Alert>}

      <section className="bookings-panel" aria-label="Reservations">
        <div className="bookings-filterbar">
          <label className="bookings-search">
            <Search size={19} />
            <input
              aria-label="Search bookings"
              placeholder="Search reference, phone or email"
              maxLength={60}
              {...search.inputProps}
            />
          </label>
          <select
            aria-label="Booking status"
            value={status}
            onChange={(event) => changeStatus(event.target.value)}
          >
            <option value="">All statuses</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusLabel(value)}
              </option>
            ))}
          </select>
          <select
            aria-label="Sold by"
            value={business}
            onChange={(event) => {
              setBusiness(event.target.value);
              setPage(1);
              setSelectedRefs(new Set());
            }}
          >
            <option value="">All businesses</option>
            {businesses.data?.items.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <label className="bookings-date-select">
            <CalendarDays size={18} />
            <select
              aria-label="Booking date range"
              value={range}
              onChange={(event) => {
                setRange(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Select date range</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="custom">Custom dates</option>
            </select>
          </label>
        </div>

        {search.error && (
          <p className="admin-search-error" role="alert">
            {search.error}
          </p>
        )}

        {range === "custom" && (
          <div className="bookings-custom-dates">
            <label>
              From
              <input
                type="date"
                aria-label="Booking date from"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label>
              To
              <input
                type="date"
                aria-label="Booking date to"
                value={to}
                min={from || undefined}
                onChange={(event) => {
                  setTo(event.target.value);
                  setPage(1);
                }}
              />
            </label>
            {invalidDates && <p role="alert">End date must be on or after the start date.</p>}
          </div>
        )}

        {query.isLoading ? (
          <div className="bookings-loading">
            <Skeleton className="h-10" />
            <Skeleton className="h-48" />
          </div>
        ) : query.error ? (
          <div className="bookings-loading">
            <Alert>{errorText(query.error)}</Alert>
          </div>
        ) : (
          <div className="bookings-table-scroll" aria-busy={query.isFetching}>
            <table className="bookings-table">
              <thead>
                <tr>
                  <th className="w-10 text-center">
                    <input
                      type="checkbox"
                      aria-label="Select all bookings on current page"
                      checked={allCurrentSelected}
                      onChange={toggleSelectAll}
                      className="cursor-pointer rounded border-gray-300 accent-primary"
                    />
                  </th>
                  <th>Reference</th>
                  <th>Trip</th>
                  <th>Contact</th>
                  <th>Sold by</th>
                  <th>Created</th>
                  <th>Status</th>
                  <th>Risk</th>
                  <th className="booking-amount">Total</th>
                  <th aria-label="View booking details" />
                </tr>
              </thead>
              <tbody>
                {query.data?.items.length ? (
                  query.data.items.map((booking) => {
                    const isSelected = selectedRefs.has(booking.ref);
                    return (
                      <tr
                        key={booking.id}
                        className={isSelected ? "bg-primary-soft/30 transition-colors" : ""}
                      >
                        <td className="w-10 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Select booking ${booking.ref}`}
                            checked={isSelected}
                            onChange={() => toggleSelect(booking.ref)}
                            className="cursor-pointer rounded border-gray-300 accent-primary"
                          />
                        </td>
                        <td>
                          <Link className="booking-ref" href={`/bookings/${booking.ref}`}>
                            {booking.ref}
                          </Link>
                        </td>
                        <td>
                          {booking.items[0]?.title || "—"}
                          {booking.items.length > 1 && (
                            <small>+{booking.items.length - 1} more</small>
                          )}
                        </td>
                        <td>{booking.contact.phone || booking.contact.email || "—"}</td>
                        <td>
                          {booking.business && booking.business.type !== "PLATFORM" ? (
                            <>
                              {booking.business.name}
                              <small>{booking.business.hostname ?? statusLabel(booking.business.type)}</small>
                            </>
                          ) : (
                            "Raah Direct"
                          )}
                        </td>
                        <td>{dateTime(booking.createdAt)}</td>
                        <td>
                          <span
                            className={`booking-status status-${booking.status.toLowerCase()}`}
                          >
                            {statusLabel(booking.status)}
                          </span>
                        </td>
                        <td>
                          {booking.fraudDecision && booking.fraudDecision !== "ALLOW" ? (
                            <span className="booking-risk">
                              {statusLabel(booking.fraudDecision)}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="booking-amount">{rupees(booking.totalPaise)}</td>
                        <td className="booking-action">
                          <Link
                            href={`/bookings/${booking.ref}`}
                            aria-label={`View booking ${booking.ref}`}
                          >
                            <ChevronRight size={17} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={10} className="bookings-empty">
                      <Search size={26} />
                      <h2>No bookings match</h2>
                      <p>Try another reference, status or date range.</p>
                      <button
                        onClick={() => {
                          search.reset();
                          setStatus("");
                          setBusiness("");
                          setRange("");
                          setFrom("");
                          setTo("");
                          setPage(1);
                        }}
                      >
                        Clear filters
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <footer className="bookings-pagination">
          <p>
            Showing {total ? (page - 1) * PAGE_SIZE + 1 : 0}–
            {Math.min(page * PAGE_SIZE, total)} of {total} bookings
          </p>
          <nav aria-label="Booking pagination">
            <button
              aria-label="Previous bookings page"
              disabled={page <= 1 || query.isFetching}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <span aria-current="page">{page}</span>
            <button
              aria-label="Next bookings page"
              disabled={page >= pages || query.isFetching}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </nav>
        </footer>
      </section>

      {/* Floating Enterprise Bulk Actions Dock */}
      {selectedRefs.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-foreground text-white px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-4 border border-white/10 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center gap-2 pr-3 border-r border-white/20">
            <CheckSquare size={16} className="text-primary" />
            <span className="font-bold text-xs">
              {selectedRefs.size} booking{selectedRefs.size > 1 ? "s" : ""} selected
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => exportBookings(true)}
              disabled={exporting}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold transition cursor-pointer"
            >
              <Download size={13} />
              Export Selected
            </button>

            <button
              type="button"
              onClick={copySelectedRefs}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold transition cursor-pointer"
            >
              {copiedRefs ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              {copiedRefs ? "Copied!" : "Copy References"}
            </button>

            <button
              type="button"
              onClick={() => setSelectedRefs(new Set())}
              className="p-1 rounded-md text-white/60 hover:text-white hover:bg-white/10 transition cursor-pointer ml-1"
              title="Deselect All"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
