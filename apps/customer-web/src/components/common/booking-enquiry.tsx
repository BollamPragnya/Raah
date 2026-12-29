"use client";
import { useMutation } from "@tanstack/react-query";
import { BedDouble, Bus, CalendarDays, CarFront, CarTaxiFront, CheckCircle2, Clock, Mail, PhoneCall, Plane, Ship, ShieldCheck, User, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Value } from "react-phone-number-input";
import { createPortal } from "react-dom";
import { Alert, Button } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { track } from "@/lib/analytics";
import { CallbackPhoneInput } from "./callback-phone-input";
import { CALLBACK_SLOTS, NO_CALLBACK_TIME, callbackTimeError, callbackTimeNote, firstCallbackDate, firstOpenSlot, lastCallbackDate, slotIsOpen, slotLabel, type CallbackTime } from "./callback-time";
import { emailError, useEmailEntry } from "./callback-email";
import { callbackNameError, callbackPhoneError, cleanCallbackName, sanitiseNameInput } from "./callback-validation";
import "./booking-enquiry.css";

export interface BookingEnquiryDetails {
  kind: "Flight" | "Hotel" | "Cruise" | "Bus" | "Cab" | "Self-drive";
  /** Headline, e.g. "British Airways BA0109" or the hotel name. */
  title: string;
  /** What the customer chose, one fact per line; also sent to the team. */
  lines: string[];
  /** Price shown to the customer, already formatted. */
  price?: string;
  /** Small print under the price, e.g. that it is an estimate. */
  priceNote?: string;
  travellers: number;
  /** Short routing hint for the consultant, e.g. "Flight DEL-GOI". */
  interest: string;
  /** The exact product, so the consultant opens the right page and repeat asks join the same request. */
  productType?: "STAY" | "HOTEL" | "FLIGHT" | "CRUISE" | "CRUISE_SAILING" | "SERVICE";
  productId?: string;
  /** What the customer selected (room, dates, cabin, flight), stored as structured data. */
  selection?: Record<string, string | number | undefined>;
}

/**
 * Payments are off for flights, hotels, cruises, buses, cabs and self-drive: instead of paying, the customer asks for a call
 * and the team phones within 5 minutes. Goes to the CRM as a BOOKING_ENQUIRY lead (5-minute SLA).
 */
