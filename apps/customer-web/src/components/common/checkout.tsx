"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Value } from "react-phone-number-input";
import { ArrowRight, CalendarDays, Check, Mail, MapPin, ShieldCheck, UserRound } from "lucide-react";
import { Photo } from "@/components/common/media";
import { PayPanel } from "@/components/common/pay-panel";
import { SocialSignIn } from "@/components/common/social-signin";
import { TrackEvent } from "@/components/common/analytics";
import { Alert, Button, Card, Empty, Field, Input, Loading, Select, BackLink } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";
import type { Booking, CartItem, QuoteResponse, Traveller, PackageDetail, SearchResponse } from "@/types/api";
import { CallbackPhoneInput } from "./callback-phone-input";
import { callbackEmailError, callbackPhoneError, sanitiseNameInput } from "./callback-validation";
import { cleanTravellerName, dobError, genderError, nationalityError, sanitiseNationalityInput, travellerNameError } from "./travel-form-validation";

interface Cart {
  id: string;
  items: CartItem[];
}

export function CheckoutHeader() {
  return <div className="hc-holiday-header"><div className="hc-back mb-4"><BackLink href="/search?type=package">Back to holidays</BackLink></div><div className="hc-intro"><h1 className="hc-heading">Complete your <span>Booking</span></h1><p>Almost there! Fill in your details to book your next getaway.</p></div></div>;
}

interface TravellerForm {
  travellerId: string;
  firstName: string;
  lastName: string;
  dob: string;
  gender: string;
  nationality: string;
  passportNumber: string;
  passportExpiry: string;
}

type TravellerErrors = Partial<Record<"firstName" | "lastName" | "dob" | "gender" | "nationality", string>>;
type CheckoutErrors = { travellers: TravellerErrors[]; phone?: string; email?: string };

const blank = (): TravellerForm => ({ travellerId: "", firstName: "", lastName: "", dob: "", gender: "", nationality: "", passportNumber: "", passportExpiry: "" });

function CheckoutProgress({ payment = false }: { payment?: boolean }) {
  return <ol className="hc-progress" aria-label="Booking progress">{["Traveller details", "Review & pay", "Confirmation"].map((label, i) => <li key={label} aria-current={i === (payment ? 1 : 0) ? "step" : undefined}><span>{i + 1}</span>{label}</li>)}</ol>;
}

/** The cart exactly as the API hashed it, so the signed quote matches what gets booked. */
const quoteItems = (items: CartItem[]) =>
  items.map((i) => ({
    productType: i.productType,
    productId: i.productId,
    departureId: i.departureId ?? undefined,
    adults: i.adults,
    children: i.children || undefined,
    rooms: (i.rooms as number | undefined) ?? undefined,
    checkIn: (i.checkIn as string | undefined) ?? undefined,
    checkOut: (i.checkOut as string | undefined) ?? undefined,
    offerRef: (i.offerRef as string | undefined) ?? undefined,
    options: (i.options as Record<string, unknown> | undefined) ?? undefined,
  }));

