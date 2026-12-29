"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button, Card, Field, Loading, Textarea } from "@/components/ui/kit";
import { api, ApiError, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";

interface Preview {
  refundPaise: number;
  feePaise: number;
}

/** Cancel one traveller. The refund shown is previewed first (dry run) and the real cancel must match it. */
export function CancelTraveller({ bookingRef, travellerId, name, onClose }: { bookingRef: string; travellerId: string; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [changed, setChanged] = useState(false);
  const url = `bookings/${bookingRef}/travellers/${travellerId}/cancel`;
  const key = ["cancel-traveller", bookingRef, travellerId];
  const preview = useQuery({ queryKey: key, queryFn: () => api<Preview>(url, { method: "POST", body: { dryRun: true } }), staleTime: 0, gcTime: 0 });
  const cancel = useMutation({
    mutationFn: () => api(url, { method: "POST", body: { reason, expectedRefundPaise: preview.data!.refundPaise } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["booking", bookingRef] });
      qc.invalidateQueries({ queryKey: ["trips"] });
      onClose();
    },
    onError: (e) => {
      // The refund moved (a cancellation tier passed): take the new figure and let the customer decide again.
      if (e instanceof ApiError && e.code === "PRC_QUOTE_STALE") {
        qc.setQueryData(key, (e.problem as unknown as { quote: Preview }).quote);
        setChanged(true);
      }
    },
  });
  const stale = cancel.error instanceof ApiError && cancel.error.code === "PRC_QUOTE_STALE";
  const p = preview.data;
  return (
    <Card className="space-y-3 p-4">
      <h3 className="font-semibold">Cancel {name}</h3>
      {preview.isLoading ? (
        <Loading className="h-16" />
      ) : preview.error || !p ? (
        <Alert>{errorText(preview.error)}</Alert>
      ) : (
        <p className="text-sm">
          If you cancel {name}, you get back <strong>{rupees(p.refundPaise)}</strong>
          {p.feePaise > 0 ? `, with ${rupees(p.feePaise)} in cancellation charges` : ""}. Everyone else stays booked.
        </p>
      )}
      {changed && <Alert tone="warning">The refund changed since you opened this. Check the new amount, then confirm.</Alert>}
      <Field label="Why are you cancelling?">
        <Textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {cancel.error && !stale && <Alert>{errorText(cancel.error)}</Alert>}
      <div className="flex gap-3">
        <Button variant="danger" loading={cancel.isPending} disabled={!p || reason.trim().length < 3} onClick={() => cancel.mutate()}>
          Confirm cancellation
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Keep {name}
        </Button>
      </div>
    </Card>
  );
}
