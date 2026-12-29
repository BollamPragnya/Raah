"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KeyValue } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees, statusLabel } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface PaymentLink {
  orderId: string;
  purpose: string;
  kind: "ADVANCE" | "BALANCE" | "FULL" | null;
  gateway: string;
  amountPaise: number;
  status: string;
  shortUrl: string | null;
  expiresAt: string | null;
  cancelled: boolean;
  createdAt: string;
  capturedAt: string | null;
  points: { points: number; valuePaise: number } | null;
  walletPaise: number;
  payments: Array<{ id: string | null; status: string; amountPaise: number; method: string | null; at: string }>;
}
interface RefundRow {
  id: string;
  amountPaise: number;
  status: string;
  reason: string;
  requestedBy: string | null;
  approvedBy: string | null;
  createdAt: string;
  processedAt: string | null;
}
export interface BookingPayments {
  ref: string;
  status: string;
  stage: string;
  category: string | null;
  totalPaise: number;
  tcsPaise: number;
  paidPaise: number;
  refundedPaise: number;
  outstandingPaise: number;
  advancePaise: number | null;
  listPricePaise: number | null;
  priceApproval: string | null;
  tripStartDate: string | null;
  balanceDueAt: string | null;
  canManage: boolean;
  links: PaymentLink[];
  refunds: RefundRow[];
}

const STAGE_TONE: Record<string, "warning" | "info" | "success" | "neutral" | "danger"> = {
  QUOTED: "warning",
  ADVANCE_PAID: "info",
  FULLY_PAID: "success",
  DOCS_SENT: "success",
  COMPLETED: "neutral",
  CANCELLED: "danger",
  REFUNDED: "neutral",
  EXPIRED: "neutral",
};
const KIND: Record<string, string> = { ADVANCE: "Advance", BALANCE: "Balance", FULL: "Full payment" };

/**
 * Payments for a consultant booking: stage, what is paid and due, Razorpay payment links (send, copy, cancel), price
 * approval and refunds waiting for a second approver.
 */
