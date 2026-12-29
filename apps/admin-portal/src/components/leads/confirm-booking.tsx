"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Card, Field, Input } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface Hit {
  id: string;
  type: string;
  title: string;
  priceFromPaise?: number;
}
interface Commerce {
  advancePercent: number;
  balanceDueDaysBeforeTrip: number;
}
interface Confirmed {
  ref: string;
  totalPaise: number;
  tcsPaise: number;
  advancePaise: number;
  listPricePaise: number | null;
  priceApproval: "APPROVED" | "PENDING";
  fullPayment: boolean;
  link?: { shortUrl: string; amountPaise: number; kind: string };
}

const TYPE: Record<string, "PACKAGE" | "EXPERIENCE" | "CRUISE"> = { package: "PACKAGE", experience: "EXPERIENCE", cruise: "CRUISE" };
const PAN = /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/;

/**
 * "Confirm booking": the consultant agreed the trip and price on the call. Creates the booking with that price (GST
 * included; TCS is added for international trips) and the advance, and can send the Razorpay advance link at once.
 */
export function ConfirmBooking({ leadId, defaults, onDone }: { leadId: string; defaults: { travelFrom?: string | null; travelTo?: string | null; adults?: number | null; title?: string | null }; onDone: () => void }) {
  const commerce = useQuery({ queryKey: ["commerce"], queryFn: () => api<Commerce>("config/commerce") });
  const [kind, setKind] = useState<"catalogue" | "custom">("catalogue");
  const [term, setTerm] = useState(defaults.title ?? "");
  const [picked, setPicked] = useState<Hit>();
  const [f, setF] = useState({ title: "", international: false, travelFrom: defaults.travelFrom?.slice(0, 10) ?? "", travelTo: defaults.travelTo?.slice(0, 10) ?? "", adults: String(defaults.adults ?? 2), children: "0", price: "", advance: "", pan: "", send: true });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const results = useQuery({
    queryKey: ["confirm-search", term],
    enabled: kind === "catalogue" && term.trim().length >= 2 && !picked,
    queryFn: () => api<{ hits: Hit[] }>("search", { query: { q: term, pageSize: 10 } }),
  });
  const hits = (results.data?.hits ?? []).filter((h) => TYPE[h.type]);
  const adults = Number(f.adults) || 0;
  const children = Number(f.children) || 0;
  const catalogue = picked?.priceFromPaise !== undefined ? Math.round(picked.priceFromPaise * (adults + children * 0.75)) : undefined;
  const confirm = useMutation({
    mutationFn: () =>
      api<Confirmed>(`ops/leads/${leadId}/confirm-booking`, {
        method: "POST",
        body: {
          productType: kind === "custom" ? "CUSTOM_PACKAGE" : TYPE[picked!.type],
          productId: kind === "custom" ? undefined : picked!.id,
          title: kind === "custom" ? f.title : undefined,
          international: kind === "custom" ? f.international : undefined,
          travelFrom: f.travelFrom,
          travelTo: f.travelTo || undefined,
          adults,
          children,
          pricePaise: Math.round(Number(f.price) * 100),
          advancePercent: f.advance ? Number(f.advance) : undefined,
          pan: f.pan.trim() || undefined,
          sendAdvanceLink: f.send,
        },
      }),
    onSuccess: onDone,
  });

  if (confirm.data) {
    const c = confirm.data;
    return (
      <Card className="space-y-2 p-5">
        <h2 className="font-semibold">Booking {c.ref} confirmed</h2>
        <p className="text-sm">
          Total {rupees(c.totalPaise)}
          {c.tcsPaise ? ` (incl. TCS ${rupees(c.tcsPaise)})` : ""} · {c.fullPayment ? "paid in full (trip is close)" : `advance ${rupees(c.advancePaise)}`}
        </p>
        {c.priceApproval === "PENDING" && <Alert tone="warning">The price is more than the allowed discount below the catalogue price: a manager must approve it on the booking page before the payment link is sent.</Alert>}
        {c.link && <Alert tone="success">{`Payment link for ${rupees(c.link.amountPaise)} sent to the customer: ${c.link.shortUrl}`}</Alert>}
        <Link href={`/bookings/${c.ref}`} className="text-sm font-semibold text-primary-ink underline">
          Open booking {c.ref}
        </Link>
      </Card>
    );
  }

  const ready = (kind === "custom" ? f.title.trim().length > 2 : !!picked) && f.travelFrom && adults >= 1 && Number(f.price) > 0 && (!f.pan || PAN.test(f.pan));
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="font-semibold">Confirm booking</h2>
        <p className="text-sm text-muted">The customer agreed on the call. Enter the final price including GST; TCS is added for international trips.</p>
      </div>
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" checked={kind === "catalogue"} onChange={() => setKind("catalogue")} /> Package, experience or cruise
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={kind === "custom"} onChange={() => setKind("custom")} /> Tailor-made trip
        </label>
      </div>
      {kind === "catalogue" ? (
        picked ? (
          <p className="rounded-lg bg-surface-2 p-3 text-sm">
            <strong>{picked.title}</strong>
            {picked.priceFromPaise !== undefined && <span className="text-muted"> · from {rupees(picked.priceFromPaise)} per person</span>}
            <button type="button" className="ml-3 text-primary-ink underline" onClick={() => setPicked(undefined)}>
              Change
            </button>
          </p>
        ) : (
          <div>
            <Field label="Find the trip">
              <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Package, experience or cruise name" />
            </Field>
            <ul className="mt-2 max-h-48 overflow-auto rounded-lg border border-border text-sm">
              {hits.map((h) => (
                <li key={h.id}>
                  <button type="button" className="w-full px-3 py-2 text-left hover:bg-surface-2" onClick={() => setPicked(h)}>
                    {h.title} <span className="text-muted">({h.type})</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Trip title">
            <Input value={f.title} onChange={set("title")} maxLength={200} placeholder="e.g. Kerala 6 nights, family" />
          </Field>
          <label className="mt-6 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.international} onChange={(e) => setF((s) => ({ ...s, international: e.target.checked }))} /> International trip (TCS and PAN)
          </label>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Travel from">
          <Input type="date" value={f.travelFrom} onChange={set("travelFrom")} />
        </Field>
        <Field label="Travel to">
          <Input type="date" value={f.travelTo} onChange={set("travelTo")} />
        </Field>
        <Field label="Adults">
          <Input type="number" min={1} max={50} value={f.adults} onChange={set("adults")} />
        </Field>
        <Field label="Children">
          <Input type="number" min={0} max={49} value={f.children} onChange={set("children")} />
        </Field>
        <Field label="Final price, INR (incl. GST)" hint={catalogue !== undefined ? `Catalogue: ${rupees(catalogue)}` : undefined}>
          <Input type="number" min={1} step={1} value={f.price} onChange={set("price")} />
        </Field>
        <Field label="Advance %" hint={`Default ${commerce.data?.advancePercent ?? 25}%`}>
          <Input type="number" min={1} max={100} value={f.advance} placeholder={String(commerce.data?.advancePercent ?? 25)} onChange={set("advance")} />
        </Field>
        <Field label="PAN (international)" error={f.pan && !PAN.test(f.pan) ? "Format ABCDE1234F" : undefined}>
          <Input value={f.pan} onChange={(e) => setF((s) => ({ ...s, pan: e.target.value.toUpperCase() }))} maxLength={10} />
        </Field>
        <label className="mt-6 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.send} onChange={(e) => setF((s) => ({ ...s, send: e.target.checked }))} /> Send the payment link now
        </label>
      </div>
      {confirm.error && <Alert>{errorText(confirm.error)}</Alert>}
      <Button disabled={!ready} loading={confirm.isPending} onClick={async () => (await confirmDialog(`Confirm the booking at INR ${Number(f.price).toLocaleString("en-IN")}?`)) && confirm.mutate()}>
        Confirm booking
      </Button>
    </Card>
  );
}
