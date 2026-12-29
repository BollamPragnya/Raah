"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import type { Value } from "react-phone-number-input";
import { CallbackPhoneInput } from "@/components/common/callback-phone-input";
import { callbackPhoneError } from "@/components/common/callback-validation";
import { CancelTraveller } from "@/components/booking/cancel-traveller";
import { PendingChange } from "@/components/booking/pending-change";
import { TripPapers } from "@/components/booking/trip-papers";
import { BookingStatus } from "@/components/booking/booking-status";
import { TripDetail } from "@/components/booking/trip-detail";
import { WhatNext } from "@/components/booking/what-next";
import { CancellationTerms } from "@/components/booking/cancellation-terms";
import { IssuerBlock } from "@/components/booking/issuer-block";
import { ModifyBooking } from "@/components/booking/modify-booking";
import { ReviewForm } from "@/components/common/review-form";
import { Alert, Badge, BOOKING_TONE, Button, Card, Field, Input, Loading, Textarea, BackLink } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, dateTime, money, rupees, statusLabel } from "@/lib/format";
import type { Booking } from "@/types/api";
import { confirmDialog } from "@/components/ui/confirm";

interface CancelQuote {
  lines: Array<{ itemId: string; title: string; paidPaise: number; refundPaise: number; feePaise: number; note: string }>;
  refundPaise: number;
  feePaise: number;
}

interface Invoice {
  id: string;
  number: string;
  kind: string;
  bookingRef: string;
  totalPaise: number;
  ready: boolean;
  creditNotes: Array<{ id: string; number: string; amountPaise: number; ready: boolean }>;
}

interface Policy {
  id: string;
  bookingId: string;
  insurer: string;
  policyNumber: string | null;
  status: string;
  premiumPaise: number;
  documentUrl: string | null;
}

