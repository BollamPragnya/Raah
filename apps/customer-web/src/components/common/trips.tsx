"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Alert, Badge, BOOKING_TONE, Card, Empty, Loading } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import type { Booking } from "@/types/api";

const BUCKETS = [
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
  { id: "cancelled", label: "Cancelled" },
] as const;

export function Trips() {
  const [bucket, setBucket] = useState<(typeof BUCKETS)[number]["id"]>("upcoming");
  const q = useQuery({ queryKey: ["trips", bucket], queryFn: () => api<{ items: Booking[]; total: number }>("me/trips", { query: { bucket } }) });
  const pending = useQuery({ queryKey: ["pending-booking"], queryFn: () => api<Booking | null>("bookings/pending") });

  return (
    <div className="space-y-5">
      {pending.data && (
        <Alert tone="warning">
          Booking {pending.data.ref} is waiting for payment.{" "}
          <Link href="/checkout" className="font-semibold underline">
            Complete payment
          </Link>
        </Alert>
      )}
      <div role="tablist" aria-label="Trips" className="flex gap-2">
        {BUCKETS.map((b) => (
          <button key={b.id} role="tab" aria-selected={bucket === b.id} onClick={() => setBucket(b.id)} className={`rounded-full px-4 py-1.5 text-sm font-medium ${bucket === b.id ? "bg-primary text-primary-fg" : "bg-surface-2 text-muted hover:text-foreground"}`}>
            {b.label}
          </button>
        ))}
      </div>
      {q.isLoading ? (
        <Loading className="h-32" />
      ) : q.error ? (
        <Alert>{errorText(q.error)}</Alert>
      ) : q.data!.items.length === 0 ? (
        <Empty title={`No ${bucket} trips`}>
          <Link href="/search" className="text-primary hover:underline">
            Plan your next one
          </Link>
        </Empty>
      ) : (
        <ul className="space-y-3">
          {q.data!.items.map((b) => (
            <li key={b.id}>
              <Link href={`/bookings/${b.ref}`}>
                <Card className="flex flex-col gap-2 p-4 transition-shadow hover:shadow-md sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold">{b.items[0]?.title ?? "Booking"}{b.items.length > 1 ? ` +${b.items.length - 1} more` : ""}</p>
                    <p className="text-sm text-muted">
                      {b.ref} · {b.tripStartDate ? date(b.tripStartDate) : "Dates to be confirmed"} · {b.travellers.length} traveller{b.travellers.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge tone={BOOKING_TONE[b.status] ?? "neutral"}>{statusLabel(b.status)}</Badge>
                    <span className="font-semibold">{rupees(b.totalPaise)}</span>
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
