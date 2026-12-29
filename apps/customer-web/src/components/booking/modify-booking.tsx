"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sanitiseNameInput } from "@/components/common/callback-validation";
import { cleanTravellerName, dobError, travellerNameError } from "@/components/common/travel-form-validation";
import { Alert, Button, Card, Field, Input, Loading, Select } from "@/components/ui/kit";
import { api, ApiError, errorText } from "@/lib/api";
import { date, rupees } from "@/lib/format";

interface Options {
  canChangeDate: boolean;
  dateChangeBlockedReason?: string;
  canAddTravellers: boolean;
  blockedReason?: string;
  daysToDeparture: number | null;
  currentDepartureId: string | null;
  travellers: { adults: number; children: number };
  feePaise: number;
  feeBps: number;
  alternatives: Array<{ departureId: string; date: string; endDate: string | null; available: number }>;
}

interface Quote {
  quoteHash: string;
  kind: string;
  currentTotalPaise: number;
  newTotalPaise: number;
  diffPaise: number;
  feePaise: number;
  netPaise: number;
  action: "PAY" | "REFUND" | "NONE";
  payPaise: number;
  refundPaise: number;
  addedTravellers: number;
  refundCappedAtPaid: boolean;
}

interface Outcome {
  action: "PAY" | "REFUND" | "NONE";
  payUrl?: string;
  refundPaise?: number;
}

interface NewTraveller {
  firstName: string;
  lastName: string;
  dob: string;
  passportNumber: string;
}
const blank = (): NewTraveller => ({ firstName: "", lastName: "", dob: "", passportNumber: "" });

/** The price moved or the booking changed since the customer looked: the API refuses and attaches the fresh quote. */
const staleQuote = (e: unknown): Quote | undefined => (e instanceof ApiError && e.code === "PRC_QUOTE_STALE" ? ((e.problem as unknown as { quote?: Quote }).quote ?? undefined) : undefined);

