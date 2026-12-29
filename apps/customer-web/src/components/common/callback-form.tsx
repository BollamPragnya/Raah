"use client";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useCallback, useState } from "react";
import type { Value } from "react-phone-number-input";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { track } from "@/lib/analytics";
import { realName } from "@/lib/format";
import { CITY_MAX, cityEntryRefusal, cityError, travellersEntryRefusal, useGuardedEntry } from "./callback-entry";
import { emailEntryRefusal, emailError } from "./callback-email";
import { ActiveOfferBanner, useActiveOffer } from "@/components/offers/active-offer-banner";
import { CallbackPhoneInput } from "./callback-phone-input";
import { callbackDestinationError, callbackNameError, callbackPhoneError, callbackTravellersError, cleanCallbackName, sanitiseNameInput } from "./callback-validation";

/** The product page a callback was asked from, so the consultant sees exactly what the customer was looking at. */
export interface CallbackProduct {
  type: "PACKAGE" | "EXPERIENCE" | "STAY" | "CRUISE" | "DESTINATION";
  id?: string;
  title?: string;
  url?: string;
}

const BUDGETS: Array<[string, number | undefined, number | undefined]> = [
  ["", undefined, undefined],
  ["Under ₹25,000 per person", undefined, 2_500_000],
  ["₹25,000 to ₹50,000", 2_500_000, 5_000_000],
  ["₹50,000 to ₹1,00,000", 5_000_000, 10_000_000],
  ["₹1,00,000 to ₹2,00,000", 10_000_000, 20_000_000],
  ["Over ₹2,00,000", 20_000_000, undefined],
];
const TRIP_TYPES = ["", "FAMILY", "HONEYMOON", "FRIENDS", "SOLO", "BUSINESS", "GROUP"];
const COMPACT_CONTROL = "!min-h-10 !rounded-lg !px-3 !py-2 text-sm";
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
const EMPTY_FORM = { name: "", phone: "", email: "", destinationInterest: "", travellers: "", travelFrom: "", travelTo: "", datesFlexible: false, budget: 0, tripType: "", originCity: "", notes: "", website: "" };
type CallbackValues = typeof EMPTY_FORM;
type CallbackErrors = Partial<Record<"name" | "phone" | "email" | "travellers" | "originCity" | "destinationInterest" | "consent", string>>;

/**
 * "Have a consultant call me". Asking about another trip is always welcome: each trip becomes its own request with its
 * own reference, and asking about the same trip again simply adds to it. Includes a honeypot field for bots.
 */
