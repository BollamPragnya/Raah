"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Badge, Button, Card, Input, LinkButton, Loading } from "@/components/ui/kit";
import { BookingEnquiryDialog, type BookingEnquiryDetails } from "@/components/common/booking-enquiry";
import { ActiveOfferBanner, offerCovers, offerSaving, useActiveOffer } from "@/components/offers/active-offer-banner";
import { OfferPrice, offerRupees } from "@/components/offers/offer-price";
import { api, ApiError, errorText } from "@/lib/api";
import { track } from "@/lib/analytics";
import { date, rupees } from "@/lib/format";
import type { Departure, QuoteResponse } from "@/types/api";
import { Headphones, MessageCircle, ShieldCheck, Ship } from "lucide-react";

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm font-semibold">{label}</span>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Fewer ${label}`} className="size-9 rounded-full border border-border text-lg font-semibold leading-none text-primary transition-colors hover:bg-primary-soft disabled:text-muted disabled:opacity-40 disabled:hover:bg-transparent" disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </button>
        <span className="w-6 text-center text-base font-bold tabular-nums" aria-live="polite">
          {value}
        </span>
        <button type="button" aria-label={`More ${label}`} className="size-9 rounded-full border border-border text-lg font-semibold leading-none text-primary transition-colors hover:bg-primary-soft disabled:text-muted disabled:opacity-40 disabled:hover:bg-transparent" disabled={value >= max} onClick={() => onChange(value + 1)}>
          +
        </button>
      </div>
    </div>
  );
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const OFFER_SERVICE = { PACKAGE: "holidays", EXPERIENCE: "experiences", EVENT: "events", CRUISE: "cruises" } as const;

/** Pick a date, set travellers, see the live all-in price, and add the trip to the cart. */
export interface CabinOption {
  id: string;
  name: string;
  description: string | null;
  maxOccupancy: number;
  pricePaise: number;
  amenities: string[];
}

