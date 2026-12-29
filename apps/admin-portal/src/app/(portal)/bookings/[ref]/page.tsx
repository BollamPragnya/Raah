"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { use, useState } from "react";
import { Timeline, type TimelineEvent } from "@/components/booking/timeline";
import { DocumentsPanel } from "@/components/bookings/documents-panel";
import { PaymentsPanel } from "@/components/bookings/payments-panel";
import { KeyValue, PageHeader } from "@/components/ui/data";
import { Alert, Badge, BOOKING_TONE, Button, Card, Field, Input, Skeleton, Textarea, BackLink } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees, statusLabel } from "@/lib/format";
import type { StaffBooking } from "@/types/staff";
import { confirmDialog } from "@/components/ui/confirm";

interface PartnerRequest {
  id: string;
  status: string;
  partnerId: string;
  createdAt: string;
  respondedAt: string | null;
  escalateAt: string;
}

/** Support moves a confirmed, upcoming trip to another customer on request. Recorded in the audit log. */
function TransferTrip({ bookingRef }: { bookingRef: string }) {
  const qc = useQueryClient();
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const move = useMutation({
    mutationFn: () => api<{ transferredTo: string }>(`admin/bookings/${bookingRef}/transfer`, { method: "POST", body: { toPhone: phone, note } }),
    onSuccess: () => qc.invalidateQueries(),
  });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Transfer this trip</h2>
      <p className="text-sm text-muted">Moves the booking to another customer&apos;s account (they must have signed in once). Not possible within 48 hours of departure.</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => { e.preventDefault(); if ((await confirmDialog(`Transfer booking ${bookingRef} to ${phone}? The current owner loses access.`))) move.mutate(); }}>
        <Field label="New owner's mobile"><Input required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-52" /></Field>
        <Field label="Reason (audit log)"><Input required minLength={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className="w-72" /></Field>
        <Button type="submit" variant="secondary" loading={move.isPending}>Transfer</Button>
      </form>
      {move.error && <Alert>{errorText(move.error)}</Alert>}
      {move.isSuccess && <Alert tone="success">Transferred to {move.data.transferredTo}.</Alert>}
    </Card>
  );
}

/** Hotels and providers asked to confirm this booking, and whether they have answered. */
function PartnerConfirmations({ bookingId }: { bookingId: string }) {
  const { can } = useSession();
  const q = useQuery({ queryKey: ["partner-requests", bookingId], queryFn: () => api<PartnerRequest[]>("admin/partner-requests", { query: { bookingId } }) });
  const resend = useMutation({ mutationFn: (id: string) => api(`admin/partner-requests/${id}/resend`, { method: "POST" }), onSuccess: () => q.refetch() });
  if (!q.data?.length) return null;
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Partner confirmations</h2>
      <ul className="space-y-2 text-sm">
        {q.data.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <Badge tone={r.status === "CONFIRMED" ? "success" : r.status === "PENDING" ? "warning" : "danger"}>{statusLabel(r.status)}</Badge>{" "}
              <span className="text-muted">
                asked {dateTime(r.createdAt)}
                {r.respondedAt ? `, answered ${dateTime(r.respondedAt)}` : `, escalates ${dateTime(r.escalateAt)}`}
              </span>
            </span>
            {can("ADMIN", "OPS_MANAGER") && (r.status === "PENDING" || r.status === "ESCALATED") && (
              <Button variant="ghost" loading={resend.isPending && resend.variables === r.id} onClick={() => resend.mutate(r.id)}>
                Resend link
              </Button>
            )}
          </li>
        ))}
      </ul>
      {resend.error && <Alert>{errorText(resend.error)}</Alert>}
    </Card>
  );
}

/**
 * A short, key-safe stand-in for free text, so the same click sent twice is one request. The text itself cannot go in
 * an Idempotency-Key: spaces and most punctuation are not allowed there.
 */
