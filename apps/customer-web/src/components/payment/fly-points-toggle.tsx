"use client";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { BadgeCheck, Gift, Sparkles } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Input } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";
import type { PaymentOrder } from "@/types/api";

/** What the server says this payment can take: points are used oldest first, each at the value it was earned at. */
type Room = { balance: number; minPoints: number; maxSharePercent: number; maxPoints: number; maxValuePaise: number; halfPoints: number; halfValuePaise: number; valuePaise?: number };

// Warm "reward" colours, set inline so they always render.
const OFFER_STYLE = { backgroundColor: "#fff7e8", backgroundImage: "linear-gradient(120deg, #fff4dc 0%, #ffe9c2 55%, #ffd99a 100%)" };
const SAVED_STYLE = { backgroundColor: "#ecfdf3", backgroundImage: "linear-gradient(120deg, #ecfdf3 0%, #d1fadf 100%)" };

/**
 * Fly Points as an offer at payment: what the customer can save, one tap to apply it, and a clear "saved" state. The
 * amounts come from the server, which knows each point's value and the share of the booking points may still pay.
 * Taking them off gives the points straight back.
 */
export function FlyPointsToggle({ order, onChange }: { order: PaymentOrder; onChange: (order: PaymentOrder) => void }) {
  const open = !order.points && !order.wallet && !order.charge;
  const room = useQuery({ queryKey: ["fly-points-room", order.orderId], queryFn: () => api<Room>(`checkout/${order.orderId}/fly-points`), enabled: open });
  const me = useQuery({ queryKey: ["loyalty"], queryFn: () => api<{ points: number; rules: { paisePer100Points: number } }>("me/loyalty") });
  const [custom, setCustom] = useState(false);
  const [points, setPoints] = useState("");
  const r = room.data;
  const n = r ? Math.min(Math.floor(Number(points)) || 0, r.maxPoints) : 0;
  // The value of a typed number of points, asked of the server (points may have different values).
  const quote = useQuery({ queryKey: ["fly-points-room", order.orderId, n], queryFn: () => api<Room>(`checkout/${order.orderId}/fly-points?points=${n}`), enabled: open && custom && !!r && n >= r.minPoints, placeholderData: keepPreviousData });
  const after = (o: PaymentOrder) => {
    onChange(o);
    setCustom(false);
    setPoints("");
    me.refetch();
    room.refetch();
  };
  const apply = useMutation({ mutationFn: (k: number) => api<PaymentOrder>(`checkout/${order.orderId}/fly-points`, { method: "POST", body: { points: k } }), onSuccess: after });
  const remove = useMutation({ mutationFn: () => api<PaymentOrder>(`checkout/${order.orderId}/wallet`, { method: "DELETE" }), onSuccess: after });

  if (order.points) {
    const rest = order.wallet?.remainingPaise ?? order.amountPaise - order.points.valuePaise;
    return (
      <div className="relative overflow-hidden rounded-2xl border border-emerald-200 p-4 sm:p-5" style={SAVED_STYLE}>
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm" aria-hidden>
            <BadgeCheck className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-extrabold text-emerald-900">You saved {rupees(order.points.valuePaise)} with Fly Points</p>
            <p className="text-sm text-emerald-800">
              {order.points.points.toLocaleString("en-IN")} points applied · you now pay <strong>{rupees(rest)}</strong>
            </p>
          </div>
          <Button variant="ghost" className="text-emerald-900 hover:bg-white/60" loading={remove.isPending} onClick={() => remove.mutate()}>
            Remove
          </Button>
        </div>
        {remove.error && <div className="mt-3"><Alert>{errorText(remove.error)}</Alert></div>}
      </div>
    );
  }
  // Wallet already on this payment, a foreign-currency charge, or nothing the points can pay here.
  if (!open || !r || r.maxPoints < r.minPoints || r.maxValuePaise <= 0) return null;

  const per100 = me.data?.rules.paisePer100Points;
  const quoted = quote.data?.valuePaise;
  // What was typed, before it is held to the limit, so the customer is told why the number changed.
  const typed = Math.floor(Number(points)) || 0;
  const hint = typed > r.maxPoints ? `You can use up to ${r.maxPoints.toLocaleString("en-IN")} Fly Points on this payment (${rupees(r.maxValuePaise)})` : typed > 0 && typed < r.minPoints ? `Use at least ${r.minPoints.toLocaleString("en-IN")} Fly Points` : null;
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#f3c46b] p-4 shadow-[0_10px_30px_-18px_rgb(168_117_42/0.6)] sm:p-5" style={OFFER_STYLE}>
      <Sparkles aria-hidden className="pointer-events-none absolute -right-3 -top-3 size-24 text-[#f5b94a]/30" />
      <div className="relative flex flex-wrap items-center gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#0e1b2b] text-[#ffd99a] shadow-sm" aria-hidden>
          <Gift className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#a8752a]">Your Fly Points</p>
          <p className="text-lg font-extrabold leading-snug text-[#0e1b2b] sm:text-xl">Save up to {rupees(r.maxValuePaise)} on this booking</p>
          <p className="text-sm text-[#5a4521]">
            You have {r.balance.toLocaleString("en-IN")} points{per100 ? ` · 100 points = ${rupees(per100)} for points earned now` : ""} · up to {r.maxSharePercent}% of the booking
          </p>
        </div>
        <Button className="!bg-[#0e1b2b] !text-white hover:!bg-[#a8752a]" loading={apply.isPending && apply.variables === r.maxPoints} onClick={() => apply.mutate(r.maxPoints)}>
          Apply {rupees(r.maxValuePaise)} off
        </Button>
      </div>

      <div className="relative mt-3 flex flex-wrap items-center gap-2 text-sm">
        {!custom ? (
          <>
            {r.halfPoints > 0 && (
              <button type="button" disabled={apply.isPending} onClick={() => apply.mutate(r.halfPoints)} className="rounded-full border border-[#e2b765] bg-white/70 px-3 py-1.5 font-semibold text-[#0e1b2b] transition hover:bg-white">
                Use half: {rupees(r.halfValuePaise)}
              </button>
            )}
            <button type="button" onClick={() => setCustom(true)} className="rounded-full px-3 py-1.5 font-semibold text-[#7a5a1d] underline-offset-2 hover:underline">
              Choose how many points
            </button>
          </>
        ) : (
          <form
            className="flex w-full flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (n >= r.minPoints) apply.mutate(n);
            }}
          >
            <Input aria-label="Fly Points to use" type="number" inputMode="numeric" step={1} autoFocus placeholder={`${r.minPoints} to ${r.maxPoints}`} value={points} onChange={(e) => setPoints(e.target.value)} className="w-40 bg-white" />
            <Button type="submit" variant="secondary" loading={apply.isPending && apply.variables === n} disabled={n < r.minPoints}>
              {n >= r.minPoints ? `Use ${n.toLocaleString("en-IN")} points${quoted !== undefined ? ` for ${rupees(quoted)}` : ""}` : "Use points"}
            </Button>
            <button type="button" onClick={() => setCustom(false)} className="px-2 text-sm text-[#7a5a1d] hover:underline">
              Cancel
            </button>
            {hint && <p role="status" className="w-full text-sm font-semibold text-[#9a3412]">{hint}</p>}
          </form>
        )}
      </div>
      {apply.error && <div className="relative mt-3"><Alert>{errorText(apply.error)}</Alert></div>}
    </div>
  );
}
