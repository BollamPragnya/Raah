"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Card } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { rupees } from "@/lib/format";

interface CancelQuote {
  lines: Array<{ itemId: string; title: string; paidPaise: number; refundPaise: number; feePaise: number; note: string }>;
  refundPaise: number;
  feePaise: number;
}

/**
 * What cancelling today would actually refund, in rupees, on the booking itself. The figures are the same ones the
 * cancel flow uses, so nothing here can disagree with what the customer is then offered. Showing the terms only
 * after somebody presses Cancel is how a refund becomes an argument.
 */
export function CancellationTerms({ bookingRef, money }: { bookingRef: string; money: (paise: number) => string }) {
  const q = useQuery({
    queryKey: ["cancel-quote", bookingRef],
    queryFn: () => api<CancelQuote>(`bookings/${bookingRef}/cancellation-quote`),
    // A quote is a read with no side effects, but it is not worth refetching while the page sits open.
    staleTime: 5 * 60_000,
    retry: false,
  });
  const d = q.data;
  if (!d || d.lines.length === 0) return null;

  return (
    <Card className="space-y-2 p-5 text-sm">
      <h2 className="font-semibold">If you cancel</h2>
      <p className="text-muted">These are today&apos;s figures. They change as your travel date comes closer.</p>
      <dl className="mt-1 space-y-1.5">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">You would get back</dt>
          <dd className="font-semibold">{money(d.refundPaise)}</dd>
        </div>
        {d.feePaise > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Cancellation charge</dt>
            <dd>{money(d.feePaise)}</dd>
          </div>
        )}
      </dl>
      {d.lines.some((l) => l.note) && (
        <ul className="space-y-1 border-t border-border pt-2 text-xs text-muted">
          {d.lines.filter((l) => l.note).map((l) => (
            <li key={l.itemId}>{l.note}</li>
          ))}
        </ul>
      )}
      <p className="pt-1 text-xs text-muted">
        Refunds go back the way you paid and usually take 5 to 7 working days to appear. Full terms in our{" "}
        <Link href="/refund-and-cancellation-policy" className="text-primary hover:underline">
          Cancellation &amp; Refund Policy
        </Link>
        .
      </p>
    </Card>
  );
}
