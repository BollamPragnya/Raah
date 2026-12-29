"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, CreditCard, Headset, Hourglass, LockKeyhole, Plane, ShieldCheck, TreePalm, Wallet } from "lucide-react";
import "./payment-dashboard.css";
import { PayExtras } from "@/components/common/pay-extras";
import { FlyPointsToggle } from "@/components/payment/fly-points-toggle";
import { WalletToggle } from "@/components/payment/wallet-toggle";
import { Alert, Button, Card, Spinner, BackLink } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { useCurrency } from "@/hooks/use-currency";
import { date, money, rupees } from "@/lib/format";
import type { Booking, PaymentOrder } from "@/types/api";

declare global {
  interface Window {
    Cashfree?: (cfg: { mode: "sandbox" | "production" }) => { checkout(o: Record<string, unknown>): Promise<{ error?: { message?: string }; paymentDetails?: unknown } | undefined> };
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load the payment window"));
    document.head.appendChild(s);
  });
}

function Countdown({ until, onDone }: { until: string; onDone: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.floor((new Date(until).getTime() - Date.now()) / 1000)));
  useEffect(() => {
    if (left <= 0) return onDone();
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left, onDone]);
  return (
    <span className="font-mono tabular-nums" aria-live="off">
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
    </span>
  );
}

