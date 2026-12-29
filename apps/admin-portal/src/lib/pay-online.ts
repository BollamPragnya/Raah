"use client";
import { api } from "@/lib/api";

/** What the server returns when a payment is opened. The amount is the server's; the page only shows it. */
export interface CommercialOrder {
  paymentId: string;
  type: string;
  amountPaise: number;
  currency: string;
  description: string;
  gateway: string | null;
  gatewayOrderId: string | null;
  checkout: Record<string, string> | null;
  environment: "sandbox" | "production";
}

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open(): void; on(ev: string, cb: (r: unknown) => void): void };
    Cashfree?: (cfg: { mode: "sandbox" | "production" }) => { checkout(o: Record<string, unknown>): Promise<unknown> };
  }
}

const loaded = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  const known = loaded.get(src);
  if (known) return known;
  const p = new Promise<void>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => { loaded.delete(src); reject(new Error("Could not load the payment window. Check your connection and try again.")); };
    document.head.appendChild(el);
  });
  loaded.set(src, p);
  return p;
}

export type PayResult = { status: "SUCCEEDED" | "PENDING" | "FAILED" };

/**
 * Pays a fee online. The server decides the amount and, after checkout, asks the gateway what happened: the browser
 * reporting success changes nothing by itself. Resolves with the status the server confirmed.
 */
export async function payOnline(req: { type: string; targetId?: string }, label = "Raah"): Promise<PayResult> {
  const order = await api<CommercialOrder>("tenant/commercial-payments/orders", { method: "POST", body: req, idempotent: true });
  const verify = (gatewayPaymentId?: string, signature?: string) => api<{ status: PayResult["status"] }>(`tenant/commercial-payments/${order.paymentId}/verify`, { method: "POST", body: { gatewayPaymentId, signature } });

  if (order.gateway === "razorpay") {
    await loadScript("https://checkout.razorpay.com/v1/checkout.js");
    return new Promise<PayResult>((resolve, reject) => {
      const rz = new window.Razorpay!({
        key: order.checkout?.key, order_id: order.checkout?.orderId, amount: order.amountPaise, currency: order.currency, name: label, description: order.description,
        handler: (r: { razorpay_payment_id: string; razorpay_signature: string }) => { verify(r.razorpay_payment_id, r.razorpay_signature).then(resolve, reject); },
        modal: { ondismiss: () => reject(new Error("Payment window closed. You can try again.")) },
      });
      rz.on("payment.failed", () => reject(new Error("The payment failed. You can try again.")));
      rz.open();
    });
  }
  if (order.gateway === "cashfree") {
    await loadScript("https://sdk.cashfree.com/js/v3/cashfree.js");
    if (!window.Cashfree) throw new Error("Could not load the payment window");
    await window.Cashfree({ mode: order.environment }).checkout({ paymentSessionId: order.checkout?.paymentSessionId, redirectTarget: "_modal" });
    return verify();
  }
  throw new Error("Online payment is not available in this environment. Pay by bank transfer and ask Raah to record it.");
}