export function BookingEnquiryDialog({ details, onClose }: { details: BookingEnquiryDetails; onClose: () => void }) {
  const { user } = useSession();
  const [f, setF] = useState({ name: "", phone: "", email: "", website: "" });
  const [when, setWhen] = useState<CallbackTime>(NO_CALLBACK_TIME);
  const [whenTouched, setWhenTouched] = useState(false);
  const [phoneEdited, setPhoneEdited] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<"name" | "phone" | "email" | "consent" | "when", string>>>({});
  const [consent, setConsent] = useState(false);
  // One key per opened form: a double click or a retry is saved once.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF((s) => ({ ...s, [k]: e.target.value })); setErrors((current) => ({ ...current, [k]: undefined })); };
  const refuseEmail = useCallback((message: string) => setErrors((current) => ({ ...current, email: message })), []);
  const { attach: attachEmail, onChange: onEmailChange, onPaste: onEmailPaste } = useEmailEntry((value) => set("email")({ target: { value } }), refuseEmail);
  const phone = phoneEdited ? f.phone : f.phone || user?.phone || "";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activeCoupon = typeof window !== "undefined" ? sessionStorage.getItem("active_coupon") : null;

  const send = useMutation({
    mutationFn: (values: { name: string; phone: string; email: string }) =>
      api<{ reference?: string; promiseMinutes?: number }>("leads", {
        method: "POST",
        body: {
          phone: values.phone,
          name: values.name,
          email: values.email || undefined,
          source: "BOOKING_ENQUIRY",
          destinationInterest: details.interest.slice(0, 100),
          productType: details.productType,
          productId: details.productId,
          productTitle: details.title.slice(0, 200),
          productUrl: typeof window !== "undefined" ? window.location.pathname : undefined,
          selection: {
            ...(details.selection ?? {}),
            ...(activeCoupon ? { couponCode: activeCoupon } : {}),
            ...(details.price ? { price: details.price } : {}),
          },
          travelFrom: typeof details.selection?.checkIn === "string" ? details.selection.checkIn : typeof details.selection?.date === "string" ? details.selection.date : undefined,
          travelTo: typeof details.selection?.checkOut === "string" ? details.selection.checkOut : typeof details.selection?.returnDate === "string" ? details.selection.returnDate : undefined,
          consent,
          idempotencyKey,
          travellers: Math.min(Math.max(details.travellers, 1), 100),
          notes: [
            `${details.kind} booking request`,
            details.title,
            ...details.lines,
            activeCoupon && `Offer promo code: ${activeCoupon}`,
            details.price && `Price shown: ${details.price}${details.priceNote ? ` (${details.priceNote})` : ""}`,
            callbackTimeNote(when) && `Best time to call: ${callbackTimeNote(when)}`,
          ]
            .filter(Boolean)
            .join("\n")
            .slice(0, 2000),
          website: f.website || undefined,
        },
      }).then((r) => {
        track("lead_submit", { source: "BOOKING_ENQUIRY", service: details.kind });
        return r;
      }),
  });

  const Icon = { Flight: Plane, Hotel: BedDouble, Cruise: Ship, Bus, Cab: CarTaxiFront, "Self-drive": CarFront }[details.kind];

  // Portalled to <body>: inside the sticky booking panel the overlay would sit under the navbar.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Request a call back" className="be-backdrop fixed inset-0 z-[100] flex items-end justify-center p-2 sm:items-center sm:p-3" onClick={onClose}>
      <div className="be-card relative max-h-[94vh] max-h-[calc(100dvh-1rem)] w-full overscroll-contain max-w-[440px] overflow-x-hidden overflow-y-auto rounded-3xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="absolute right-3 top-3 z-10 grid size-8 place-items-center rounded-full bg-[#eef4f9] text-[#4b6a86] transition hover:bg-[#dfeaf3]" onClick={onClose} aria-label="Close">
          <X className="size-4" aria-hidden />
        </button>

        {send.isSuccess ? (
          <div className="space-y-4 px-7 pb-8 pt-10 text-center">
            <span className="be-pop mx-auto grid size-20 place-items-center rounded-full bg-[#e8f8ee] text-[#16a34a]"><CheckCircle2 className="size-11" aria-hidden /></span>
            <h2 className="text-2xl font-extrabold text-[#12294a]">Request received!</h2>
            <p className="text-sm leading-6 text-[#5b7690]">Our team will call you on <strong className="text-[#12294a]">{phone}</strong> within <strong className="text-[#12294a]">5 minutes</strong> to confirm your {details.kind.toLowerCase()} booking.</p>
            {send.data?.reference && <p className="text-sm text-[#5b7690]">Your request reference: <strong className="font-mono text-[#12294a]">{send.data.reference}</strong>. We have also sent it to you by SMS.</p>}
            <div className="rounded-2xl bg-[#f3f8fc] p-3 text-left text-sm"><p className="font-bold text-[#12294a]">{details.title}</p>{details.price && <p className="text-[#5b7690]">{details.price}</p>}</div>
            <Button className="be-submit w-full" onClick={onClose}>Done</Button>
          </div>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const values = { name: cleanCallbackName(f.name), phone: phone.trim(), email: f.email || user?.email || "" };
              const next = { name: callbackNameError(values.name), phone: callbackPhoneError(values.phone), email: emailError(values.email), consent: consent ? undefined : "Please agree before requesting a call back.", when: callbackTimeError(when) };
              setWhenTouched(true);
              setF((current) => ({ ...current, ...values }));
              setPhoneEdited(true);
              setErrors(next);
              if (Object.values(next).some(Boolean)) return;
              send.mutate(values);
            }}
          >
            <div className="mx-5 border-b border-[#e9f1f7] pb-3 pr-9 pt-4">
              <div className="flex items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-[#f04438] bg-white text-[#f04438]"><PhoneCall className="size-[18px]" aria-hidden /></span>
                <h2 className="text-lg font-extrabold leading-tight tracking-tight text-[#0f1f4a]">Request a callback</h2>
              </div>
              <p className="mt-1.5 text-[13px] leading-[18px] text-[#42587a]">Our team will call you within <strong className="text-[#f04438]">5 minutes</strong> to complete your booking.</p>
            </div>

            <div className="space-y-4 px-5 pb-4 pt-4">
              <div className="flex items-center gap-3 rounded-xl border border-[#d9e8f8] bg-[#e8f1fc] px-3 py-2">
                <Icon className="size-6 shrink-0 text-[#0f3d7a]" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold leading-5 text-[#0f1f4a]">{details.title}</p>
                  <p className="mt-1 text-xs leading-[18px] text-[#42587a]">
                    {details.lines.map((l, i) => <span key={l} className="mr-1.5 inline-block max-w-full align-top">{l}{i < details.lines.length - 1 && <span className="ml-1.5 text-[#8fb0cf]" aria-hidden>·</span>}</span>)}
                  </p>
                </div>
                {details.price && (
                  <p className="shrink-0 border-l border-[#b9d3e8] pl-3 text-right text-lg font-extrabold leading-6 text-[#0f1f4a]">
                    {details.price}
                    {details.priceNote && <span className="block text-[11px] font-semibold text-[#5b7690]">{details.priceNote}</span>}
                  </p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label><span className="be-label">Your name <span className="text-danger" aria-hidden>*</span></span><span className={`be-field ${errors.name ? "be-field-error" : ""}`}><User className="size-[18px]" aria-hidden /><input value={f.name} onChange={(e) => set("name")({ target: { value: sanitiseNameInput(e.target.value) } })} onBlur={() => { const name = cleanCallbackName(f.name); setF((current) => ({ ...current, name })); setErrors((current) => ({ ...current, name: callbackNameError(name) })); }} maxLength={80} autoComplete="name" placeholder="Full name" aria-required="true" aria-invalid={!!errors.name} /></span>{errors.name ? <span className="be-error" role="alert">{errors.name}</span> : details.kind === "Flight" && <span className="block text-[11px] leading-4 text-muted">Letters and spaces only</span>}</label>
                <label className="min-w-0"><span className="be-label">Mobile number <span className="text-danger" aria-hidden>*</span></span><CallbackPhoneInput dropdownAlign="right" value={(phone || undefined) as Value | undefined} onChange={(value) => { setPhoneEdited(true); setF((current) => ({ ...current, phone: value ?? "" })); setErrors((current) => ({ ...current, phone: undefined })); }} onBlur={() => setErrors((current) => ({ ...current, phone: callbackPhoneError(phone) }))} invalid={!!errors.phone} />{errors.phone && <span className="be-error" role="alert">{errors.phone}</span>}</label>
              </div>
              <label className="block"><span className="be-label">Email (optional)</span><span className={`be-field ${errors.email ? "be-field-error" : ""}`}><Mail className="size-[18px]" aria-hidden /><input ref={attachEmail} type="text" inputMode="email" value={f.email || user?.email || ""} onChange={onEmailChange} onPaste={onEmailPaste} onBlur={() => setErrors((current) => ({ ...current, email: emailError(f.email || user?.email || "") }))} autoComplete="email" autoCapitalize="off" spellCheck={false} maxLength={254} placeholder="you@example.com" aria-invalid={!!errors.email} /></span>{errors.email && <span className="be-error" role="alert">{errors.email}</span>}</label>
              <fieldset className="block">
                <legend className="be-label">Best time to call (optional)</legend>
                <div className="be-seg" role="radiogroup" aria-label="When should we call?">
                  <button type="button" role="radio" aria-checked={when.mode === "now"} onClick={() => { setWhen(NO_CALLBACK_TIME); setErrors((current) => ({ ...current, when: undefined })); }}><span className="be-radio" aria-hidden />Right now</button>
                  <button type="button" role="radio" aria-checked={when.mode === "later"} onClick={() => { if (when.mode === "later") return; const date = firstCallbackDate(); setWhen({ mode: "later", date, time: firstOpenSlot(date) }); setWhenTouched(false); }}><span className="be-radio" aria-hidden />Choose a time</button>
                </div>
                {when.mode === "later" && (() => {
                  const first = firstCallbackDate();
                  const whenError = whenTouched ? errors.when ?? callbackTimeError(when) : undefined;
                  const change = (next: CallbackTime) => { setWhen(next); setWhenTouched(true); setErrors((current) => ({ ...current, when: callbackTimeError(next) })); };
                  return (
                    <>
                      <div className="mt-1.5 grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-2">
                        <span className={`be-field ${whenError ? "be-field-error" : ""}`}><CalendarDays className="size-[18px]" aria-hidden /><input type="date" aria-label="Call date" min={first} max={lastCallbackDate()} value={when.date} onKeyDown={(e) => { if (e.key.length === 1 && !/[0-9]/u.test(e.key) && !e.ctrlKey && !e.metaKey) e.preventDefault(); }} onChange={(e) => { const date = e.target.value; change({ mode: "later", date, time: date && when.time && slotIsOpen(date, when.time) ? when.time : date && date >= first ? firstOpenSlot(date) : "" }); }} aria-invalid={!!whenError} /></span>
                        <span className={`be-field ${whenError ? "be-field-error" : ""}`}><Clock className="size-[18px]" aria-hidden /><select aria-label="Call time" value={when.time} onChange={(e) => change({ ...when, time: e.target.value })} aria-invalid={!!whenError}>{!when.time && <option value="">Time</option>}{CALLBACK_SLOTS.map((slot) => <option key={slot} value={slot} disabled={!when.date || !slotIsOpen(when.date, slot)}>{slotLabel(slot)}</option>)}</select></span>
                      </div>
                      {whenError && <span className="be-error" role="alert">{whenError}</span>}
                    </>
                  );
                })()}
              </fieldset>
              {/* Honeypot: invisible to people, tempting to bots. */}
              <div aria-hidden className="absolute -left-[9999px]"><label>Website <input tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} /></label></div>

              <label className="flex items-start gap-2 text-xs leading-4 text-[#42587a]">
                <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); if (e.target.checked) setErrors((current) => ({ ...current, consent: undefined })); }} className="mt-1" aria-required="true" aria-invalid={!!errors.consent} />
                <span>I agree that Raah may call, WhatsApp, SMS or email me about this request.</span>
              </label>
              {errors.consent && <span className="be-error -mt-1.5" role="alert">{errors.consent}</span>}
              {send.error && <Alert>{errorText(send.error)}</Alert>}
              <Button type="submit" className="be-submit w-full" loading={send.isPending}><PhoneCall className="size-[18px]" aria-hidden /> Request callback</Button>
              <p className="border-t border-[#e9f1f7] pt-2.5 text-center text-xs leading-4 text-[#42587a]">Your details are safe with us. By submitting, you agree to our <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" className="font-semibold underline">Privacy Policy</a>.</p>

              <ul className="grid grid-cols-3 text-center text-xs font-medium leading-4 text-[#2a3f63]">
                <li className="flex flex-col items-center gap-1.5"><ShieldCheck className="size-5 text-[#16a34a]" aria-hidden />No payment now</li>
                <li className="flex flex-col items-center gap-1.5 border-x border-[#e3edf5]"><PhoneCall className="size-5 text-[#16a34a]" aria-hidden />Call in 5 min</li>
                <li className="flex flex-col items-center gap-1.5"><Clock className="size-5 text-[#16a34a]" aria-hidden />Available 24/7</li>
              </ul>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