export function PaymentsPanel({ bookingRef, onChanged }: { bookingRef: string; onChanged?: () => void }) {
  const qc = useQueryClient();
  const { can, user } = useSession();
  const q = useQuery({ queryKey: ["booking-payments", bookingRef], queryFn: () => api<BookingPayments>(`ops/bookings/${bookingRef}/payments`), refetchInterval: 15_000 });
  const [copied, setCopied] = useState<string>();
  const [rejecting, setRejecting] = useState<{ id: string; reason: string }>();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["booking-payments", bookingRef] });
    onChanged?.();
  };
  const send = useMutation({ mutationFn: (kind: "ADVANCE" | "BALANCE" | "FULL") => api<{ shortUrl: string; amountPaise: number; kind: string }>(`ops/bookings/${bookingRef}/payment-links`, { method: "POST", body: { kind } }), onSuccess: refresh });
  const cancel = useMutation({ mutationFn: (orderId: string) => api(`ops/bookings/${bookingRef}/payment-links/${orderId}/cancel`, { method: "POST" }), onSuccess: refresh });
  const approvePrice = useMutation({ mutationFn: () => api(`ops/bookings/${bookingRef}/approve-price`, { method: "POST" }), onSuccess: refresh });
  const approveRefund = useMutation({ mutationFn: (id: string) => api(`admin/payments/refunds/${id}/approve`, { method: "POST" }), onSuccess: refresh });
  const rejectRefund = useMutation({ mutationFn: (v: { id: string; reason: string }) => api(`admin/payments/refunds/${v.id}/reject`, { method: "POST", body: { reason: v.reason } }), onSuccess: () => { setRejecting(undefined); refresh(); } });
  // Local development with the mock gateway only: play the customer paying the link.
  const payTest = useMutation({ mutationFn: (orderId: string) => api(`payments/dev/pay-link`, { method: "POST", body: { orderId } }), onSuccess: refresh });

  if (q.isLoading) return null;
  if (q.error) return <Alert>{errorText(q.error)}</Alert>;
  const p = q.data!;
  const open = p.links.find((l) => l.status === "CREATED" && l.kind);
  const pending = p.priceApproval === "PENDING";
  // A membership, or an advance as large as the total: one payment, so no advance, balance or second kind of link.
  const oneGo = p.category === "club" || (p.advancePaise ?? 0) >= p.totalPaise;
  const error = send.error ?? cancel.error ?? approvePrice.error ?? approveRefund.error ?? rejectRefund.error ?? payTest.error;

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Payments</h2>
        <Badge tone={STAGE_TONE[p.stage] ?? "neutral"}>{statusLabel(p.stage)}</Badge>
      </div>
      <KeyValue
        rows={[
          [p.category === "club" ? "Membership fee (incl. GST)" : "Trip price (incl. GST)", rupees(p.totalPaise - p.tcsPaise)],
          ...(p.tcsPaise ? [["TCS", rupees(p.tcsPaise)] as [string, string]] : []),
          ["Total", rupees(p.totalPaise)],
          ...(!oneGo ? [["Advance", p.advancePaise ? rupees(p.advancePaise) : "-"] as [string, string]] : []),
          ["Paid", rupees(p.paidPaise)],
          ["Still due", rupees(p.outstandingPaise)],
          ...(!oneGo ? [["Balance due by", p.balanceDueAt ? date(p.balanceDueAt) : "-"] as [string, string]] : []),
          ...(p.listPricePaise ? [["Catalogue price", rupees(p.listPricePaise)] as [string, string]] : []),
          ...(p.refundedPaise ? [["Refunded", rupees(p.refundedPaise)] as [string, string]] : []),
        ]}
      />
      {pending && (
        <Alert tone="warning">
          This price is more than the allowed discount below the catalogue price. A manager must approve it before a payment link can be sent.
          {can("ADMIN", "OPS_MANAGER") && (
            <Button className="ml-3" variant="secondary" loading={approvePrice.isPending} onClick={() => approvePrice.mutate()}>
              Approve price
            </Button>
          )}
        </Alert>
      )}
      {error && <Alert>{errorText(error)}</Alert>}
      {send.data && <Alert tone="success">{`${KIND[send.data.kind] ?? send.data.kind} link for ${rupees(send.data.amountPaise)} sent to the customer: ${send.data.shortUrl}`}</Alert>}

      {p.canManage && !pending && (
        <div className="flex flex-wrap gap-2">
          {p.stage === "QUOTED" && oneGo && (
            <Button loading={send.isPending && send.variables === "FULL"} onClick={() => send.mutate("FULL")}>
              {open ? "Resend payment link" : "Send payment link"}
            </Button>
          )}
          {p.stage === "QUOTED" && !oneGo && (
            <>
              <Button loading={send.isPending && send.variables === "ADVANCE"} onClick={() => send.mutate("ADVANCE")}>
                {open ? "Resend advance link" : "Send advance link"}
              </Button>
              <Button variant="secondary" loading={send.isPending && send.variables === "FULL"} onClick={() => send.mutate("FULL")}>
                Send full payment link
              </Button>
            </>
          )}
          {p.stage === "ADVANCE_PAID" && p.outstandingPaise > 0 && (
            <Button loading={send.isPending && send.variables === "BALANCE"} onClick={() => send.mutate("BALANCE")}>
              {open ? "Resend balance link" : "Send balance link"}
            </Button>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted">
            <tr>
              <th className="py-2">Payment</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Link</th>
              <th>Sent</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {p.links.length === 0 && (
              <tr>
                <td colSpan={6} className="py-3 text-muted">
                  No payment links yet.
                </td>
              </tr>
            )}
            {p.links.map((l) => (
              <tr key={l.orderId} className="border-t border-border align-top">
                <td className="py-2">{l.kind ? KIND[l.kind] : statusLabel(l.purpose)}</td>
                <td>
                  {rupees(l.amountPaise)}
                  {l.points && (
                    <span className="block text-xs text-muted">
                      {l.points.points.toLocaleString("en-IN")} Fly Points {rupees(l.points.valuePaise)} · card {rupees(l.amountPaise - l.points.valuePaise)}
                    </span>
                  )}
                  {l.walletPaise > 0 && <span className="block text-xs text-muted">Wallet {rupees(l.walletPaise)} · card {rupees(l.amountPaise - l.walletPaise)}</span>}
                </td>
                <td>
                  <Badge tone={l.status === "CAPTURED" ? "success" : l.status === "CREATED" ? "warning" : "neutral"}>{l.status === "CREATED" ? "Waiting for payment" : l.cancelled ? "Cancelled" : statusLabel(l.status)}</Badge>
                  {l.payments.filter((x) => x.status === "CAPTURED").map((x) => (
                    <span key={x.id ?? x.at} className="block text-xs text-muted">
                      {x.id} · {x.method ?? ""} · {dateTime(x.at)}
                    </span>
                  ))}
                </td>
                <td>
                  {l.shortUrl && l.status === "CREATED" ? (
                    <button
                      type="button"
                      className="text-primary-ink underline"
                      onClick={() => {
                        void navigator.clipboard?.writeText(l.shortUrl!);
                        setCopied(l.orderId);
                      }}
                    >
                      {copied === l.orderId ? "Copied" : "Copy link"}
                    </button>
                  ) : (
                    "-"
                  )}
                  {l.expiresAt && l.status === "CREATED" && <span className="block text-xs text-muted">valid until {dateTime(l.expiresAt)}</span>}
                </td>
                <td>{dateTime(l.createdAt)}</td>
                <td className="space-x-2 text-right">
                  {l.status === "CREATED" && l.kind && p.canManage && (
                    <Button variant="ghost" loading={cancel.isPending && cancel.variables === l.orderId} onClick={async () => (await confirmDialog("Cancel this payment link? The customer will no longer be able to pay it.")) && cancel.mutate(l.orderId)}>
                      Cancel
                    </Button>
                  )}
                  {l.status === "CREATED" && l.gateway === "mock" && (
                    <Button variant="secondary" loading={payTest.isPending && payTest.variables === l.orderId} onClick={() => payTest.mutate(l.orderId)}>
                      Simulate payment (test)
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {p.refunds.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3">
          <h3 className="text-sm font-semibold">Refunds</h3>
          {p.refunds.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">{rupees(r.amountPaise)}</span>
              <Badge tone={r.status === "PROCESSED" ? "success" : r.status === "PENDING_APPROVAL" ? "warning" : r.status === "FAILED" || r.status === "REJECTED" ? "danger" : "info"}>{r.status === "PENDING_APPROVAL" ? "Waiting for second approval" : statusLabel(r.status)}</Badge>
              <span className="text-muted">{r.reason}</span>
              {r.status === "PENDING_APPROVAL" && can("ADMIN", "FINANCE") && r.requestedBy !== user?.id && (
                <>
                  <Button variant="secondary" loading={approveRefund.isPending} onClick={async () => (await confirmDialog(`Approve this refund of ${rupees(r.amountPaise)}?`)) && approveRefund.mutate(r.id)}>
                    Approve
                  </Button>
                  <Button variant="ghost" onClick={() => setRejecting({ id: r.id, reason: "" })}>
                    Reject
                  </Button>
                </>
              )}
              {r.status === "PENDING_APPROVAL" && r.requestedBy === user?.id && <span className="text-xs text-muted">Another finance or admin user must approve it.</span>}
            </div>
          ))}
          {rejecting && (
            <div className="flex items-end gap-2">
              <Field label="Why is it rejected?">
                <Input value={rejecting.reason} onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })} maxLength={500} />
              </Field>
              <Button variant="danger" disabled={rejecting.reason.trim().length < 3} loading={rejectRefund.isPending} onClick={() => rejectRefund.mutate(rejecting)}>
                Reject refund
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