/** Hand a confirmed trip to someone else (for example a gift). The other person needs an Raah account. */
function TransferTrip({ bookingRef }: { bookingRef: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState<string>();
  const [note, setNote] = useState("");
  const move = useMutation({
    mutationFn: () => api<{ transferredTo: string }>(`bookings/${bookingRef}/transfer`, { method: "POST", body: { toPhone: phone, note: note.trim() || undefined } }),
    onSuccess: () => qc.invalidateQueries(),
  });
  if (move.isSuccess) return <Alert tone="success">Transferred to {move.data.transferredTo}. The trip is now in their account.</Alert>;
  if (!open) {
    return (
      <Button variant="ghost" className="w-full" onClick={() => setOpen(true)}>
        Transfer this trip
      </Button>
    );
  }
  return (
    <Card className="space-y-3 p-4">
      <h3 className="font-semibold">Transfer this trip</h3>
      <p className="text-sm text-muted">The trip moves to their account and leaves yours. They must have signed in to Raah once. Not possible within 48 hours of departure.</p>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const invalid = callbackPhoneError(phone);
          setPhoneError(invalid);
          if (!invalid && (await confirmDialog(`Transfer booking ${bookingRef} to ${phone}? You will lose access to it.`))) move.mutate();
        }}
      >
        <Field label="Their mobile number" error={phoneError}>
          <CallbackPhoneInput compact value={(phone || undefined) as Value | undefined} onChange={(value) => { setPhone(value ?? ""); setPhoneError(undefined); }} invalid={!!phoneError} />
        </Field>
        <Field label="Note (optional)">
          <Input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {move.error && <Alert>{errorText(move.error)}</Alert>}
        <div className="flex gap-2">
          <Button type="submit" loading={move.isPending}>
            Transfer
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

const CANCELLABLE = ["HELD", "PAYMENT_PENDING", "CONFIRMED", "FULFILLED"];

async function openSigned(path: string) {
  const { url } = await api<{ url: string }>(path);
  window.open(url, "_blank", "noopener,noreferrer");
}

export function BookingDetail({ bookingRef }: { bookingRef: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["booking", bookingRef], queryFn: () => api<Booking>(`bookings/${bookingRef}`) });
  const invoices = useQuery({ queryKey: ["invoices"], queryFn: () => api<Invoice[]>("me/invoices") });
  const policies = useQuery({ queryKey: ["insurance"], queryFn: () => api<Policy[]>("me/insurance") });
  const [cancelling, setCancelling] = useState(false);
  const [leaver, setLeaver] = useState<string>();
  const [reason, setReason] = useState("");

  const quote = useQuery({
    queryKey: ["cancel-quote", bookingRef],
    enabled: cancelling,
    queryFn: () => api<CancelQuote>(`bookings/${bookingRef}/cancellation-quote`),
  });
  const cancel = useMutation({
    mutationFn: () => api<Booking>(`bookings/${bookingRef}/cancel`, { method: "POST", idempotent: `cancel-${bookingRef}`, body: { scope: "whole", reason } }),
    onSuccess: (b) => {
      // The cancel response omits what was charged at the gateway; keep it so amounts stay in the paid currency.
      qc.setQueryData(["booking", bookingRef], (old: Booking | undefined) => ({ ...b, charges: old?.charges }));
      qc.invalidateQueries({ queryKey: ["trips"] });
      setCancelling(false);
    },
  });
  const doc = useMutation({ mutationFn: (path: string) => openSigned(path) });

  const b = q.data;
  if (q.isLoading) return <Loading className="h-64" />;
  if (q.error || !b) return <Alert>{errorText(q.error)}</Alert>;

  // Customers who paid in another currency see every amount in it, at the rate locked when they paid.
  const charge = b.charges?.[0];
  const ratio = charge ? b.charges!.reduce((n, c) => n + c.amountMinor, 0) / b.charges!.reduce((n, c) => n + c.basePaise, 0) : 1;
  const show = (paise: number): string => (charge ? money(Math.round(paise * ratio), charge.currency) : rupees(paise));

  const mine = (invoices.data ?? []).filter((i) => i.bookingRef === b.ref);
  const myPolicies = (policies.data ?? []).filter((p) => p.bookingId === b.id);
  // A club membership (or its yearly fee) has no dates, travellers, vouchers or changes: it is managed from the account.
  const club = b.items.some((i) => i.productType === "CLUB_PLAN" || i.productType === "CLUB_YEARLY_FEE");

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-5">
        <div>
          <BackLink href="/bookings">All trips</BackLink>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold">Booking {b.ref}</h1>
            <Badge tone={BOOKING_TONE[b.status] ?? "neutral"}>{statusLabel(b.status)}</Badge>
          </div>
          <p className="text-sm text-muted">
            Booked {dateTime(b.createdAt)}
            {club ? " · Club membership" : b.tripStartDate ? ` · Travel ${date(b.tripStartDate)}${b.tripEndDate && b.tripEndDate !== b.tripStartDate ? ` to ${date(b.tripEndDate)}` : ""}` : ""}
          </p>
        </div>

        {/* What is actually happening, and whether anything is expected of the customer. */}
        <BookingStatus b={b} club={club} />

        {b.pendingModification && <PendingChange bookingId={b.id} bookingRef={b.ref} change={b.pendingModification} />}

        <Card className="divide-y divide-border">
          {b.items.map((i) => (
            <div key={i.id} className="flex items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium">{i.title}</p>
                <p className="text-sm text-muted">
                  {club ? "Membership" : `${i.qty} traveller${i.qty === 1 ? "" : "s"}`} · {statusLabel(i.status)}
                </p>
              </div>
              <p className="font-semibold">{show(i.totalPaise)}</p>
            </div>
          ))}
        </Card>

        {!club && <TripDetail trips={b.trip ?? []} />}

        {!club && <WhatNext b={b} />}

        {b.reservations && b.reservations.length > 0 && (
          <Card className="p-4">
            <h2 className="mb-2 font-semibold">Booking references</h2>
            <ul className="space-y-2 text-sm">
              {b.reservations.map((r) => (
                <li key={`${r.supplier}-${r.pnr}`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted">{r.kind === "FLIGHT" ? "Airline PNR" : "Hotel confirmation"}</span>
                    <span className="font-mono text-base font-bold tracking-wider">{r.pnr}</span>
                  </div>
                  {r.tickets.length > 0 && <p className="mt-1 text-xs text-muted">Ticket {r.tickets.length === 1 ? "number" : "numbers"}: {r.tickets.join(", ")}</p>}
                </li>
              ))}
            </ul>
          </Card>
        )}

        {/* An empty card under a "Travellers" heading reads as broken, so the names must have arrived to show it. */}
        {!club && b.travellers.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Travellers</h2>
          <ul className="space-y-1 text-sm">
            {b.travellers.map((t) => (
              <li key={t.id} className="flex justify-between">
                <span>
                  {t.firstName} {t.lastName}
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-muted">{statusLabel(t.status)}</span>
                  {t.status === "ACTIVE" && b.travellers.filter((x) => x.status === "ACTIVE").length > 1 && ["CONFIRMED", "FULFILLED"].includes(b.status) && (
                    <button type="button" className="text-danger hover:underline" onClick={() => setLeaver(t.id)}>
                      Cancel traveller
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {leaver && (
            <div className="mt-3">
              <CancelTraveller bookingRef={b.ref} travellerId={leaver} name={b.travellers.find((x) => x.id === leaver)?.firstName ?? "this traveller"} onClose={() => setLeaver(undefined)} />
            </div>
          )}
        </Card>
        )}

        {b.status === "COMPLETED" &&
          b.items
            .filter((i) => i.productType === "PACKAGE" || i.productType === "EXPERIENCE" || i.productType === "CRUISE")
            .map((i) => <ReviewForm key={i.id} productType={i.productType as "PACKAGE" | "EXPERIENCE" | "CRUISE"} productId={i.productId} title={i.title} />)}

        {cancelling && (
          <Card className="space-y-3 p-4">
            <h2 className="font-semibold">Cancel this booking</h2>
            {quote.isLoading ? (
              <Loading className="h-20" />
            ) : quote.error ? (
              <Alert>{errorText(quote.error)}</Alert>
            ) : quote.data ? (
              <>
                <ul className="space-y-1 text-sm">
                  {quote.data.lines.map((l) => (
                    <li key={l.itemId} className="flex justify-between gap-3">
                      <span>
                        {l.title} <span className="text-muted">({l.note})</span>
                      </span>
                      <span>{show(l.refundPaise)}</span>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-border pt-2 text-sm">
                  You would get back <strong>{show(quote.data.refundPaise)}</strong>
                  {quote.data.feePaise > 0 ? `, with ${show(quote.data.feePaise)} in cancellation charges` : ""}.
                </p>
              </>
            ) : null}
            <Field label="Why are you cancelling?">
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            </Field>
            {cancel.error && <Alert>{errorText(cancel.error)}</Alert>}
            <div className="flex gap-3">
              <Button variant="danger" loading={cancel.isPending} disabled={reason.trim().length < 3} onClick={() => cancel.mutate()}>
                Confirm cancellation
              </Button>
              <Button variant="secondary" onClick={() => setCancelling(false)}>
                Keep booking
              </Button>
            </div>
          </Card>
        )}
      </div>

      <aside className="space-y-4">
        <Card className="space-y-2 p-4 text-sm">
          <div className="flex justify-between">
            <span className="text-muted">Total</span>
            <span className="font-semibold">{show(b.totalPaise)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Paid</span>
            <span>{show(b.paidPaise)}</span>
          </div>
          {charge && (
            <p className="text-xs text-muted">
              Charged in {charge.currency}. Shown at the exchange rate locked when you paid; your booking and invoice are in INR.
            </p>
          )}
          {b.refundedPaise > 0 && (
            <div className="flex justify-between">
              <span className="text-muted">Refunded</span>
              <span>{show(b.refundedPaise)}</span>
            </div>
          )}
          {b.paidPaise < b.totalPaise && ["CONFIRMED", "FULFILLED"].includes(b.status) && (
            <div className="flex justify-between border-t border-border pt-2 font-medium">
              <span>Balance due</span>
              <span>{show(b.totalPaise - b.paidPaise)}</span>
            </div>
          )}
        </Card>

        {doc.error && <Alert>{errorText(doc.error)}</Alert>}
        <TripPapers bookingRef={b.ref} membership={club} />
        {/* The travel voucher is a final document: shared once the trip is fully paid. */}
        {!club && ["CONFIRMED", "FULFILLED", "COMPLETED"].includes(b.status) && b.paidPaise >= b.totalPaise && (
          <Button variant="secondary" className="w-full" loading={doc.isPending && doc.variables === `bookings/${b.ref}/voucher`} onClick={() => doc.mutate(`bookings/${b.ref}/voucher`)}>
            Download voucher
          </Button>
        )}
        {myPolicies.map((p) => (
          <Card key={p.id} className="space-y-1 p-4 text-sm">
            <p className="font-semibold">Travel insurance</p>
            <p className="text-muted">
              {p.insurer} · {p.policyNumber ?? "being issued"} · {statusLabel(p.status)}
            </p>
            {p.documentUrl && (
              <a className="text-primary hover:underline" href={p.documentUrl} target="_blank" rel="noreferrer noopener">
                Download policy
              </a>
            )}
          </Card>
        ))}
        {mine.map((inv) => (
          <div key={inv.id} className="space-y-2">
            <Button variant="secondary" className="w-full" disabled={!inv.ready} loading={doc.isPending && doc.variables === `invoices/${inv.id}/download`} onClick={() => doc.mutate(`invoices/${inv.id}/download`)}>
              {inv.ready ? `Invoice ${inv.number}` : "Invoice is being prepared"}
            </Button>
            {inv.creditNotes.map((c) => (
              <Button key={c.id} variant="ghost" className="w-full" disabled={!c.ready} onClick={() => doc.mutate(`credit-notes/${c.id}/download`)}>
                Credit note {c.number}
              </Button>
            ))}
          </div>
        ))}
        {!club && ["CONFIRMED", "FULFILLED"].includes(b.status) && <ModifyBooking bookingRef={b.ref} />}
        {!club && ["CONFIRMED", "FULFILLED"].includes(b.status) && <TransferTrip bookingRef={b.ref} />}
        {!club && !b.viaConsultant && ["HELD", "PAYMENT_PENDING"].includes(b.status) && (
          <Link href={`/split/${b.ref}`} className="block rounded-xl border border-border px-4 py-2.5 text-center text-sm font-semibold hover:border-primary/40 hover:bg-primary-soft">
            Split the payment with friends
          </Link>
        )}
        {!club && CANCELLABLE.includes(b.status) && !cancelling && (
          <Button variant="ghost" className="w-full text-danger" onClick={() => setCancelling(true)}>
            Cancel booking
          </Button>
        )}
        {!club && CANCELLABLE.includes(b.status) && <CancellationTerms bookingRef={b.ref} money={show} />}
        {b.issuer && <IssuerBlock issuer={b.issuer} bookingRef={b.ref} />}
        <Link href={`/support?booking=${b.ref}`} className="block text-center text-sm text-primary hover:underline">
          Need help with this booking?
        </Link>
      </aside>
    </div>
  );
}
