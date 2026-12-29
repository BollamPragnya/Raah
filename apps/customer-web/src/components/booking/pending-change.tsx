"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PayPanel } from "@/components/common/pay-panel";
import { Alert, Button, Card } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";

export interface PendingModification {
  id: string;
  kind: string;
  deltaPaise: number;
  feePaise: number;
}

const WHAT: Record<string, string> = { CHANGE_DATE: "new travel date", ADD_TRAVELLER: "extra travellers", CHANGE_ITEMS: "changes" };

/** A change that needs payment: pay to apply it, or drop it. Nothing about the booking changes until the payment lands. */
export function PendingChange({ bookingId, bookingRef, change }: { bookingId: string; bookingRef: string; change: PendingModification }) {
  const qc = useQueryClient();
  const [paying, setPaying] = useState(false);
  const discard = useMutation({
    mutationFn: () => api(`bookings/${bookingRef}/modifications/${change.id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["booking", bookingRef] }),
  });
  return (
    <Card className="space-y-3 border-primary p-4">
      <h2 className="font-semibold">Your {WHAT[change.kind] ?? "changes"} will apply once you pay</h2>
      <p className="text-sm text-muted">
        Amount due {rupees(change.deltaPaise)}
        {change.feePaise > 0 ? ` (includes a ${rupees(change.feePaise)} change fee)` : ""}. Until then your booking stays as it was.
      </p>
      {discard.error && <Alert>{errorText(discard.error)}</Alert>}
      {paying ? (
        <PayPanel booking={{ id: bookingId, ref: bookingRef, totalPaise: change.deltaPaise, holdExpiresAt: null }} plan="FULL" />
      ) : (
        <div className="flex gap-3">
          <Button onClick={() => setPaying(true)}>Pay {rupees(change.deltaPaise)}</Button>
          <Button variant="ghost" loading={discard.isPending} onClick={() => discard.mutate()}>
            Drop this change
          </Button>
        </div>
      )}
    </Card>
  );
}