export function BookingWidget({ productType, productId, basePricePaise, allowChildren = true, cabins, rooms, title, priceLabel = "From", priceNote = "per person, final price shown below", serviceChargePercent = 0, details, callbackHref, destinationName, slug }: {
  /** For an offer that covers only some destinations or packages. */
  destinationName?: string;
  slug?: string;
  title?: string;
  productType: "PACKAGE" | "EXPERIENCE" | "EVENT" | "CRUISE";
  productId: string;
  basePricePaise: number;
  allowChildren?: boolean;
  cabins?: CabinOption[];
  priceLabel?: string;
  priceNote?: string;
  /** Shown under the price, e.g. payment terms. */
  details?: ReactNode;
  /** Adds a "Request a call back" button under Book now. */
  callbackHref?: string;
  /** Event only: the rooms on sale. Shown as a choice when more than one is priced. */
  rooms?: { twinPaise: number; singlePaise?: number | null; triplePaise?: number | null };
  /** Our service charge on this product. Named here so nothing new appears only at the payment step. */
  serviceChargePercent?: number;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [departureId, setDepartureId] = useState<string>();
  // A cruise is priced by cabin category, so one must be chosen (the first, cheapest one is preselected).
  const [cabinId, setCabinId] = useState<string | undefined>(cabins?.[0]?.id);
  // A package without fixed dates may carry the day the customer would like to start.
  const [preferredDate, setPreferredDate] = useState("");
  // Which room the guest wants on an event. Twin is what the headline price buys.
  const [occupancy, setOccupancy] = useState<"TWIN" | "SINGLE" | "TRIPLE">("TWIN");
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);

  // An event happens on its own fixed dates, so there is no date to choose and no availability to look up.
  const fixedDates = productType === "EVENT";
  const departures = useQuery({
    queryKey: ["availability", productType, productId],
    enabled: !fixedDates,
    queryFn: () => {
      const from = new Date();
      const to = new Date(Date.now() + 1000 * 86_400_000);
      return api<Departure[]>("availability", { query: { itemType: productType, itemId: productId, from: isoDay(from), to: isoDay(to) } });
    },
  });
  const everyOpen = (departures.data ?? []).filter((d) => d.status === "OPEN");
  const open = everyOpen.filter((d) => d.available > 0);
  const soldOut = everyOpen.filter((d) => d.available <= 0);
  const selected = open.find((d) => d.departureId === departureId);
  const travellers = adults + children;
  // A cruise with no published dates yet is sold through a consultant instead of the date picker.
  const datesOnRequest = productType === "CRUISE" && departures.isSuccess && everyOpen.length === 0;
  // A package or experience with no fixed dates is still booked and paid online, at its starting price; the team confirms the dates.
  const datesToConfirm = (productType === "PACKAGE" || productType === "EXPERIENCE") && departures.isSuccess && everyOpen.length === 0;
  const optionsFor = (cabin?: string, preferred?: string, room?: string) =>
    productType === "CRUISE" && cabin ? { cabinId: cabin } : fixedDates ? { occupancy: room ?? "TWIN" } : datesToConfirm && preferred ? { preferredDate: preferred } : undefined;
  const options = optionsFor(cabinId, preferredDate, occupancy);

  // Debounce the quote so stepping the counters doesn't hammer the API.
  const [debounced, setDebounced] = useState({ departureId, adults, children, cabinId, preferredDate, occupancy });
  useEffect(() => {
    const t = setTimeout(() => setDebounced({ departureId, adults, children, cabinId, preferredDate, occupancy }), 350);
    return () => clearTimeout(t);
  }, [departureId, adults, children, cabinId, preferredDate, occupancy]);

  // The offer the customer came from (?coupon= in the link, or the code left by clicking an offer card). Only a code
  // that is a live offer for this kind of trip is priced in, so a code from another service never shows as "not applied".
  const offerService = OFFER_SERVICE[productType];
  const [offer] = useActiveOffer(offerService);
  const couponCode = offer?.couponCode ?? undefined;
  const offerMinPax = offer?.rules?.minPax ?? 0;
  // The starting price after the offer, for the smallest group it allows, when it covers this trip.
  const headerDeal = offer?.couponCode && slug && offerCovers(offer.rules, { destinationName, slug }) ? offerSaving(offer.rules, basePricePaise) : null;

  const quote = useQuery({
    queryKey: ["quote", productType, productId, debounced, datesToConfirm, datesOnRequest, couponCode],
    // A cruise whose dates are on request is still priced (by cabin), so the customer sees the fare and any offer.
    enabled: (!!debounced.departureId || datesToConfirm || fixedDates || datesOnRequest),
    queryFn: () => api<QuoteResponse>("pricing/quote", { method: "POST", body: { couponCode, items: [{ productType, productId, departureId: debounced.departureId, adults: debounced.adults, children: debounced.children, options: optionsFor(debounced.cabinId, debounced.preferredDate, debounced.occupancy) }] } }),
  });

  const book = useMutation({
    mutationFn: async () => {
      await api("cart", { method: "DELETE" }); // one trip at a time keeps checkout simple
      await api("cart/items", { method: "POST", body: { productType, productId, departureId, adults, children, options } });
    },
    onSuccess: () => {
      track("add_to_cart", { item_type: productType.toLowerCase(), item_id: productId, value_paise: quote.data?.totalPaise ?? 0, travellers });
      // The cart was just replaced: checkout must load it, not a copy cached on an earlier visit.
      qc.removeQueries({ queryKey: ["cart"] });
      router.push("/checkout");
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    },
  });

  // Payments are off for cruises: they ask for a call back instead of going to checkout.
  const [enquiry, setEnquiry] = useState<BookingEnquiryDetails>();
  const requestCall = () => {
    const cabin = cabins?.find((k) => k.id === cabinId);
    setEnquiry({
      kind: "Cruise",
      title: title ?? "Cruise",
      lines: [selected ? `Departs ${date(selected.date)}` : "Dates to be confirmed on the call", ...(cabin ? [`Cabin: ${cabin.name}`] : []), `${adults} adult${adults === 1 ? "" : "s"}, ${children} child${children === 1 ? "" : "ren"}`],
      // Without a chosen date there is no quote, so show the cabin fare for everyone travelling as an estimate.
      price: quote.data ? rupees(quote.data.totalPaise) : rupees((cabin?.pricePaise ?? basePricePaise) * travellers),
      priceNote: quote.data ? undefined : `Estimate for ${travellers} ${travellers === 1 ? "traveller" : "travellers"}, final fare on the call`,
      travellers,
      interest: `Cruise ${title ?? productId}`,
      productType: "CRUISE",
      productId,
      selection: { departureId: selected?.departureId, date: selected?.date?.slice(0, 10), cabin: cabin?.name, adults, children },
    });
  };

  const tooMany = selected && travellers > selected.available;

  return (
    // An experience's card settles at about this height once its dates and price load; reserving it keeps the footer from jumping.
    <Card className={`overflow-hidden ${productType === "CRUISE" ? "cruise-booking-widget" : ""} ${productType === "EXPERIENCE" ? "min-h-[530px] sm:min-h-[559px]" : ""}`}>
      <div className="border-b border-border bg-gradient-to-br from-primary-soft to-surface p-5">
        {productType === "PACKAGE" ? <h2 className="text-xl font-bold">Choose your departure</h2> : <>
        <p className="text-xs font-bold uppercase tracking-wider text-muted">{priceLabel}</p>
        {headerDeal ? (
          <OfferPrice wasPaise={basePricePaise} nowPaise={headerDeal.perPersonPaise} code={offer!.couponCode!} saving={`${offerRupees(basePricePaise - headerDeal.perPersonPaise)} per person (${offerRupees(headerDeal.savingPaise)} for ${headerDeal.travellers} travellers)`} />
        ) : (
          <p className="text-3xl font-extrabold">{rupees(basePricePaise)}</p>
        )}
        <p className="text-xs text-muted">{priceNote}</p>
        </>}
        {serviceChargePercent > 0 && (
          <p className="text-xs text-muted">
            A <strong className="text-foreground">{serviceChargePercent}% service charge</strong> and taxes are added. The full breakdown is below before you pay.
          </p>
        )}
        {details}
      </div>

      <div className="space-y-5 p-5">
        <ActiveOfferBanner service={offerService} note={productType === "CRUISE" ? "Our consultant applies this code when confirming your cabin and fare." : productType === "PACKAGE" ? "Review applicable discounts at checkout." : "The discount shows in the price below once your dates and travellers are chosen."} />
        {offer && offerMinPax > travellers && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-3.5 py-2.5 text-sm">
            <span>This offer needs at least <strong>{offerMinPax} travellers</strong>.</span>
            <Button type="button" variant="secondary" onClick={() => setAdults(Math.min(20, Math.max(1, offerMinPax - children)))}>
              Set {offerMinPax} travellers
            </Button>
          </div>
        )}
        {cabins && cabins.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Choose a cabin</legend>
            <div className="space-y-2">
              {cabins.map((k) => (
                <label key={k.id} className={`block cursor-pointer rounded-xl border px-3.5 py-3 text-sm transition focus-within:ring-4 focus-within:ring-sky/15 ${cabinId === k.id ? "border-primary bg-primary-soft shadow-sm" : "border-border hover:border-primary/40 hover:bg-primary-soft/50"}`}>
                  <input type="radio" name="cabin" className="sr-only" checked={cabinId === k.id} onChange={() => setCabinId(k.id)} />
                  <span className="flex items-start justify-between gap-3">
                    <span>
                      <span className="block font-semibold">{k.name}</span>
                      <span className="block text-xs text-muted">Sleeps up to {k.maxOccupancy}</span>
                    </span>
                    <span className="text-right">
                      <span className="block font-extrabold">{rupees(k.pricePaise)}</span>
                      <span className="block text-[11px] text-muted">per person</span>
                    </span>
                  </span>
                  {productType === "CRUISE" && <span className="cruise-cabin-radio" aria-hidden />}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {fixedDates && rooms && (rooms.singlePaise != null || rooms.triplePaise != null) && (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Your room</legend>
            <div className="space-y-2">
              {([
                ["TWIN", "Twin sharing", rooms.twinPaise, "Two of you share a room"],
                ["SINGLE", "A room to yourself", rooms.singlePaise != null ? rooms.twinPaise + rooms.singlePaise : null, "Single occupancy"],
                ["TRIPLE", "Triple sharing", rooms.triplePaise ?? null, "Three of you share a room"],
              ] as Array<[typeof occupancy, string, number | null, string]>)
                .filter(([, , paise]) => paise != null)
                .map(([key, label, paise, note]) => (
                  <label key={key} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm transition focus-within:ring-4 focus-within:ring-sky/15 ${occupancy === key ? "border-primary bg-primary-soft shadow-sm" : "border-border hover:border-primary/40 hover:bg-primary-soft/50"}`}>
                    <span>
                      <input type="radio" name="occupancy" className="sr-only" checked={occupancy === key} onChange={() => setOccupancy(key)} />
                      <span className="block font-semibold">{label}</span>
                      <span className="text-xs text-muted">{note}</span>
                    </span>
                    <span className="whitespace-nowrap font-semibold">{rupees(paise!)}</span>
                  </label>
                ))}
            </div>
            <p className="text-xs text-muted">Per person. The total below updates as you choose.</p>
          </fieldset>
        )}

        {/* An event runs on its own fixed dates, so there is nothing to choose. */}
        {!fixedDates && (
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">Choose a date</legend>
          {departures.isLoading ? (
            <Loading className="h-24" />
          ) : datesToConfirm ? (
            <div className="space-y-3">
              <Alert tone="info">{productType === "EXPERIENCE" ? "This experience has flexible dates. Book now and our team confirms the date with you." : "This holiday has flexible dates. Book now and our team confirms your travel dates with you."}</Alert>
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold">{productType === "EXPERIENCE" ? "Preferred date" : "Preferred start date"} <span className="font-normal text-muted">(optional)</span></span>
                <Input type="date" min={isoDay(new Date())} value={preferredDate} onChange={(e) => setPreferredDate(e.target.value)} />
              </label>
            </div>
          ) : everyOpen.length === 0 ? (
            <Alert tone="warning">{datesOnRequest ? "Sailing dates for this cruise are shared by our consultant. Talk to us and we will confirm the next dates and the best fare." : "No dates are open right now. Request a callback and we will check for you."}</Alert>
          ) : (
            <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
              {open.map((d) => (
                <label key={d.departureId} className={`cursor-pointer rounded-xl border px-3 py-2.5 text-sm transition focus-within:ring-4 focus-within:ring-sky/15 ${departureId === d.departureId ? "border-primary bg-primary-soft shadow-sm" : "border-border hover:border-primary/40 hover:bg-primary-soft/50"}`}>
                  <input type="radio" name="departure" className="sr-only" checked={departureId === d.departureId} onChange={() => setDepartureId(d.departureId)} />
                  <span className="block font-semibold">{date(d.date)}</span>
                  <span className="text-xs text-muted">{d.lowStock ? <Badge tone="warning">{d.available} left</Badge> : d.moreThanCap ? `${d.available}+ seats` : `${d.available} seats`}</span>
                </label>
              ))}
            </div>
          )}
          {soldOut.length > 0 && (
            <div className="space-y-1 pt-2">
              <p className="text-xs font-medium text-muted">Sold out:</p>
              <ul className="max-h-28 space-y-1 overflow-y-auto">
                {soldOut.map((d) => (
                  <li key={d.departureId} className="rounded-lg bg-surface-2 px-3 py-1.5 text-sm text-muted">
                    {date(d.date)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </fieldset>
        )}

        <div className="space-y-2">
          <Stepper label="Adults" value={adults} min={1} max={20} onChange={setAdults} />
          {allowChildren && <Stepper label="Children" value={children} min={0} max={20} onChange={setChildren} />}
        </div>

        {tooMany && <Alert tone="warning">Only {selected.available} seats left on this date.</Alert>}

        {productType !== "PACKAGE" && (departureId || datesToConfirm || datesOnRequest) && (
          <div aria-live="polite" className="space-y-1 border-t border-border pt-3 text-sm">
            {quote.isLoading || quote.isFetching ? (
              <Loading className="h-16" />
            ) : quote.error ? (
              <Alert>{errorText(quote.error)}</Alert>
            ) : quote.data ? (
              <>
                {quote.data.breakdown.map((b) => (
                  <div key={b.label} className="flex justify-between">
                    <span className="text-muted">{b.label}</span>
                    <span className={b.amountPaise < 0 ? "text-success" : ""}>{rupees(b.amountPaise)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-border pt-3 text-lg font-extrabold">
                  <span>Total</span>
                  <span>{rupees(quote.data.totalPaise)}</span>
                </div>
                {quote.data.rejectedOffers?.map((r) => (
                  <p key={r.code} className="text-xs text-danger">Code {r.code} not applied: {r.reason}</p>
                ))}
                <p className="text-xs text-muted">All taxes included. Price held for 15 minutes once you start checkout.</p>
              </>
            ) : null}
          </div>
        )}

        {book.error && !(book.error instanceof ApiError && book.error.status === 401) && <Alert>{errorText(book.error)}</Alert>}
        {productType === "PACKAGE" && quote.error && <Alert>{errorText(quote.error)}</Alert>}
        <Button className="w-full py-3.5 text-base" disabled={productType === "CRUISE" ? !!tooMany : !(departureId || datesToConfirm || fixedDates) || !!tooMany || !quote.data} loading={book.isPending} onClick={() => (productType === "CRUISE" ? requestCall() : book.mutate())}>
          {datesOnRequest ? "Talk to a consultant" : productType === "CRUISE" ? "Request booking" : productType === "PACKAGE" ? "Continue to checkout" : "Book now"}
        </Button>
        {callbackHref && (
          <LinkButton variant="secondary" href={callbackHref} className="w-full">
            <MessageCircle size={16} aria-hidden /> Request a call back
          </LinkButton>
        )}
        {productType === "CRUISE" && <p className="text-center text-xs text-muted">{datesOnRequest ? "Our team calls you within 5 minutes with available dates and fares. No online payment." : "Our team calls you within 5 minutes to complete the booking. No online payment."}</p>}
        {enquiry && <BookingEnquiryDialog details={enquiry} onClose={() => setEnquiry(undefined)} />}
        {productType === "CRUISE" && <div className="cruise-booking-reassurance"><span><ShieldCheck size={20} />Clear pricing</span><span><Headphones size={20} />Travel support</span><span><Ship size={20} />Cabin choice</span></div>}
      </div>
    </Card>
  );
}
