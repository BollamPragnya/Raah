"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Alert, Badge, Button, Card, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { confirmDialog } from "@/components/ui/confirm";

interface MyRequest {
  reference: string | null;
  status: string;
  source: string;
  destinationInterest: string | null;
  productTitle: string | null;
  productUrl: string | null;
  travelFrom: string | null;
  travelTo: string | null;
  travellers: number | null;
  createdAt: string;
  firstResponseAt: string | null;
  closedAt: string | null;
  followUpAt: string | null;
  followUpKind: string | null;
  promiseMinutes: number;
  canCancel: boolean;
}

const STATUS: Record<string, { text: string; tone: "warning" | "info" | "success" | "neutral" | "danger" }> = {
  NEW: { text: "Waiting for our call", tone: "warning" },
  CONTACTED: { text: "In progress", tone: "info" },
  QUOTED: { text: "Quote sent", tone: "info" },
  WON: { text: "Booked", tone: "success" },
  LOST: { text: "Closed", tone: "neutral" },
  CANCELLED: { text: "Cancelled by you", tone: "neutral" },
};
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Every trip the customer has asked us about, with its reference and status; open ones can be cancelled. */
export function MyRequests() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-requests"], queryFn: () => api<MyRequest[]>("me/requests") });
  const cancel = useMutation({
    mutationFn: (reference: string) => api(`me/requests/${encodeURIComponent(reference)}/cancel`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["my-requests"] }),
  });

  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error) return <Alert>{errorText(q.error)}</Alert>;
  if (!q.data?.length) {
    return (
      <Card className="space-y-3 p-6 text-center">
        <p>You have not asked us about a trip yet.</p>
        <Link href="/callback" className="font-semibold text-primary-ink underline">
          Talk to a travel consultant
        </Link>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      {cancel.error && <Alert>{errorText(cancel.error)}</Alert>}
      {q.data.map((r) => {
        const s = STATUS[r.status] ?? { text: r.status, tone: "neutral" as const };
        return (
          <Card key={r.reference ?? r.createdAt} className="space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                {r.productUrl ? (
                  <Link href={r.productUrl} className="underline">
                    {r.productTitle ?? r.destinationInterest}
                  </Link>
                ) : (
                  (r.productTitle ?? r.destinationInterest ?? "A trip")
                )}
              </h2>
              <Badge tone={s.tone}>{s.text}</Badge>
            </div>
            <p className="text-sm text-muted">
              Reference <span className="font-mono">{r.reference}</span> · asked {when(r.createdAt)}
              {r.travelFrom ? ` · travelling ${r.travelFrom.slice(0, 10)}${r.travelTo ? ` to ${r.travelTo.slice(0, 10)}` : ""}` : ""}
              {r.travellers ? ` · ${r.travellers} traveller${r.travellers === 1 ? "" : "s"}` : ""}
            </p>
            {r.status === "NEW" && <p className="text-sm">We will call you within {r.promiseMinutes} minutes of our working hours (9am to 9pm).</p>}
            {r.followUpAt && r.followUpKind === "CALL" && r.canCancel && new Date(r.followUpAt) > new Date() && <p className="text-sm">As agreed, your consultant will call you again on {when(r.followUpAt)}.</p>}
            {r.canCancel && r.reference && (
              <Button variant="secondary" loading={cancel.isPending && cancel.variables === r.reference} onClick={async () => (await confirmDialog("Cancel this request? We will not call you about it.")) && cancel.mutate(r.reference!)}>
                Cancel this request
              </Button>
            )}
          </Card>
        );
      })}
    </div>
  );
}
