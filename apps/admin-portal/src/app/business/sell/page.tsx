"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Luggage, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { KeyValue, PageHeader } from "@/components/ui/data";
import { Alert, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { allowedTypes } from "@/lib/tenant";
import { rupees } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface Hit { id: string; type: string; title: string; priceFromPaise?: number; destinationName?: string }
interface Quote { title: string; base: number; markup: number; selling: number; international: boolean; commissionBps: number; markupShareBps: number; commission: number; markupShare: number; yourEarning: number; maxMarkup: number }
interface Created { ref: string; totalPaise: number; tcsPaise: number; advancePaise: number; yourEarningPaise: number; link?: { shortUrl: string } }

const TYPES = [["PACKAGE", "Holiday package"], ["EXPERIENCE", "Experience"], ["CRUISE", "Cruise"]];

/** Quote and create a booking for a customer. The Raah price is the floor; the business sets what it adds. */
export default function SellPage() {
  const { active, me } = useTenantSession();
  const types = allowedTypes(TYPES, me?.services);
  const [chosen, setType] = useState("PACKAGE");
  const type = types.some(([v]) => v === chosen) ? chosen : (types[0]?.[0] ?? chosen);
  const [q, setQ] = useState("");
  const [product, setProduct] = useState<Hit>();
  const [customerId, setCustomerId] = useState("");
  const [travelFrom, setTravelFrom] = useState("");
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [price, setPrice] = useState("");
  const [pan, setPan] = useState("");
  const [sendLink, setSendLink] = useState(true);

  const customers = useQuery({ queryKey: ["tenant-customers-pick", active?.id], enabled: Boolean(active), queryFn: () => api<{ items: Array<{ id: string; name: string; phone: string | null }> }>("tenant/customers", { query: { pageSize: 100 } }) });
  const hits = useQuery({ queryKey: ["sell-search", type, q], enabled: q.trim().length >= 2, queryFn: () => api<{ hits: Hit[] }>("search", { query: { q, type } }) });

  const body = () => ({ customerId, productType: type, productId: product!.id, travelFrom, adults, children: children || undefined, sellingPricePaise: price ? Math.round(Number(price) * 100) : undefined, pan: pan.trim() || undefined });
  const ready = Boolean(product && customerId && travelFrom && adults >= 1);
  const quote = useMutation({ mutationFn: () => api<Quote>("tenant/pricing/quote", { method: "POST", body: body() }) });
  const create = useMutation({ mutationFn: () => api<Created>("tenant/bookings", { method: "POST", body: { ...body(), sendAdvanceLink: sendLink } }) });
  const qt = quote.data;

  if (create.data)
    return (
      <div className="space-y-4">
        <PageHeader title="Booking created" />
        <Card className="space-y-3 p-5">
          <KeyValue rows={[["Reference", create.data.ref], ["Customer pays", rupees(create.data.totalPaise)], ["Advance", rupees(create.data.advancePaise)], ["You earn", rupees(create.data.yourEarningPaise)]]} />
          {create.data.link ? <Alert tone="success">Payment link sent to the customer: <a className="underline" href={create.data.link.shortUrl}>{create.data.link.shortUrl}</a></Alert> : <p className="text-sm text-muted">Open the booking to send the payment link.</p>}
          <Link className="font-semibold text-primary" href={`/business/bookings/${create.data.ref}`}>Open booking</Link>
        </Card>
      </div>
    );

  // This page sells catalogue trips. A plan with none of them (for example Transport: bus and cabs) has nothing to list here.
  if (types.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="New booking" subtitle="Sell holiday packages and experiences from the Raah catalogue." />
        <Card className="mx-auto flex max-w-xl flex-col items-center gap-3 p-10 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary-ink"><Luggage className="size-7" aria-hidden /></span>
          <h2 className="text-lg font-bold">Your plan has no catalogue trips</h2>
          <p className="text-sm text-muted">
            Ask Raah to add holidays or experiences to your plan.
          </p>
        </Card>
      </div>
    );
  }

  const noCustomers = customers.data && customers.data.items.length === 0;
  const heading = "text-xs font-bold uppercase tracking-wider text-muted";

  return (
    <div className="space-y-6">
      <PageHeader title="New booking" subtitle="Pick a trip from the Raah catalogue, choose the customer and get a price. Raah sets the base price and you add your markup." />
      <Card className="space-y-7 p-5 sm:p-6">
        <section className="space-y-4">
          <h2 className={heading}>Trip</h2>
          <div className="grid gap-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
            <Field label="Service"><Select value={type} onChange={(e) => { setType(e.target.value); setProduct(undefined); quote.reset(); }}>{types.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
            <Field label="Find the trip" hint={product ? "Trip selected. Edit the text to search again." : "Type at least 2 letters"}>
              <span className="relative block">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <Input className="input-icon" placeholder="Search by name or destination" value={product ? product.title : q} onChange={(e) => { setQ(e.target.value); setProduct(undefined); quote.reset(); }} />
                {!product && hits.data && hits.data.hits.length > 0 && (
                  <ul className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-72 divide-y divide-border overflow-auto rounded-xl border border-border bg-surface shadow-lift">
                    {hits.data.hits.slice(0, 6).map((h) => (
                      <li key={h.id}><button type="button" className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-primary-soft" onClick={() => { setProduct(h); quote.reset(); }}><span className="min-w-0"><span className="block truncate font-medium">{h.title}</span><small className="block truncate text-muted">{h.destinationName}</small></span>{h.priceFromPaise ? <span className="shrink-0 text-xs font-semibold">from {rupees(h.priceFromPaise)}</span> : null}</button></li>
                    ))}
                  </ul>
                )}
                {!product && q.trim().length >= 2 && hits.data && hits.data.hits.length === 0 && !hits.isFetching && <span className="absolute inset-x-0 top-full z-20 mt-1.5 rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-muted shadow-lift">No trips found for &ldquo;{q.trim()}&rdquo;.</span>}
              </span>
            </Field>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className={heading}>Customer and travellers</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <Field label="Customer" hint={noCustomers ? undefined : "The person the booking is for"}>
                <Select value={customerId} onChange={(e) => { setCustomerId(e.target.value); quote.reset(); }}><option value="">Choose a customer</option>{customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}</Select>
              </Field>
              {noCustomers && <p className="mt-1.5 text-xs text-muted">No customers yet. <Link className="font-semibold text-primary hover:underline" href="/business/customers">Add a customer</Link> first.</p>}
            </div>
            <Field label="Travel date"><Input type="date" min={new Date().toISOString().slice(0, 10)} value={travelFrom} onChange={(e) => { setTravelFrom(e.target.value); quote.reset(); }} /></Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Adults"><Input type="number" min={1} max={50} value={adults} onChange={(e) => { setAdults(Number(e.target.value)); quote.reset(); }} /></Field>
              <Field label="Children"><Input type="number" min={0} max={50} value={children} onChange={(e) => { setChildren(Number(e.target.value)); quote.reset(); }} /></Field>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className={heading}>Price</h2>
          <div className="max-w-sm">
            <Field label="Your price (₹)" hint="Leave blank to use the Raah price plus your default markup."><Input type="number" min={0} step="1" placeholder="Optional" value={price} onChange={(e) => { setPrice(e.target.value); quote.reset(); }} /></Field>
          </div>
        </section>

        {qt?.international && <Field label="Lead traveller's PAN" hint="Required for international packages (TCS)"><Input value={pan} maxLength={10} onChange={(e) => setPan(e.target.value.toUpperCase())} /></Field>}
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
          <Button disabled={!ready} loading={quote.isPending} onClick={() => quote.mutate()}>Get quote</Button>
          {!ready && <span className="text-xs text-muted">Choose a trip, a customer and a travel date to get a quote.</span>}
          {quote.isError && <span className="text-sm text-danger">{errorText(quote.error)}</span>}
        </div>
      </Card>

      {qt && (
        <Card className="space-y-4 p-5">
          <h2 className="font-bold">{qt.title}</h2>
          <KeyValue rows={[["Raah price", rupees(qt.base)], ["Your markup", rupees(qt.markup)], ["Customer pays", rupees(qt.selling)], ["Your commission", `${rupees(qt.commission)} (${qt.commissionBps / 100}%)`], ["Raah share of your markup", rupees(qt.markupShare)], ["You earn", <strong key="e">{rupees(qt.yourEarning)}</strong>], ["Most you can add", rupees(qt.maxMarkup)]]} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sendLink} onChange={(e) => setSendLink(e.target.checked)} /> Send the advance payment link to the customer now</label>
          {create.isError && <Alert>{errorText(create.error)}</Alert>}
          <Button loading={create.isPending} disabled={qt.international && !pan} onClick={async () => (await confirmDialog(`Create this booking for ${rupees(qt.selling)}?`)) && create.mutate()}>Create booking</Button>
        </Card>
      )}
    </div>
  );
}