/** Move a confirmed trip to another date and/or add travellers. The server prices it; the customer confirms the exact price they saw. */
export function ModifyBooking({ bookingRef }: { bookingRef: string }) {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [departureId, setDepartureId] = useState("");
  const [extra, setExtra] = useState(0);
  const [people, setPeople] = useState<NewTraveller[]>([]);
  const [quote, setQuote] = useState<Quote>();
  const [notice, setNotice] = useState<string>();
  const [done, setDone] = useState<Outcome>();

  const opts = useQuery({ queryKey: ["modify-options", bookingRef], enabled: open, queryFn: () => api<Options>(`bookings/${bookingRef}/modify/options`) });
  const o = opts.data;
  const body = () => ({
    departureId: departureId || undefined,
    travellers: extra > 0 && o ? { adults: o.travellers.adults + extra, children: o.travellers.children } : undefined,
  });
  const nothing = !departureId && extra === 0;
  const reset = () => {
    setQuote(undefined);
    setNotice(undefined);
  };
  const setExtraCount = (n: number) => {
    setExtra(n);
    setPeople((p) => Array.from({ length: n }, (_, i) => p[i] ?? blank()));
    reset();
  };
  const setPerson = (i: number, patch: Partial<NewTraveller>) => setPeople((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const price = useMutation({
    mutationFn: () => api<Quote>(`bookings/${bookingRef}/modify/quote`, { method: "POST", body: body() }),
    onSuccess: (q) => {
      setQuote(q);
      setNotice(undefined);
    },
  });
  const confirm = useMutation({
    mutationFn: () =>
      api<Outcome>(`bookings/${bookingRef}/modify`, {
        method: "POST",
        idempotent: `modify-${bookingRef}-${quote!.quoteHash}`,
        body: {
          ...body(),
          quoteHash: quote!.quoteHash,
          newTravellers: extra > 0 ? people.map((p) => ({ firstName: cleanTravellerName(p.firstName), lastName: cleanTravellerName(p.lastName), dob: p.dob, passportNumber: p.passportNumber.trim() || undefined })) : undefined,
        },
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["booking", bookingRef] });
      if (r.action === "PAY" && r.payUrl) router.push(r.payUrl);
      else setDone(r);
    },
    onError: (e) => {
      const fresh = staleQuote(e);
      if (fresh) {
        setQuote(fresh);
        setNotice("The price changed while you were deciding. Please check the new price before confirming.");
      }
    },
  });

  if (done) {
    return (
      <Alert tone="success">
        Your booking has been changed.{done.action === "REFUND" && done.refundPaise ? ` ${rupees(done.refundPaise)} is on its way back to you.` : ""}
      </Alert>
    );
  }
  if (!open) {
    return (
      <Button variant="secondary" className="w-full" onClick={() => setOpen(true)}>
        Change date or travellers
      </Button>
    );
  }

  const detailsMissing = extra > 0 && people.some((p) => !!travellerNameError(p.firstName, "First name") || !!travellerNameError(p.lastName, "Last name") || !!dobError(p.dob));
  return (
    <Card className="space-y-4 p-4">
      <h3 className="font-semibold">Change your booking</h3>
      {opts.isLoading ? (
        <Loading className="h-20" />
      ) : opts.error || !o ? (
        <Alert>{errorText(opts.error)}</Alert>
      ) : (
        <>
          {o.blockedReason && <Alert tone="warning">{o.blockedReason}</Alert>}
          {!o.blockedReason && (
            <>
              <Field label="New travel date" hint={o.canChangeDate ? (o.feePaise > 0 ? `Changing the date now costs ${rupees(o.feePaise)} (${o.feeBps / 100}% of your booking). It is not refundable.` : "No change fee for your dates.") : o.dateChangeBlockedReason}>
                <Select
                  value={departureId}
                  disabled={!o.canChangeDate}
                  onChange={(e) => {
                    setDepartureId(e.target.value);
                    reset();
                  }}
                >
                  <option value="">Keep my current date</option>
                  {o.alternatives.map((a) => (
                    <option key={a.departureId} value={a.departureId}>
                      {date(a.date)}
                      {a.available <= 3 ? ` (${a.available} left)` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Add travellers" hint={`Now ${o.travellers.adults + o.travellers.children}. To remove someone, cancel that traveller from the list above.`}>
                <Select value={extra} disabled={!o.canAddTravellers} onChange={(e) => setExtraCount(Number(e.target.value))}>
                  {[0, 1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? "No change" : `+${n}`}
                    </option>
                  ))}
                </Select>
              </Field>
              {people.map((p, i) => (
                <fieldset key={i} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2">
                  <legend className="px-1 text-sm font-semibold">New traveller {i + 1}</legend>
                  <Input placeholder="First name" aria-label={`New traveller ${i + 1} first name`} value={p.firstName} maxLength={80} onChange={(e) => { setPerson(i, { firstName: sanitiseNameInput(e.target.value) }); reset(); }} />
                  <Input placeholder="Last name" aria-label={`New traveller ${i + 1} last name`} value={p.lastName} maxLength={80} onChange={(e) => { setPerson(i, { lastName: sanitiseNameInput(e.target.value) }); reset(); }} />
                  <Field label="Date of birth">
                    <Input type="date" max={new Date().toISOString().slice(0, 10)} value={p.dob} onChange={(e) => setPerson(i, { dob: e.target.value })} />
                  </Field>
                  <Field label="Passport (international trips)">
                    <Input placeholder="Number" value={p.passportNumber} onChange={(e) => setPerson(i, { passportNumber: e.target.value })} />
                  </Field>
                </fieldset>
              ))}
              {price.error && <Alert>{errorText(price.error)}</Alert>}
              {!quote && (
                <Button loading={price.isPending} disabled={nothing || detailsMissing} onClick={() => price.mutate()}>
                  See the price
                </Button>
              )}
            </>
          )}

          {quote && (
            <div className="space-y-2 rounded-xl bg-primary-soft p-3 text-sm">
              {notice && <Alert tone="warning">{notice}</Alert>}
              <div className="flex justify-between"><span>Current total</span><span>{rupees(quote.currentTotalPaise)}</span></div>
              <div className="flex justify-between"><span>New total</span><span>{rupees(quote.newTotalPaise)}</span></div>
              <div className="flex justify-between"><span>Price difference</span><span>{quote.diffPaise < 0 ? "-" : ""}{rupees(Math.abs(quote.diffPaise))}</span></div>
              {quote.feePaise > 0 && <div className="flex justify-between"><span>Change fee</span><span>{rupees(quote.feePaise)}</span></div>}
              <p className="border-t border-border pt-2 font-semibold">
                {quote.action === "PAY" && `You pay ${rupees(quote.payPaise)} now`}
                {quote.action === "REFUND" && `You get back ${rupees(quote.refundPaise)}`}
                {quote.action === "NONE" && "Nothing to pay"}
              </p>
              {quote.refundCappedAtPaid && <p className="text-xs text-muted">Only what you have paid so far can be refunded; the rest lowers your balance due.</p>}
              {confirm.error && !staleQuote(confirm.error) && <Alert>{errorText(confirm.error)}</Alert>}
              <div className="flex gap-2">
                <Button loading={confirm.isPending} onClick={() => confirm.mutate()}>
                  {quote.action === "PAY" ? "Confirm and pay" : "Confirm change"}
                </Button>
                <Button variant="ghost" onClick={reset}>
                  Edit
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      <Button variant="ghost" onClick={() => setOpen(false)}>
        Close
      </Button>
    </Card>
  );
}
