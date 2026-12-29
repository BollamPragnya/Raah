"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { Alert } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";
import type { PaymentOrder } from "@/types/api";

interface WalletSummary {
  balancePaise: number;
}

interface Applied {
  appliedPaise: number;
  remainingPaise: number;
  captured: boolean;
  order: PaymentOrder;
}

/**
 * Pay part or all of an order from the wallet. Turning it on debits the wallet and asks the card for the rest; if the
 * wallet covers everything the booking is confirmed straight away and no card is needed. Turning it off gives it back.
 */
export function WalletToggle({ order, onChange, onPaid }: { order: PaymentOrder; onChange: (order: PaymentOrder) => void; onPaid: () => void }) {
  const wallet = useQuery({ queryKey: ["wallet-balance"], queryFn: () => api<WalletSummary>("me/wallet") });
  const on = !!order.wallet;
  const apply = useMutation({
    mutationFn: () => api<Applied>(`checkout/${order.orderId}/wallet`, { method: "POST", body: { amountPaise: 0 } }),
    onSuccess: (r) => {
      onChange(r.order);
      wallet.refetch();
      if (r.captured) onPaid();
    },
  });
  const remove = useMutation({
    mutationFn: () => api<PaymentOrder>(`checkout/${order.orderId}/wallet`, { method: "DELETE" }),
    onSuccess: (o) => {
      onChange(o);
      wallet.refetch();
    },
  });
  const balance = wallet.data?.balancePaise ?? 0;
  // Fly Points are on this payment instead (shown by their own control).
  if (order.points) return null;
  if (!on && balance <= 0) return null;
  const busy = apply.isPending || remove.isPending;
  const covers = Math.min(balance, order.amountPaise);

  return (
    <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
      <label className="flex cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={on}
          disabled={busy}
          onChange={(e) => (e.target.checked ? apply.mutate() : remove.mutate())}
        />
        <span className="flex flex-1 items-center gap-2">
          <Wallet className="size-4 text-primary" aria-hidden />
          <span>
            Use my wallet balance <span className="text-muted">({rupees(on ? (order.wallet?.appliedPaise ?? 0) + balance : balance)} available)</span>
          </span>
        </span>
        {on && <span className="font-semibold">-{rupees(order.wallet?.appliedPaise ?? 0)}</span>}
      </label>
      {!on && covers >= order.amountPaise && <p className="text-xs text-muted">Your wallet covers this whole booking, so you will not need a card.</p>}
      {on && order.wallet && order.wallet.remainingPaise > 0 && <p className="text-xs text-muted">The rest, {rupees(order.wallet.remainingPaise)}, is paid by card below.</p>}
      {(apply.error || remove.error) && <Alert>{errorText(apply.error ?? remove.error)}</Alert>}
    </div>
  );
}
