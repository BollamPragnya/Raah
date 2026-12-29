"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useState } from "react";
import { PricingBreakdown } from "@/components/business/pricing-breakdown";
import { PageHeader } from "@/components/ui/data";
import { Alert, Button, Card, Field, Input, Select, Skeleton, Textarea } from "@/components/ui/kit";
import { toast } from "@/components/ui/toast";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { allowedTypes } from "@/lib/tenant";
import { rupees } from "@/lib/format";
import type { Pricing, Quotation } from "@/lib/quotations";

interface Hit { id: string; type: string; title: string; priceFromPaise?: number; destinationName?: string }
interface Preview extends Pricing { title: string; international: boolean; anytymflyGrossMarginPaise: number; partnerGrossMarginPaise: number; allowedMarkup: { minPaise: number; maxPaise: number | null } }
const TYPES = [["PACKAGE", "Holiday package"], ["EXPERIENCE", "Experience"], ["CRUISE", "Cruise"]];
const toPaise = (v: string) => (v.trim() === "" ? undefined : Math.round(Number(v) * 100));

function NewQuotation() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const { active, me } = useTenantSession();
  const types = allowedTypes(TYPES, me?.services);
  const [chosen, setType] = useState("PACKAGE");
  const type = types.some(([v]) => v === chosen) ? chosen : (types[0]?.[0] ?? chosen);
  const [q, setQ] = useState("");
  const [product, setProduct] = useState<Hit>();
  const [customerId, setCustomerId] = useState(params.get("customerId") ?? "");
  const [travelFrom, setTravelFrom] = useState("");
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [markup, setMarkup] = useState("");
  const [discount, setDiscount] = useState("");
  const [notes, setNotes] = useState("");
  const leadId = params.get("leadId") ?? undefined;

  const customers = useQuery({ queryKey: ["tenant-customers-pick", active?.id], enabled: Boolean(active), queryFn: () => api<{ items: Array<{ id: string; name: string; phone: string | null }> }>("tenant/customers", { query: { pageSize: 100 } }) });
  const hits = useQuery({ queryKey: ["quote-search", type, q], enabled: q.trim().length >= 2 && !product, queryFn: () => api<{ hits: Hit[] }>("search", { query: { q, type } }) });

  // The calculator recalculates as the markup is typed (after a short pause), asking the server so the limits shown are the real ones.
  const m = useDeferredValue(markup);
  const d = useDeferredValue(discount);
  const body = { productType: type, productId: product?.id, travelFrom, adults, children: children || undefined, partnerMarkupPaise: toPaise(m), discountPaise: toPaise(d) };
  const ready = Boolean(product && travelFrom && adults >= 1);
  const preview = useQuery({ queryKey: ["quote-preview", active?.id, JSON.stringify(body)], enabled: Boolean(active) && ready, retry: false, queryFn: () => api<Preview>("tenant/quotations/preview", { method: "POST", body }) });

  const save = useMutation({
    mutationFn: async (send: boolean) => {
      const created = await api<Quotation>("tenant/quotations", { method: "POST", body: { ...body, customerId: customerId || undefined, leadId, notes: notes.trim() || undefined } });
      if (send) await api(`tenant/quotations/${created.id}/send`, { method: "POST", body: {} });
      return { created, send };
    },
    onSuccess: ({ created, send }) => { void qc.invalidateQueries({ queryKey: ["tenant-quotations"] }); toast.success(send ? `Quotation ${created.number} was saved and marked as sent.` : `Quotation ${created.number} was saved as a draft.`); router.push(`/business/quotations/${created.id}`); },
  });
  const p = preview.data;

  return (
    <div className="space-y-6">
      <PageHeader title="New quotation" subtitle="Search a trip, add your markup and see exactly what the customer pays and what you earn." />
      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Card className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Service"><Select value={type} onChange={(e) => { setType(e.target.value); setProduct(undefined); }}>{types.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
            <Field label="Find the trip" hint="Type at least 2 letters"><Input value={product ? product.title : q} onChange={(e) => { setQ(e.target.value); setProduct(undefined); }} /></Field>
          </div>
          {!product && hits.data && hits.data.hits.length > 0 && (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {hits.data.hits.slice(0, 8).map((h) => (
                <li key={h.id}><button type="button" className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-primary-soft" onClick={() => setProduct(h)}><span>{h.title}<small className="block text-muted">{h.destinationName}</small></span></button></li>
              ))}
            </ul>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Travel date"><Input type="date" min={new Date().toISOString().slice(0, 10)} value={travelFrom} onChange={(e) => setTravelFrom(e.target.value)} /></Field>
            <Field label="Adults"><Input type="number" min={1} max={50} value={adults} onChange={(e) => setAdults(Number(e.target.value))} /></Field>
            <Field label="Children"><Input type="number" min={0} max={50} value={children} onChange={(e) => setChildren(Number(e.target.value))} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your markup (₹)" hint={p ? `Between ${rupees(p.allowedMarkup.minPaise)} and ${p.allowedMarkup.maxPaise === null ? "no limit" : rupees(p.allowedMarkup.maxPaise)}` : "Added on top of Raah's price"}><Input type="number" min={0} step="1" value={markup} onChange={(e) => setMarkup(e.target.value)} /></Field>
            <Field label="Discount you give (₹)" hint="Comes out of your markup"><Input type="number" min={0} step="1" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          </div>
          <Field label="Customer" hint="Optional now; needed to turn the quotation into a booking"><Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value="">Choose later</option>{customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}</Select></Field>
          <Field label="Notes for your records"><Textarea maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {save.isError && <Alert>{errorText(save.error)}</Alert>}
        </Card>

        <Card className="h-fit space-y-4 p-5">
          <h2 className="font-bold">{p?.title ?? product?.title ?? "Price"}</h2>
          {!ready ? <p className="text-sm text-muted">Choose a trip and a travel date to see the price.</p> : preview.isLoading ? <Skeleton className="h-56" /> : preview.isError ? <Alert tone="warning">{errorText(preview.error)}</Alert> : p ? <PricingBreakdown p={{ ...p, yourMarginPaise: p.partnerGrossMarginPaise }} allowed={p.allowedMarkup} /> : null}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="secondary" disabled={!p || save.isPending} loading={save.isPending && save.variables === false} onClick={() => save.mutate(false)}>Save draft</Button>
            <Button disabled={!p || save.isPending} loading={save.isPending && save.variables === true} onClick={() => save.mutate(true)}>Save and mark sent</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <NewQuotation />
    </Suspense>
  );
}
