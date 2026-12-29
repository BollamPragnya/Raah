"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, Card, Loading } from "@/components/ui/kit";
import { api, ApiError, errorText } from "@/lib/api";
import { date, rupees } from "@/lib/format";

interface PublicQuote {
  customerName: string | null;
  validUntil: string;
  totalPaise: number;
  note: string | null;
  items: Array<{ productType: string; productId: string; adults: number; children: number }>;
  /** { lines, steps }: `steps` are the customer-facing price lines (trip price, offers, taxes). */
  breakdown: { steps?: Array<{ label: string; amountPaise: number }> } | null;
  status: string;
}

/** The page behind the "pay link" a consultant sends: review the quote, then continue to checkout. */
export function SharedQuote({ token }: { token: string }) {
  const router = useRouter();
  const q = useQuery({ queryKey: ["shared-quote", token], queryFn: () => api<PublicQuote>(`q/${token}`), retry: false });
  const accept = useMutation({
    mutationFn: () => api(`q/${token}/accept`, { method: "POST" }),
    onSuccess: () => router.push("/checkout"),
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) router.push(`/login?next=${encodeURIComponent(`/q/${token}`)}`);
    },
  });

  if (q.isLoading) return <Loading className="h-64" />;
  if (q.error || !q.data) return <Alert>{q.error instanceof ApiError && q.error.status === 410 ? "This link has expired or was already used. Ask your consultant for a new one." : errorText(q.error)}</Alert>;
  const d = q.data;
  const expired = new Date(d.validUntil) < new Date() || d.status === "EXPIRED";

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{d.customerName ? `A trip for ${d.customerName}` : "Your trip quote"}</h1>
        <Badge tone={expired ? "danger" : d.status === "ACCEPTED" ? "success" : "info"}>{expired ? "Expired" : d.status === "ACCEPTED" ? "Accepted" : "Ready"}</Badge>
      </div>
      {d.note && <p className="whitespace-pre-line rounded-lg bg-surface-2 p-3 text-sm">{d.note}</p>}
      <ul className="space-y-1 text-sm">
        {d.items.map((i, n) => (
          <li key={n} className="text-muted">
            {i.productType.toLowerCase().replace("_", " ")} · {i.adults} adult{i.adults === 1 ? "" : "s"}{i.children ? `, ${i.children} child${i.children === 1 ? "" : "ren"}` : ""}
          </li>
        ))}
      </ul>
      {(d.breakdown?.steps?.length ?? 0) > 0 && (
        <div className="space-y-1 border-t border-border pt-3 text-sm">
          {d.breakdown!.steps!.map((b) => (
            <div key={b.label} className="flex justify-between">
              <span className="text-muted">{b.label}</span>
              <span>{rupees(b.amountPaise)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="flex justify-between border-t border-border pt-3 text-xl font-bold">
        <span>Total</span>
        <span>{rupees(d.totalPaise)}</span>
      </div>
      <p className="text-xs text-muted">Valid until {date(d.validUntil)}. We re-check the price when you continue.</p>
      {accept.error && !(accept.error instanceof ApiError && accept.error.status === 401) && <Alert>{errorText(accept.error)}</Alert>}
      <Button className="w-full" disabled={expired} loading={accept.isPending} onClick={() => accept.mutate()}>
        Continue to checkout
      </Button>
    </Card>
  );
}
