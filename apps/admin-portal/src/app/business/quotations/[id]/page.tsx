"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { PricingBreakdown } from "@/components/business/pricing-breakdown";
import { confirmDialog } from "@/components/ui/confirm";
import { KeyValue, PageHeader } from "@/components/ui/data";
import { FormDialog, type DialogField } from "@/components/ui/form-dialog";
import { Alert, BackLink, Badge, Button, Card, Skeleton } from "@/components/ui/kit";
import { toast } from "@/components/ui/toast";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { date, dateTime, statusLabel } from "@/lib/format";
import { QUOTE_TONE, type Quotation } from "@/lib/quotations";

export default function QuotationPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { active, can } = useTenantSession();
  const [converting, setConverting] = useState(false);
  const key = ["tenant-quotation", active?.id, id];
  const q = useQuery({ queryKey: key, enabled: Boolean(active), queryFn: () => api<Quotation>(`tenant/quotations/${id}`) });
  const customers = useQuery({ queryKey: ["tenant-customers-pick", active?.id], enabled: Boolean(active), queryFn: () => api<{ items: Array<{ id: string; name: string; phone: string | null }> }>("tenant/customers", { query: { pageSize: 100 } }) });
  const done = (d: Quotation, msg: string) => { qc.setQueryData(key, d); void qc.invalidateQueries({ queryKey: ["tenant-quotations"] }); toast.success(msg); };
  const send = useMutation({ mutationFn: () => api<Quotation>(`tenant/quotations/${id}/send`, { method: "POST", body: {} }), onSuccess: (d) => done(d, `Quotation ${d.number} is marked as sent. Its price is now frozen.`), onError: (e) => toast.error(errorText(e)) });
  const cancel = useMutation({ mutationFn: () => api<Quotation>(`tenant/quotations/${id}/cancel`, { method: "POST" }), onSuccess: (d) => done(d, `Quotation ${d.number} was cancelled.`), onError: (e) => toast.error(errorText(e)) });
  const convert = useMutation({
    mutationFn: (v: Record<string, string>) => api<{ ref: string; sellingPaise: number }>(`tenant/quotations/${id}/convert`, { method: "POST", body: { customerId: v.customerId || undefined, pan: v.pan || undefined, advancePercent: v.advancePercent ? Number(v.advancePercent) : undefined, sendAdvanceLink: v.sendLink === "yes" } }),
    onSuccess: (r) => { setConverting(false); void qc.invalidateQueries({ queryKey: ["tenant-quotations"] }); void qc.invalidateQueries({ queryKey: ["tenant-bookings"] }); toast.success(`Booking ${r.ref} was created at the quoted price.`); router.push(`/business/bookings/${r.ref}`); },
  });

  const x = q.data;
  if (!x) return <Skeleton className="h-64" />;
  const open = x.status === "DRAFT" || x.status === "SENT";
  const fields: DialogField[] = [
    ...(x.customerId ? [] : [{ name: "customerId", label: "Customer", type: "select" as const, options: [{ value: "", label: "Choose a customer" }, ...(customers.data?.items.map((c) => ({ value: c.id, label: `${c.name}${c.phone ? ` · ${c.phone}` : ""}` })) ?? [])] }]),
    ...(x.international ? [{ name: "pan", label: "Lead traveller's PAN", hint: "Required for international trips (tax collected at source)", maxLength: 10, autoComplete: "off" }] : []),
    { name: "sendLink", label: "Send the advance payment link to the customer now?", type: "select", options: [{ value: "yes", label: "Yes, send it" }, { value: "no", label: "No, I will send it later" }] },
  ];

  return (
    <div className="space-y-6">
      <BackLink href="/business/quotations">Quotations</BackLink>
      <PageHeader title={x.number} subtitle={x.title}><Badge tone={QUOTE_TONE[x.status]}>{statusLabel(x.status)}</Badge></PageHeader>
      <FormDialog
        open={converting}
        title="Create the booking"
        description={`The booking is created at exactly ${x.number}'s price. If Raah's price for this trip has gone up since, you will be asked to make a new quotation.`}
        fields={fields}
        submitLabel="Create booking"
        loading={convert.isPending}
        error={convert.isError ? errorText(convert.error) : undefined}
        onSubmit={(v) => convert.mutate(v)}
        onClose={() => setConverting(false)}
      />
      {x.status === "EXPIRED" && <Alert tone="warning">This quotation expired on {date(x.validUntil)}. Create a new one to continue.</Alert>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <KeyValue rows={[["Customer", x.customer?.name ?? "Not chosen yet"], ["Trip", x.title], ["Travel", `${date(x.travelFrom)}${x.travelTo ? ` to ${date(x.travelTo)}` : ""}`], ["Travellers", `${x.adults} adult${x.adults === 1 ? "" : "s"}${x.children ? `, ${x.children} child${x.children === 1 ? "" : "ren"}` : ""}`], ["Created", dateTime(x.createdAt)], ...(x.sentAt ? [["Sent", dateTime(x.sentAt)] as [string, string]] : []), ...(x.validUntil ? [["Valid until", dateTime(x.validUntil)] as [string, string]] : [])]} />
          {x.notes && <p className="rounded-xl bg-surface-2 p-3 text-sm">{x.notes}</p>}
          {x.bookingId && <p className="text-sm text-muted">This quotation became a booking.</p>}
          {can("quotation:write") && open && (
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              {x.status === "DRAFT" && <Button variant="secondary" loading={send.isPending} onClick={() => send.mutate()}>Mark as sent</Button>}
              {can("booking:create") && <Button onClick={() => { convert.reset(); setConverting(true); }}>Convert to booking</Button>}
              <Button variant="danger" loading={cancel.isPending} onClick={async () => (await confirmDialog(`Cancel quotation ${x.number}? It can no longer be used.`)) && cancel.mutate()}>Cancel quotation</Button>
            </div>
          )}
        </Card>
        <Card className="space-y-2 p-5"><h2 className="font-bold">Price</h2><PricingBreakdown p={x.pricing} /><p className="pt-2 text-xs text-muted">This price was fixed when the quotation was made. Later changes to Raah&apos;s markup do not alter it.</p></Card>
      </div>
    </div>
  );
}