function fingerprint(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export default function BookingDetail({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const qc = useQueryClient();
  const { can } = useSession();
  const b = useQuery({ queryKey: ["booking", ref], queryFn: () => api<StaffBooking>(`bookings/${ref}`) });
  const timeline = useQuery({ queryKey: ["timeline", ref], queryFn: () => api<TimelineEvent[]>(`admin/bookings/${ref}/timeline`) });

  const [reason, setReason] = useState("");
  const [waive, setWaive] = useState(false);
  const [refund, setRefund] = useState("");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["booking", ref] });
    qc.invalidateQueries({ queryKey: ["timeline", ref] });
  };

  const cancel = useMutation({
    mutationFn: () => api(`bookings/${ref}/cancel`, { method: "POST", idempotent: `staff-cancel-${ref}-${fingerprint(reason)}`, body: { scope: "whole", reason, waivePolicy: waive || undefined } }),
    onSuccess: () => {
      setReason("");
      refresh();
    },
  });
  const doRefund = useMutation({
    mutationFn: () => api("admin/payments/refunds", { method: "POST", idempotent: `refund-${b.data!.id}-${Math.round(Number(refund) * 100)}-${fingerprint(reason)}`, body: { bookingId: b.data!.id, amountPaise: Math.round(Number(refund) * 100), reason } }),
    onSuccess: () => {
      setRefund("");
      refresh();
      qc.invalidateQueries({ queryKey: ["booking-payments", ref] });
      // The booking's refunded total is updated a moment later, when the refund event is handled.
      setTimeout(refresh, 3_000);
    },
  });

  if (b.isLoading) return <Skeleton className="h-64" />;
  const d = b.data;
  if (!d) return <Alert>{errorText(b.error)}</Alert>;
  // A package or experience without fixed dates is booked with its dates to be confirmed, sometimes with the day the customer would like.
  const preferredDate = d.items.find((i) => i.meta?.preferredDate)?.meta?.preferredDate;
  const cancellable = ["HELD", "PAYMENT_PENDING", "CONFIRMED", "FULFILLED"].includes(d.status);

  return (
    <div className="space-y-6">
      <BackLink href="/bookings">Bookings</BackLink>
      <PageHeader title={`Booking ${d.ref}`}>
        <Badge tone={BOOKING_TONE[d.status] ?? "neutral"}>{statusLabel(d.status)}</Badge>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <h2 className="font-semibold">Summary</h2>
          <KeyValue
            rows={[
              ["Sold by", d.business && d.business.type !== "PLATFORM" ? `${d.business.name} (${statusLabel(d.business.type)})` : "Raah Direct"],
              ...(d.business?.hostname ? [["Website", d.business.hostname] as [string, string]] : []),
              ...(d.business?.earning && d.business.type !== "PLATFORM"
                ? ([
                    ["Business markup", rupees(d.business.earning.markupPaise)],
                    ["Business earning", `${rupees(d.business.earning.earningPaise)} (${statusLabel(d.business.earning.lifecycle)})`],
                  ] as Array<[string, string]>)
                : []),
            ]}
          />
          <KeyValue
            rows={[
              ["Total", rupees(d.totalPaise)],
              ["Paid", rupees(d.paidPaise)],
              ["Refunded", rupees(d.refundedPaise)],
              ["Travel date", d.tripStartDate ?? (preferredDate ? `To be confirmed (customer prefers ${date(preferredDate)})` : "To be confirmed")],
              ["Phone", d.contact.phone],
              ["Email", d.contact.email],
              ["Fraud decision", d.fraudDecision],
              ["Created", dateTime(d.createdAt)],
              ["Confirmed", d.confirmedAt ? dateTime(d.confirmedAt) : "-"],
            ]}
          />
          <ul className="space-y-1 border-t border-border pt-3 text-sm">
            {d.items.map((i) => (
              <li key={i.id} className="flex justify-between">
                <span>
                  {i.title} <span className="text-muted">x{i.qty} · {statusLabel(i.status)}</span>
                </span>
                <span>{rupees(i.totalPaise)}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-border pt-3 text-sm">
            <p className="mb-1 font-medium">Travellers</p>
            {d.travellers.map((t) => (
              <p key={t.id} className="text-muted">
                {t.firstName} {t.lastName} · {statusLabel(t.status)}
              </p>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 font-semibold">Timeline</h2>
          {timeline.isLoading ? (
            <Skeleton className="h-32" />
          ) : (
            <Timeline events={timeline.data ?? []} />
          )}
        </Card>
      </div>

      <PaymentsPanel bookingRef={d.ref} onChanged={refresh} />

      <DocumentsPanel bookingRef={d.ref} />

      <PartnerConfirmations bookingId={d.id} />

      {can("ADMIN", "OPS_MANAGER", "SUPPORT_AGENT") && ["CONFIRMED", "FULFILLED"].includes(d.status) && <TransferTrip bookingRef={d.ref} />}

      {(cancellable || can("ADMIN", "FINANCE")) && (
        <Card className="space-y-4 p-5">
          <h2 className="font-semibold">Actions</h2>
          <Field label="Reason (recorded in the audit log)">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          {(cancel.error || doRefund.error) && <Alert>{errorText(cancel.error ?? doRefund.error)}</Alert>}
          <div className="flex flex-wrap items-end gap-6">
            {cancellable && (
              <div className="space-y-2">
                {can("ADMIN", "FINANCE", "OPS_MANAGER") && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} /> Waive cancellation charges (full refund)
                  </label>
                )}
                <Button variant="danger" loading={cancel.isPending} disabled={reason.trim().length < 3} onClick={async () => (await confirmDialog(`Cancel booking ${d.ref}${waive ? " with a full refund" : ""}?`)) && cancel.mutate()}>
                  Cancel booking
                </Button>
              </div>
            )}
            {can("ADMIN", "FINANCE") && d.paidPaise - d.refundedPaise > 0 && (
              <div className="flex items-end gap-2">
                <Field label={`Refund amount (INR, up to ${(d.paidPaise - d.refundedPaise) / 100})`}>
                  <Input type="number" min={1} max={(d.paidPaise - d.refundedPaise) / 100} step="0.01" value={refund} onChange={(e) => setRefund(e.target.value)} className="w-40" />
                </Field>
                <Button variant="secondary" loading={doRefund.isPending} disabled={!refund || Number(refund) <= 0 || reason.trim().length < 3} onClick={async () => (await confirmDialog(`Refund INR ${refund} to the customer?`)) && doRefund.mutate()}>
                  Issue refund
                </Button>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