/** Creates (or reuses) the payment order for a held booking and takes payment. */
export function PayPanel({ booking, plan, onPlanChange, offer }: { booking: Pick<Booking, "id" | "ref" | "totalPaise" | "holdExpiresAt">; plan: "FULL" | "TOKEN"; onPlanChange?: (plan: "FULL" | "TOKEN") => void; /** The offer already taken off this booking's total. */ offer?: { code: string; savingPaise: number } }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [expired, setExpired] = useState(false);
  const { info, currency, choose } = useCurrency();

  // The same key per booking+plan means a retry after a dropped connection reuses the order.
  const order = useQuery({
    queryKey: ["order", booking.id, plan, currency],
    enabled: !!info,
    queryFn: () => api<PaymentOrder>("payments/orders", { method: "POST", body: { bookingId: booking.id, plan, currency }, idempotent: `order-${booking.id}-${plan}-${currency}` }),
    staleTime: Infinity,
    retry: false,
  });

  const orderKey = ["order", booking.id, plan, currency];
  const verify = (o: PaymentOrder, gatewayPaymentId: string, signature?: string) =>
    api("payments/verify", { method: "POST", body: { orderId: o.orderId, gatewayPaymentId, signature } }).then(() => router.push(`/payment/${booking.ref}`));

  /** Cashfree gives the page no payment id: ask our server what happened to the order, then end on the right page. */
  const settle = async (o: PaymentOrder) => {
    const r = await api<{ status: "CAPTURED" | "FAILED" | "PENDING"; reason?: string }>("payments/verify", { method: "POST", body: { orderId: o.orderId } });
    if (r.status === "CAPTURED") return router.push(`/payment/${booking.ref}`);
    if (r.status === "FAILED") throw new Error(r.reason ? `The payment failed: ${r.reason}. You can try again.` : "The payment failed. You can try again.");
    throw new Error("The payment was not completed. You can try again.");
  };

  const pay = useMutation({
    mutationFn: async (o: PaymentOrder) => {
      if (o.gateway === "mock") {
        const sim = await api<{ gatewayPaymentId: string; signature: string }>("payments/dev/simulate", { method: "POST", body: { orderId: o.orderId } });
        return verify(o, sim.gatewayPaymentId, sim.signature);
      }
      if (o.gateway === "cashfree") {
        await loadScript("https://sdk.cashfree.com/js/v3/cashfree.js");
        const session = await api<{ paymentSessionId: string; environment: "sandbox" | "production" }>("payments/cashfree/session", { method: "POST", body: { orderId: o.orderId } });
        if (!window.Cashfree) throw new Error("Could not load the payment window");
        // Success, failure and "closed the window" all end the same way: our server decides, never the browser.
        await window.Cashfree({ mode: session.environment }).checkout({ paymentSessionId: session.paymentSessionId, redirectTarget: "_modal" });
        return settle(o);
      }
      throw new Error(`This payment method is unavailable. Please contact support to pay.`);
    },
  });

  if (expired) {
    return (
      <Alert tone="warning">
        Your seats were released because payment was not completed in time. <Link className="underline" href="/search">Start again</Link>.
      </Alert>
    );
  }

  return (
    <div className="hp-dashboard space-y-4">
    <BackLink href="/search?type=package">Back to holidays</BackLink>
    <header className="hp-hero"><div><h1>Complete your <span>Booking</span></h1><p>Complete your payment to confirm your next getaway.</p><ul className="hp-benefits"><li><LockKeyhole /><div><strong>Secure payment</strong><small>Provider checkout</small></div></li><li><CreditCard /><div><strong>Booking confirmation</strong><small>After payment verification</small></div></li><li><ShieldCheck /><div><strong>Clear pricing</strong><small>Your live total below</small></div></li><li><Headset /><div><strong>Travel support</strong><small>We’re here to help</small></div></li></ul></div><div className="hp-callout"><TreePalm /><p>You’re just one step away from<br /><strong>an amazing holiday!</strong></p></div></header>
    <Card className="hp-payment-card space-y-4 p-5">
      <div className="hp-payment-heading flex items-center justify-between">
        <div className="hp-payment-title"><span className="hp-icon"><CreditCard /></span><div><h2 className="text-lg font-bold">Pay for booking {booking.ref}</h2><p>Complete your payment to confirm your booking. Your seats are reserved for a limited time.</p></div></div>
        {booking.holdExpiresAt && (
          <p className="hp-hold text-sm text-muted">
            <Hourglass size={18} /> Seats held for <Countdown until={booking.holdExpiresAt} onDone={() => setExpired(true)} />
          </p>
        )}
      </div>

      {info && info.supported.length > 1 && (
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted">Pay in</span>
          <select className="rounded-lg border border-border bg-surface px-2 py-1" value={currency} onChange={(e) => choose(e.target.value)} disabled={pay.isPending}>
            {info.supported.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      )}

      {!info || order.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner /> Preparing your payment...
        </p>
      ) : order.error ? (
        <div className="space-y-3">
          <Alert>{errorText(order.error)}</Alert>
          {plan === "FULL" && onPlanChange && (
            <Button variant="secondary" className="w-full" onClick={() => onPlanChange("TOKEN")}>
              Pay a deposit now instead
            </Button>
          )}
        </div>
      ) : order.data ? (
        <>
          <dl className="hp-totals space-y-1 text-sm">
            <div className="hp-trip-total flex justify-between">
              <dt className="text-muted"><Plane /><span><strong>Trip total</strong><small>Total amount for all travellers</small></span></dt>
              <dd>{rupees(booking.totalPaise)}</dd>
            </div>
            {offer && (
              <div className="rounded-xl border border-success/30 bg-success/10 px-3 py-2 text-xs font-semibold text-success">
                Offer {offer.code} applied: you saved {rupees(offer.savingPaise)}. This total already includes it.
              </div>
            )}
            {order.data.plan.kind === "TOKEN" && (
              <div className="flex justify-between">
                <dt className="text-muted">Balance {order.data.plan.balanceDueAt ? `due ${date(order.data.plan.balanceDueAt)}` : "later"}</dt>
                <dd>{rupees(order.data.plan.balancePaise)}</dd>
              </div>
            )}
            <div className="hp-pay-total flex justify-between border-t border-border pt-2 text-base font-bold">
              <dt><Wallet /><span><strong>Pay now</strong><small>Amount to be charged today</small></span></dt>
              <dd>{order.data.charge ? money(order.data.charge.amountMinor, order.data.charge.currency) : rupees(order.data.wallet ? order.data.wallet.remainingPaise : order.data.amountPaise)}</dd>
            </div>
            {order.data.charge && (
              <p className="text-xs text-muted">
                Equivalent to {rupees(order.data.amountPaise)}. Converted at today&apos;s rate; your bank may add its own fees.
              </p>
            )}
          </dl>
          <FlyPointsToggle order={order.data} onChange={(o) => qc.setQueryData(orderKey, o)} />
          <WalletToggle order={order.data} onChange={(o) => qc.setQueryData(orderKey, o)} onPaid={() => router.push(`/payment/${booking.ref}`)} />
          {order.data.gateway === "mock" && <Alert tone="info">Test payments are on. Paying here simulates a successful card payment.</Alert>}
          {pay.error && <Alert>{pay.error instanceof Error && !("problem" in pay.error) ? pay.error.message : errorText(pay.error)}</Alert>}
          {order.data.wallet && order.data.wallet.remainingPaise === 0 ? (
            <Alert tone="success">Paid from your wallet. Confirming your booking...</Alert>
          ) : (
            <Button className="hp-pay-button w-full" loading={pay.isPending} onClick={() => pay.mutate(order.data)}>
              <LockKeyhole size={19} /> Pay {order.data.charge ? money(order.data.charge.amountMinor, order.data.charge.currency) : rupees(order.data.wallet ? order.data.wallet.remainingPaise : order.data.amountPaise)}<ArrowRight className="hp-pay-arrow" size={20} />
            </Button>
          )}
        </>
      ) : null}
    </Card>
    {order.data?.gateway === "mock" && <PayExtras booking={booking} />}
    </div>
  );
}