export function Checkout() {
  const { user, loading: sessionLoading, refresh: refreshSession } = useSession();
  const cart = useQuery({ queryKey: ["cart"], queryFn: () => api<Cart>("cart") });
  const pending = useQuery({ queryKey: ["pending-booking"], queryFn: () => api<Booking | null>("bookings/pending") });
  const saved = useQuery({ queryKey: ["travellers"], queryFn: () => api<Traveller[]>("me/travellers") });

  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string>();
  // The code an offer card left in the session, as opposed to one the customer typed here.
  const [carriedCode, setCarriedCode] = useState<string>();
  // An offer card the customer clicked leaves its code in the session: start checkout with it applied.
  useEffect(() => {
    try {
      const code = sessionStorage.getItem("active_coupon")?.trim().toUpperCase();
      if (code) {
        setCoupon(code);
        setAppliedCoupon(code);
        setCarriedCode(code);
      }
    } catch {}
  }, []);
  const [plan, setPlan] = useState<"FULL" | "TOKEN">("FULL");
  const [forms, setForms] = useState<TravellerForm[]>([]);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [contactEdited, setContactEdited] = useState({ phone: false, email: false });
  const [errors, setErrors] = useState<CheckoutErrors>({ travellers: [] });
  const [booking, setBooking] = useState<Booking>();

  const items = cart.data?.items ?? [];
  const trip = useQuery({
    queryKey: ["checkout-package", items[0]?.productId],
    enabled: items[0]?.productType === "PACKAGE",
    queryFn: async () => {
      let page = 1;
      while (true) {
        const results = await api<SearchResponse>("search", { query: { type: "package", pageSize: 50, page } });
        const match = results.hits.find((hit) => hit.id === items[0]?.productId);
        if (match) return api<PackageDetail>(`packages/${encodeURIComponent(match.slug)}`);
        if (page * 50 >= results.total) return null;
        page++;
      }
    },
  });
  const headcount = Math.max(1, ...items.map((i) => i.adults + (i.children ?? 0)));
  const rows = Array.from({ length: headcount }, (_, i) => forms[i] ?? blank());
  const setRow = (i: number, patch: Partial<TravellerForm>) => {
    setForms(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
    setErrors((current) => ({ ...current, travellers: current.travellers.map((entry, idx) => idx === i ? { ...entry, ...Object.fromEntries(Object.keys(patch).map((key) => [key, undefined])) } : entry) }));
  };
  const shownPhone = contactEdited.phone ? phone : phone || user?.phone || "";
  const shownEmail = contactEdited.email ? email : email || user?.email || "";

  const quote = useQuery({
    queryKey: ["checkout-quote", items.map((i) => i.id).join(), appliedCoupon],
    enabled: items.length > 0,
    queryFn: () => api<QuoteResponse>("pricing/quote", { method: "POST", body: { items: quoteItems(items), couponCode: appliedCoupon } }),
    retry: false,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`cart/items/${id}`, { method: "DELETE" }),
    onSuccess: () => cart.refetch(),
  });

  const create = useMutation({
    mutationFn: async (checked: { values: TravellerForm[]; email: string }) => {
      const b = await api<Booking>("bookings", {
        method: "POST",
        idempotent: `book-${quote.data!.quoteId}`,
        body: {
          quoteId: quote.data!.quoteId,
          contact: { phone: shownPhone, email: checked.email || undefined },
          travellers: checked.values.map((r) => (r.travellerId
              ? { travellerId: r.travellerId }
              : {
                  firstName: r.firstName,
                  lastName: r.lastName,
                  dob: r.dob,
                  gender: r.gender || undefined,
                  nationality: r.nationality || undefined,
                  passportNumber: r.passportNumber.trim() || undefined,
                  passportExpiry: r.passportExpiry || undefined,
                })),
        },
      });
      return b;
    },
    onSuccess: setBooking,
  });

  // What the offer took off this booking, so the payment step says it is already in the total.
  const offerSaving = (quote.data?.appliedOffers ?? []).reduce((sum, o) => sum + o.discountPaise, 0);
  const offerLabel = quote.data?.appliedOffers.map((o) => o.label).join(", ");
  if (booking) return <div><CheckoutProgress payment /><PayPanel booking={booking} plan={plan} onPlanChange={setPlan} offer={offerSaving > 0 && offerLabel ? { code: offerLabel, savingPaise: offerSaving } : undefined} /></div>;

  if (cart.isLoading || pending.isLoading) return <Loading className="h-64" />;

  if (items.length === 0) {
    if (pending.data) {
      return (
        <div className="space-y-4">
          <Alert tone="info">You have a booking waiting for payment.</Alert>
          <PayPanel booking={pending.data} plan={plan} onPlanChange={setPlan} />
        </div>
      );
    }
    return (
      <Empty title="Your cart is empty">
        <Link href="/search" className="text-primary hover:underline">
          Find a trip
        </Link>
      </Empty>
    );
  }

  // Payments are off for flights, hotels and cruises: an old cart with one of them must not reach payment.
  const callOnly = items.find((i) => ["FLIGHT", "HOTEL", "ROOM_TYPE", "CRUISE", "CRUISE_SAILING"].includes(i.productType));
  if (callOnly) {
    return (
      <Empty title="Online payment is not available for this booking">
        <p className="mb-3 text-sm text-muted">Please choose it again and tap &ldquo;Request booking&rdquo;. Our team will call you within 5 minutes to complete it.</p>
        <Button onClick={() => remove.mutate(callOnly.id)} loading={remove.isPending}>Clear cart</Button>
      </Empty>
    );
  }

  const validate = (): { values: TravellerForm[]; next: CheckoutErrors } => {
    const values = rows.map((row) => ({ ...row, firstName: cleanTravellerName(row.firstName), lastName: cleanTravellerName(row.lastName), nationality: row.nationality.trim().toUpperCase() }));
    const travellerErrors = values.map((row): TravellerErrors => row.travellerId ? {} : ({
      firstName: travellerNameError(row.firstName, "First name"),
      lastName: travellerNameError(row.lastName, "Last name"),
      dob: dobError(row.dob),
      gender: genderError(row.gender),
      nationality: nationalityError(row.nationality),
    }));
    return { values, next: { travellers: travellerErrors, phone: callbackPhoneError(shownPhone), email: shownEmail.trim() ? callbackEmailError(shownEmail) : "Enter your email address." } };
  };

  return (
    <div className="hc-grid grid gap-8 lg:grid-cols-[1fr_22rem]">
      <div className="lg:col-span-2"><CheckoutProgress /></div>
      {quote.data && <TrackEvent name="begin_checkout" props={{ value_paise: quote.data.totalPaise, items: items.length }} />}
      <form
        id="booking-travellers"
        noValidate
        className="hc-form space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          const { values, next } = validate();
          setForms(values);
          setPhone(shownPhone);
          setEmail(shownEmail.trim());
          setContactEdited({ phone: true, email: true });
          setErrors(next);
          if (next.phone || next.email || next.travellers.some((entry) => Object.values(entry).some(Boolean))) return;
          create.mutate({ values, email: shownEmail.trim() });
        }}
      >
        <section className="hc-travellers space-y-4">
          <div className="hc-section-heading"><UserRound size={22} /><div><h2 className="text-xl font-bold">Traveller details</h2><p>Enter the details of everyone travelling</p></div></div>
          {rows.map((r, i) => (
            <Card key={i} className="space-y-3 p-4">
              <p className="hc-traveller-heading text-sm font-semibold"><span>{i + 1}</span>Traveller {i + 1}</p>
              {(saved.data?.length ?? 0) > 0 && (
                <Field label="Use a saved traveller">
                  <Select value={r.travellerId} onChange={(e) => {
                    const traveller = saved.data?.find((entry) => entry.id === e.target.value);
                    if (!traveller) return setRow(i, { travellerId: "" });
                    const complete = !travellerNameError(traveller.firstName, "First name") && !travellerNameError(traveller.lastName, "Last name") && !dobError(traveller.dob) && !genderError(traveller.gender) && !nationalityError(traveller.nationality ?? "");
                    setRow(i, complete ? { travellerId: traveller.id } : { travellerId: "", firstName: traveller.firstName, lastName: traveller.lastName, dob: traveller.dob, gender: traveller.gender ?? "", nationality: traveller.nationality ?? "" });
                  }}>
                    <option value="">Enter details below</option>
                    {saved.data!.map((t) => (
                      <option key={t.id} value={t.id} disabled={rows.some((x, idx) => idx !== i && x.travellerId === t.id)}>
                        {t.firstName} {t.lastName}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {!r.travellerId && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']"><Field label="First name" error={errors.travellers[i]?.firstName}>
                    <Input placeholder="Enter first name" value={r.firstName} onChange={(e) => setRow(i, { firstName: sanitiseNameInput(e.target.value) })} onBlur={() => setRow(i, { firstName: cleanTravellerName(r.firstName) })} maxLength={80} autoComplete="given-name" aria-required="true" aria-invalid={!!errors.travellers[i]?.firstName} />
                  </Field></div>
                  <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']"><Field label="Last name" error={errors.travellers[i]?.lastName}>
                    <Input placeholder="Enter last name" value={r.lastName} onChange={(e) => setRow(i, { lastName: sanitiseNameInput(e.target.value) })} onBlur={() => setRow(i, { lastName: cleanTravellerName(r.lastName) })} maxLength={80} autoComplete="family-name" aria-required="true" aria-invalid={!!errors.travellers[i]?.lastName} />
                  </Field></div>
                  <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']"><Field label="Date of birth" error={errors.travellers[i]?.dob}>
                    <Input type="date" max={new Date().toISOString().slice(0, 10)} value={r.dob} onChange={(e) => setRow(i, { dob: e.target.value })} aria-required="true" aria-invalid={!!errors.travellers[i]?.dob} />
                  </Field></div>
                  <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']"><Field label="Gender" error={errors.travellers[i]?.gender}>
                    <Select value={r.gender} onChange={(e) => setRow(i, { gender: e.target.value })} aria-required="true" aria-invalid={!!errors.travellers[i]?.gender}>
                      <option value="">Select gender</option>
                      <option value="F">Female</option>
                      <option value="M">Male</option>
                      <option value="X">Other</option>
                    </Select>
                  </Field></div>
                  <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']"><Field label="Nationality (2 letters)" error={errors.travellers[i]?.nationality}>
                    <Input value={r.nationality} onChange={(e) => setRow(i, { nationality: sanitiseNationalityInput(e.target.value) })} placeholder="IN" aria-required="true" aria-invalid={!!errors.travellers[i]?.nationality} />
                  </Field></div>
                </div>
              )}
            </Card>
          ))}
        </section>

        <section className="space-y-3">
          <div className="hc-section-heading"><Mail size={22} /><div><h2 className="text-xl font-bold">Contact information</h2><p>We’ll use these details to share your booking confirmation.</p></div></div>
          {!sessionLoading && !user && (
            <div className="space-y-2">
              <p className="text-sm text-muted">Sign in to keep this booking in your account.</p>
              <SocialSignIn onDone={refreshSession} />
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']"><Field label="Mobile number" error={errors.phone}>
              <CallbackPhoneInput compact value={(shownPhone || undefined) as Value | undefined} onChange={(value) => { setContactEdited((current) => ({ ...current, phone: true })); setPhone(value ?? ""); setErrors((current) => ({ ...current, phone: undefined })); }} onBlur={() => setErrors((current) => ({ ...current, phone: callbackPhoneError(shownPhone) }))} invalid={!!errors.phone} />
            </Field></div>
            <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']"><Field label="Email (for your voucher)" error={errors.email}>
              <Input type="text" inputMode="email" value={shownEmail} onChange={(e) => { setContactEdited((current) => ({ ...current, email: true })); setEmail(e.target.value); setErrors((current) => ({ ...current, email: undefined })); }} autoComplete="email" aria-required="true" aria-invalid={!!errors.email} className="!min-h-10 !rounded-lg !px-3 !py-2 text-sm" />
            </Field></div>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold">How would you like to pay?<span className="ml-1 text-sm text-danger" aria-hidden>*</span></h2>
          {(["FULL", "TOKEN"] as const).map((p) => (
            <label key={p} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${plan === p ? "border-primary bg-primary/10" : "border-border"}`}>
              <input type="radio" name="plan" checked={plan === p} onChange={() => setPlan(p)} className="mt-1" />
              <span>
                <span className="block font-medium">{p === "FULL" ? "Pay in full now" : "Pay a deposit now, the rest later"}</span>
                <span className="text-sm text-muted">{p === "FULL" ? "Nothing more to pay." : "Available for trips more than 30 days away. Otherwise you pay in full."}</span>
              </span>
            </label>
          ))}
        </section>

        {create.error && <Alert>{errorText(create.error)}</Alert>}
      </form>

      <aside className="hc-summary space-y-4 lg:sticky lg:top-24 lg:self-start">
        {trip.data && <Card className="hc-trip-preview overflow-hidden"><div className="hc-trip-photo"><Photo media={trip.data.image} seed={trip.data.slug} className="h-full w-full object-cover" /><span><MapPin size={13} />{trip.data.destination.name}</span></div><div className="hc-trip-copy"><h2>{trip.data.title}</h2><p><CalendarDays size={14} />{trip.data.durationDays} Days / {trip.data.durationNights} Nights</p><ul>{trip.data.inclusions.slice(0, 4).map((item, i) => <li key={i}><Check size={14} />{item}</li>)}</ul><Link href={`/packages/${trip.data.slug}`}>View package details →</Link></div></Card>}
        <Card className="space-y-3 p-5">
          <h2 className="hc-price-heading font-bold">Price summary</h2>
          {quote.isLoading ? (
            <Loading className="h-24" />
          ) : quote.error ? (
            <Alert>{errorText(quote.error)}</Alert>
          ) : quote.data ? (
            <>
              <ul className="space-y-2 text-sm">
                {quote.data.lines.map((l, i) => (
                  <li key={l.lineId} className="flex items-start justify-between gap-3">
                    <span>{l.title}</span>
                    <span className="flex items-center gap-2">
                      {rupees(l.amountPaise)}
                      {items[i] && (
                        <button type="button" className="text-xs text-danger hover:underline" onClick={() => remove.mutate(items[i]!.id)} aria-label={`Remove ${l.title}`}>
                          Remove
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="space-y-1 border-t border-border pt-3 text-sm">
                {quote.data.breakdown.map((b) => (
                  <div key={b.label} className="flex justify-between">
                    <span className="text-muted">{b.label}</span>
                    <span className={b.amountPaise < 0 ? "text-success" : ""}>{rupees(b.amountPaise)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-border pt-2 text-lg font-bold">
                  <span>Total</span>
                  <span>{rupees(quote.data.totalPaise)}</span>
                </div>
              </div>
              {offerSaving > 0 && (
                <p className="rounded-xl border border-success/30 bg-success/10 px-3 py-2 text-sm font-semibold text-success">
                  Offer {offerLabel} applied: you save {rupees(offerSaving)}. The total above already includes it.
                </p>
              )}
              {/* A leftover code from another service is not an error the customer made, so it is not shown as one. */}
              {quote.data.rejectedOffers.filter((o) => !(o.code === carriedCode && o.code === appliedCoupon && /not valid for these items/i.test(o.reason))).map((o) => (
                <p key={o.code} className="text-xs text-warning">
                  {o.code}: {o.reason}
                </p>
              ))}
            </>
          ) : null}
          <form
            className="flex gap-2 border-t border-border pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedCoupon(coupon.trim().toUpperCase() || undefined);
            }}
          >
            <Input aria-label="Coupon code" placeholder="Coupon code" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>
        </Card>
        <Card className="hc-reassurance p-5"><h2><ShieldCheck size={20} />Your booking, clearly priced</h2><p>Review your live quote before payment.</p><Link href="/support">Need help? Talk to our team →</Link></Card>
        <Button form="booking-travellers" type="submit" className="hc-proceed w-full" loading={create.isPending} disabled={!quote.data}>Proceed to review & pay <ArrowRight size={16} /></Button>
      </aside>
    </div>
  );
}
