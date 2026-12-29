"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Card, Loading } from "@/components/ui/kit";
import { api, ApiError, errorText } from "@/lib/api";
import { date, dateTime, rupees } from "@/lib/format";
import type { PaymentOrder } from "@/types/api";

interface View {
  memberName: string;
  amountPaise: number;
  status: string;
  groupStatus: string;
  expiresAt: string;
  canPay: boolean;
  reason: string | null;
  organiser: string;
  trip: { ref: string; items: Array<{ title: string; productType: string }>; startDate: string | null };
  progress: { paidShares: number; totalShares: number; paidPaise: number; totalPaise: number; percent: number };
}

/** What a friend sees from the link they were sent: their share, the trip, and a way to pay. No account needed. */
export function GroupPay({ token }: { token: string }) {
  const q = useQuery({ queryKey: ["group-pay", token], queryFn: () => api<View>(`group-pay/${token}`), retry: false, refetchInterval: (s) => (s.state.data?.canPay ? 15_000 : false) });
  const [paid, setPaid] = useState(false);

  const pay = useMutation({
    mutationFn: async () => {
      const o = await api<PaymentOrder>(`group-pay/${token}/order`, { method: "POST" });
      const verify = (gatewayPaymentId: string, signature?: string) => api(`group-pay/${token}/verify`, { method: "POST", body: { orderId: o.orderId, gatewayPaymentId, signature } });
      if (o.gateway === "mock") {
        const sim = await api<{ gatewayPaymentId: string; signature: string }>(`group-pay/${token}/dev-simulate`, { method: "POST", body: { orderId: o.orderId } });
        return verify(sim.gatewayPaymentId, sim.signature);
      }
      throw new Error(`Group payments are unavailable. Please contact support.`);
    },
    onSuccess: () => {
      setPaid(true);
      q.refetch();
    },
  });

  if (q.isLoading) return <Loading className="h-72" />;
  if (q.error || !q.data) {
    const gone = q.error instanceof ApiError && (q.error.status === 410 || q.error.code === "LINK_INVALID");
    return (
      <Card className="space-y-2 p-6">
        <h1 className="text-xl font-bold">{gone ? "This link is not valid" : "We could not load this page"}</h1>
        <p className="text-sm text-muted">{gone ? "It may have been replaced by a newer link. Ask the person who invited you to send it again." : errorText(q.error)}</p>
      </Card>
    );
  }
  const v = q.data;
  const items = v.trip.items.map((i) => i.title).join(", ");

  return (
    <Card className="space-y-5 p-6">
      <div>
        <p className="text-sm font-semibold text-muted">{v.organiser} invited you to pay your share</p>
        <h1 className="text-2xl font-extrabold tracking-tight">{items || "Your trip"}</h1>
        <p className="mt-1 text-sm text-muted">
          Booking {v.trip.ref}
          {v.trip.startDate ? ` · ${date(v.trip.startDate)}` : ""}
        </p>
      </div>
      <div className="rounded-2xl bg-primary-soft p-4">
        <p className="text-sm text-primary-ink">{v.memberName}, your share</p>
        <p className="text-3xl font-extrabold tracking-tight text-primary-ink">{rupees(v.amountPaise)}</p>
      </div>
      <div className="space-y-1.5">
        <div className="h-2.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={v.progress.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Group payment progress">
          <div className="h-full rounded-full bg-success transition-all" style={{ width: `${v.progress.percent}%` }} />
        </div>
        <p className="text-xs text-muted">
          {v.progress.paidShares} of {v.progress.totalShares} people have paid · {rupees(v.progress.paidPaise)} of {rupees(v.progress.totalPaise)}
        </p>
      </div>
      {v.status === "PAID" || paid ? (
        <Alert tone="success">
          <span className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> Thank you, your share is paid.{v.groupStatus === "COMPLETE" ? " The trip is confirmed." : " The trip confirms once everyone has paid."}
          </span>
        </Alert>
      ) : v.canPay ? (
        <>
          <p className="text-sm text-muted">Pay by {dateTime(v.expiresAt)}. If the group does not finish paying in time, the seats are released and anything paid is refunded.</p>
          {pay.error && <Alert>{pay.error instanceof Error && !("problem" in pay.error) ? pay.error.message : errorText(pay.error)}</Alert>}
          <Button className="w-full" loading={pay.isPending} onClick={() => pay.mutate()}>
            Pay {rupees(v.amountPaise)}
          </Button>
        </>
      ) : (
        <Alert tone="warning">{v.reason ?? "This payment link is closed."}</Alert>
      )}
    </Card>
  );
}
