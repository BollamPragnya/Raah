"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card, Input } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees } from "@/lib/format";

interface MyPayments {
  stage: string;
  totalPaise: number;
  tcsPaise: number;
  paidPaise: number;
  duePaise: number;
  balanceDueAt: string | null;
  payLink: { kind: string; amountPaise: number; pointsUsed: number; pointsValuePaise: number; url: string; expiresAt: string } | null;
  flyPoints: { balance: number; maxOnLink: number; maxValuePaise: number; minPoints: number };
  payments: Array<{ label: string; amountPaise: number; pointsPaise?: number; method: string | null; paidAt: string | null }>;
}
interface MyDocuments {
  fullyPaid: boolean;
  docsSentAt: string | null;
  documents: Array<{ id: string; kind: string; title: string; createdAt: string }>;
}
const KIND: Record<string, string> = { ADVANCE: "advance", BALANCE: "balance", FULL: "full amount" };

/**
 * Fly Points on the payment link waiting for the customer: the link is reissued for the rest. The server checks the
 * limit and values each point at what it was earned at, so only the full amount's value is known here in advance.
 */
function UsePoints({ bookingRef, max, maxValuePaise, min, balance }: { bookingRef: string; max: number; maxValuePaise: number; min: number; balance: number }) {
  const qc = useQueryClient();
  const [points, setPoints] = useState("");
  const n = Number(points) || max;
  const use = useMutation({
    mutationFn: () => api(`me/bookings/${bookingRef}/fly-points`, { method: "POST", body: { points: n } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["my-payments", bookingRef] }),
  });
  return (
    <form
      className="space-y-2 rounded-xl border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        use.mutate();
      }}
    >
      <p className="flex items-center gap-2 font-medium">
        <Sparkles className="size-4 text-primary" aria-hidden /> Use Fly Points on this payment
        <span className="text-muted">({balance.toLocaleString("en-IN")} available, up to {max.toLocaleString("en-IN")} here)</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Fly Points to use" type="number" inputMode="numeric" min={min} max={max} step={1} placeholder={String(max)} value={points} onChange={(e) => setPoints(e.target.value)} className="w-36" />
        <Button type="submit" variant="secondary" loading={use.isPending} disabled={n < min || n > max}>
          {n === max ? `Use ${n.toLocaleString("en-IN")} points for ${rupees(maxValuePaise)}` : `Use ${n.toLocaleString("en-IN")} points`}
        </Button>
      </div>
      <p className="text-xs text-muted">Your payment link is replaced by one for the rest. If you do not pay it, the points come back to you.</p>
      {use.error && <Alert>{errorText(use.error)}</Alert>}
    </form>
  );
}

/** My Bookings: what is paid and still due (with the secure pay link while one is open), payment history, and documents. */
export function TripPapers({ bookingRef, membership = false }: { bookingRef: string; membership?: boolean }) {
  const pay = useQuery({ queryKey: ["my-payments", bookingRef], queryFn: () => api<MyPayments>(`me/bookings/${bookingRef}/payments`) });
  const docs = useQuery({ queryKey: ["my-documents", bookingRef], queryFn: () => api<MyDocuments>(`me/bookings/${bookingRef}/documents`) });
  const open = useMutation({
    mutationFn: (id: string) => api<{ url: string }>(`me/bookings/${bookingRef}/documents/${id}/download`),
    onSuccess: (r) => window.open(r.url, "_blank", "noopener"),
  });
  const p = pay.data;
  const d = docs.data;
  return (
    <>
      {p && (
        <Card className="space-y-3 p-5 text-sm">
          <h2 className="text-lg font-bold">Payments</h2>
          {p.tcsPaise > 0 && (
            <p className="flex justify-between">
              <span className="text-muted">Includes TCS</span>
              <span>{rupees(p.tcsPaise)}</span>
            </p>
          )}
          {p.payments.map((x, i) => (
            <p key={i} className="flex justify-between">
              <span>
                {x.label} {x.paidAt && <span className="text-muted">· {dateTime(x.paidAt)}</span>}
                {!!x.pointsPaise && <span className="block text-xs text-success">incl. {rupees(x.pointsPaise)} with Fly Points</span>}
              </span>
              <span>{rupees(x.amountPaise)}</span>
            </p>
          ))}
          {p.duePaise > 0 && (
            <p className="flex justify-between border-t border-border pt-2 font-semibold">
              <span>Still due{p.balanceDueAt ? ` by ${date(p.balanceDueAt)}` : ""}</span>
              <span>{rupees(p.duePaise)}</span>
            </p>
          )}
          {p.payLink && p.payLink.pointsUsed === 0 && p.flyPoints.maxOnLink > 0 && <UsePoints bookingRef={bookingRef} max={p.flyPoints.maxOnLink} maxValuePaise={p.flyPoints.maxValuePaise} min={p.flyPoints.minPoints} balance={p.flyPoints.balance} />}
          {p.payLink && p.payLink.pointsUsed > 0 && (
            <p className="flex justify-between text-success">
              <span>{p.payLink.pointsUsed.toLocaleString("en-IN")} Fly Points on this payment</span>
              <span>-{rupees(p.payLink.pointsValuePaise)}</span>
            </p>
          )}
          {p.payLink && (
            <a href={p.payLink.url} target="_blank" rel="noopener noreferrer" className="block">
              <Button className="w-full">
                Pay the {KIND[p.payLink.kind] ?? "amount"}: {rupees(p.payLink.amountPaise)}
              </Button>
            </a>
          )}
          {p.payLink && <p className="text-xs text-muted">Secure payment link valid until {dateTime(p.payLink.expiresAt)}.</p>}
        </Card>
      )}
      {d && (
        <Card className="space-y-2 p-5 text-sm">
          <h2 className="text-lg font-bold">Documents</h2>
          {open.error && <Alert>{errorText(open.error)}</Alert>}
          {/* Saying "once you pay" to somebody who has paid in full reads as if the payment was lost. */}
          {d.documents.length === 0 && (
            <p className="text-muted">
              {d.fullyPaid
                ? "We are preparing your documents. Your confirmation, receipt and vouchers will appear here, and we will email them to you."
                : "Your confirmation and receipts appear here once your payment is complete."}
            </p>
          )}
          {d.documents.map((doc) => (
            <p key={doc.id} className="flex items-center justify-between gap-2">
              <span>{doc.title}</span>
              <Button variant="secondary" loading={open.isPending && open.variables === doc.id} onClick={() => open.mutate(doc.id)}>
                Download
              </Button>
            </p>
          ))}
          {!membership && d.documents.length > 0 && !d.fullyPaid && <p className="text-xs text-muted">Your itinerary and vouchers are shared once the trip is fully paid.</p>}
          {!membership && d.documents.length > 0 && d.fullyPaid && !d.docsSentAt && <p className="text-xs text-muted">Your itinerary and vouchers will be here before your trip.</p>}
        </Card>
      )}
    </>
  );
}