export function CallbackForm({ interest, source, product }: { interest?: string; source?: "ZERO_RESULT" | "CALLBACK"; product?: CallbackProduct }) {
  const { user } = useSession();
  const [f, setF] = useState<CallbackValues>(() => ({ ...EMPTY_FORM, destinationInterest: interest ?? product?.title ?? "" }));
  const [edited, setEdited] = useState({ name: false, phone: false, email: false });
  const [errors, setErrors] = useState<CallbackErrors>({});
  const [consent, setConsent] = useState(false);
  // The page's product applies to the first ask only: "another trip" is about something else.
  const [about, setAbout] = useState(product);
  // One key per form: a double click or a retry is saved once; a new form (another trip) gets a new one.
  const [idempotencyKey, setKey] = useState(() => crypto.randomUUID());
  const clearError = (key: keyof CallbackErrors) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  const set = (k: keyof CallbackValues) => (e: { target: { value: string } }) => {
    const value = k === "name" ? sanitiseNameInput(e.target.value) : e.target.value;
    setF((s) => ({ ...s, [k]: value }));
    if (k === "name" || k === "email") setEdited((current) => ({ ...current, [k]: true }));
    if (k === "name" || k === "email" || k === "travellers" || k === "originCity" || k === "destinationInterest") clearError(k);
  };
  // Email, travellers and city refuse a bad edit whole (text and caret stay put) and say why under the field.
  const refuseEmail = useCallback((message: string) => setErrors((current) => ({ ...current, email: message })), []);
  const refuseTravellers = useCallback((message: string) => setErrors((current) => ({ ...current, travellers: message })), []);
  const refuseCity = useCallback((message: string) => setErrors((current) => ({ ...current, originCity: message })), []);
  const { attach: attachEmail, onChange: onEmailChange, onPaste: onEmailPaste } = useGuardedEntry(emailEntryRefusal, (value) => set("email")({ target: { value } }), refuseEmail);
  const { attach: attachTravellers, onChange: onTravellersChange, onPaste: onTravellersPaste } = useGuardedEntry(travellersEntryRefusal, (value) => set("travellers")({ target: { value } }), refuseTravellers);
  const { attach: attachCity, onChange: onCityChange, onPaste: onCityPaste } = useGuardedEntry(cityEntryRefusal, (value) => set("originCity")({ target: { value } }), refuseCity);
  const today = new Date().toISOString().slice(0, 10);
  const shownName = edited.name ? f.name : f.name || realName(user?.name);
  const shownPhone = edited.phone ? f.phone : f.phone || user?.phone || "";
  const shownEmail = edited.email ? f.email : f.email || user?.email || "";

  // The offer the customer came from (matching the trip asked about): shared with the consultant, who applies it.
  const [offer] = useActiveOffer(({ PACKAGE: "holidays", CRUISE: "cruises", EXPERIENCE: "experiences" } as Record<string, string>)[about?.type ?? ""] ?? "");
  const send = useMutation({
    mutationFn: (values: CallbackValues) => {
      const [, budgetMin, budgetMax] = BUDGETS[values.budget] ?? BUDGETS[0]!;
      return api<{ reference?: string; promiseMinutes?: number }>("leads", {
        method: "POST",
        body: {
          phone: values.phone,
          name: values.name,
          email: values.email || undefined,
          source: source ?? "CALLBACK",
          destinationInterest: values.destinationInterest || undefined,
          productType: about?.type,
          productId: about?.id,
          productTitle: about?.title,
          productUrl: about?.url,
          travellers: values.travellers ? Number(values.travellers) : undefined,
          travelFrom: values.travelFrom || undefined,
          travelTo: values.travelTo || undefined,
          datesFlexible: values.travelFrom ? values.datesFlexible : undefined,
          budgetMinPaise: budgetMin,
          budgetMaxPaise: budgetMax,
          tripType: values.tripType || undefined,
          originCity: values.originCity || undefined,
          notes: [values.notes, offer?.couponCode ? `Offer promo code: ${offer.couponCode}` : ""].filter(Boolean).join("\n") || undefined,
          consent,
          idempotencyKey,
          website: values.website || undefined,
        },
      }).then((r) => {
        track("lead_submit", { source: source ?? "CALLBACK", destination: values.destinationInterest.slice(0, 100) });
        return r;
      });
    },
  });

  if (send.isSuccess) {
    return (
      <Card className="space-y-3 p-6 text-center">
        <p className="text-3xl" aria-hidden>
          📞
        </p>
        <h2 className="text-xl font-bold">Thank you, we will call you soon</h2>
        {send.data?.reference && (
          <p>
            Your request reference is <strong className="font-mono">{send.data.reference}</strong>
          </p>
        )}
        <p className="text-sm text-muted">
          A consultant will call you on {f.phone} within {send.data?.promiseMinutes ?? 45} minutes, between 9am and 9pm. We have sent the reference to you by SMS.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-1">
          <Button
            variant="secondary"
            onClick={() => {
              setF((s) => ({ ...s, destinationInterest: "", travelFrom: "", travelTo: "", notes: "" }));
              setKey(crypto.randomUUID());
              setAbout(undefined);
              setConsent(false);
              setErrors({});
              send.reset();
            }}
          >
            Ask about another trip
          </Button>
          {user && (
            <Link href="/account/requests" className="inline-flex items-center rounded-xl px-4 py-2 text-sm font-semibold text-primary-ink underline">
              See my requests
            </Link>
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6">
      {about?.title && (
        <p className="mb-4 rounded-lg bg-surface-2 px-3 py-2 text-sm">
          About: <strong>{about.title}</strong>
        </p>
      )}
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const values: CallbackValues = {
            ...f,
            name: cleanCallbackName(shownName),
            phone: shownPhone.trim(),
            email: shownEmail,
            destinationInterest: f.destinationInterest.trim(),
            travellers: f.travellers.trim(),
            originCity: f.originCity.trim(),
            notes: f.notes.trim(),
          };
          const next: CallbackErrors = {
            name: callbackNameError(values.name),
            phone: callbackPhoneError(values.phone),
            email: emailError(values.email),
            travellers: callbackTravellersError(values.travellers),
            originCity: cityError(values.originCity),
            destinationInterest: callbackDestinationError(values.destinationInterest),
            consent: consent ? undefined : "Please agree before requesting a callback.",
          };
          setF(values);
          setEdited({ name: true, phone: true, email: true });
          setErrors(next);
          if (Object.values(next).some(Boolean)) return;
          send.mutate(values);
        }}
      >
        <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']">
          <Field label="Your name" hint="Letters and spaces only (max 80 characters)" error={errors.name}>
            <Input value={shownName} onChange={set("name")} onBlur={() => { const name = cleanCallbackName(shownName); setF((current) => ({ ...current, name })); setEdited((current) => ({ ...current, name: true })); setErrors((current) => ({ ...current, name: callbackNameError(name) })); }} autoComplete="name" aria-required="true" aria-invalid={!!errors.name} className={COMPACT_CONTROL} />
          </Field>
        </div>
        <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']">
          <Field label="Mobile number" error={errors.phone}>
            <CallbackPhoneInput compact value={(shownPhone || undefined) as Value | undefined} onChange={(value) => { setEdited((current) => ({ ...current, phone: true })); setF((current) => ({ ...current, phone: value ?? "" })); clearError("phone"); }} onBlur={() => setErrors((current) => ({ ...current, phone: callbackPhoneError(shownPhone) }))} invalid={!!errors.phone} />
          </Field>
        </div>
        <Field label="Email (optional)" error={errors.email}>
          <span className="contents" ref={attachEmail}><Input type="text" inputMode="email" value={shownEmail} onChange={onEmailChange} onPaste={onEmailPaste} onBlur={() => setErrors((current) => ({ ...current, email: emailError(shownEmail) }))} autoComplete="email" autoCapitalize="off" spellCheck={false} maxLength={254} aria-invalid={!!errors.email} className={COMPACT_CONTROL} /></span>
        </Field>
        <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']">
          <Field label="Travellers" error={errors.travellers}>
            <span className="contents" ref={attachTravellers}><Input type="text" inputMode="numeric" maxLength={3} value={f.travellers} onChange={onTravellersChange} onPaste={onTravellersPaste} onBlur={() => setErrors((current) => ({ ...current, travellers: callbackTravellersError(f.travellers) }))} aria-required="true" aria-invalid={!!errors.travellers} className={COMPACT_CONTROL} /></span>
          </Field>
        </div>
        <div className="sm:col-span-2">
          <div className="[&>label>span:first-child::after]:ml-0.5 [&>label>span:first-child::after]:text-danger [&>label>span:first-child::after]:content-['*']">
            <Field label="Where would you like to go?" error={errors.destinationInterest}>
              <Input value={f.destinationInterest} onChange={set("destinationInterest")} onBlur={() => { const destinationInterest = f.destinationInterest.trim(); setF((current) => ({ ...current, destinationInterest })); setErrors((current) => ({ ...current, destinationInterest: callbackDestinationError(destinationInterest) })); }} maxLength={100} aria-required="true" aria-invalid={!!errors.destinationInterest} className={COMPACT_CONTROL} />
            </Field>
          </div>
        </div>
        <Field label="Travel from (optional)">
          <Input type="date" min={today} value={f.travelFrom} onChange={set("travelFrom")} className={COMPACT_CONTROL} />
        </Field>
        <Field label="Travel to (optional)">
          <Input type="date" min={f.travelFrom || today} value={f.travelTo} onChange={set("travelTo")} className={COMPACT_CONTROL} />
        </Field>
        {f.travelFrom && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.datesFlexible} onChange={(e) => setF((s) => ({ ...s, datesFlexible: e.target.checked }))} /> My dates are flexible
          </label>
        )}
        <Field label="Budget per person (optional)">
          <Select value={String(f.budget)} onChange={(e) => setF((s) => ({ ...s, budget: Number(e.target.value) }))} className={COMPACT_CONTROL}>
            {BUDGETS.map(([text], i) => (
              <option key={i} value={i}>
                {text || "Not sure yet"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Kind of trip (optional)">
          <Select value={f.tripType} onChange={set("tripType")} className={COMPACT_CONTROL}>
            {TRIP_TYPES.map((t) => (
              <option key={t} value={t}>
                {t ? label(t) : "Any"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Travelling from (city, optional)" error={errors.originCity}>
          <span className="contents" ref={attachCity}><Input value={f.originCity} onChange={onCityChange} onPaste={onCityPaste} onBlur={() => { const originCity = f.originCity.trim(); setF((current) => ({ ...current, originCity })); setErrors((current) => ({ ...current, originCity: cityError(originCity) })); }} maxLength={CITY_MAX} autoComplete="address-level2" aria-invalid={!!errors.originCity} className={COMPACT_CONTROL} /></span>
        </Field>
        <div className="sm:col-span-2">
          <ActiveOfferBanner service={({ PACKAGE: "holidays", CRUISE: "cruises", EXPERIENCE: "experiences" } as Record<string, string>)[about?.type ?? ""] ?? ""} note="This code is shared with your consultant, who applies the discount when they confirm your price." className="mb-3" />
          <Field label="Anything else we should know?">
            <Textarea value={f.notes} onChange={set("notes")} maxLength={1000} className="!min-h-20 !rounded-lg !px-3 !py-2 text-sm" />
          </Field>
        </div>
        {/* Honeypot: invisible to people, tempting to bots. */}
        <div aria-hidden className="absolute -left-[9999px]">
          <label>
            Website <input tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} />
          </label>
        </div>
        <label className="flex items-start gap-2 text-sm text-muted sm:col-span-2">
          <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); if (e.target.checked) clearError("consent"); }} className="mt-1" aria-required="true" aria-invalid={!!errors.consent} />
          <span>I agree that Raah may call, WhatsApp, SMS or email me about this request.</span>
        </label>
        {errors.consent && <p className="-mt-2 text-xs text-danger sm:col-span-2" role="alert">{errors.consent}</p>}
        <div className="space-y-3 sm:col-span-2">
          {send.error && <Alert>{errorText(send.error)}</Alert>}
          <Button type="submit" loading={send.isPending}>
            Request a callback
          </Button>
        </div>
      </form>
    </Card>
  );
}
