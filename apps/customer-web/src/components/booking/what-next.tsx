"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Circle } from "lucide-react";
import { Card } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import type { Booking } from "@/types/api";

interface MyPayments {
  duePaise: number;
  balanceDueAt: string | null;
}

interface MyDocuments {
  fullyPaid: boolean;
  docsSentAt: string | null;
  documents: Array<{ id: string; kind: string }>;
}

interface Step {
  label: string;
  /** What is still to happen. Replaced by `sent` once the step is done, so a finished step never reads as a condition. */
  when: string;
  sent?: string;
  done: boolean;
}

/**
 * The dated list of what still has to happen. A customer who has paid and been told nothing about what arrives, or
 * when, phones to ask — so this is the cheapest support channel there is. Every line follows the delivery policy in
 * BookingDeliveryService: confirmation and receipt on payment, invoice once fully paid, itinerary and vouchers after
 * that, a reminder a day or two before travel.
 */
export function WhatNext({ b }: { b: Booking }) {
  // Same query key as the Documents panel, so this costs no extra request.
  const q = useQuery({ queryKey: ["my-documents", b.ref], queryFn: () => api<MyDocuments>(`me/bookings/${b.ref}/documents`) });
  // Both share their keys with the panels below, so neither costs an extra request.
  const pay = useQuery({ queryKey: ["my-payments", b.ref], queryFn: () => api<MyPayments>(`me/bookings/${b.ref}/payments`) });
  if (b.status === "CANCELLED" || !q.data) return null;

  const d = q.data;
  const has = (kind: string) => d.documents.some((x) => x.kind === kind);
  const due = Math.max(0, b.totalPaise - b.paidPaise);
  const start = b.tripStartDate;

  const steps: Step[] = [
    { label: "Booking confirmation and payment receipt", when: "By email, as soon as a payment goes through", sent: "Sent by email · download it below", done: has("CONFIRMATION") || has("RECEIPT") },
  ];

  if (due > 0) {
    // The due date is worked out by the server from the trip date and the company's own rule.
    steps.push({ label: "Pay the balance", when: pay.data?.balanceDueAt ? `By ${date(pay.data.balanceDueAt)}` : "Before you travel", done: false });
  }
  steps.push({ label: "Tax invoice", when: "Once the trip is paid in full", sent: "Issued · download it below", done: has("INVOICE") });
  steps.push({
    label: "Itinerary, hotel vouchers and tickets",
    when: d.docsSentAt ? `Sent ${date(d.docsSentAt)}` : d.fullyPaid ? "We are preparing these; they arrive before you travel" : "After the trip is paid in full",
    done: !!d.docsSentAt,
  });
  if (start) steps.push({ label: "Trip reminder with your final details", when: `A day or two before ${date(start)}`, done: false });

  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">What happens next</h2>
      <p className="mb-3 text-sm text-muted">You do not need to chase any of these. We send them to you.</p>
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            {s.done ? <Check className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted/50" aria-hidden />}
            <div className="min-w-0">
              <p className={`text-sm font-medium ${s.done ? "text-muted line-through" : ""}`}>{s.label}</p>
              <p className="text-sm text-muted">{s.done ? (s.sent ?? "Done") : s.when}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
