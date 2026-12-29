"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { LoginCountrySelect } from "@/components/common/login-country-select";
import { caretAfterDigits, editLoginPhone, formatLoginPhone, LOGIN_FIRST_DIGIT_ERROR, loginCallingCode, loginPhoneE164, loginPhoneError, loginPhonePlaceholder, readLoginPhone, resolveLoginEntry, switchLoginCountry } from "@/components/common/login-phone";
import { SocialSignIn } from "@/components/common/social-signin";
import { Alert, Button, cx, Field, Input } from "@/components/ui/kit";
import { DEFAULT_COUNTRY, guessCountry } from "@/lib/countries";

interface Problem {
  title?: string;
  detail?: string;
  code?: string;
}

const subscribeNever = () => () => {};

async function post<T>(url: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; problem: Problem }> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.ok) return { ok: true, data: (await res.json()) as T };
  const problem = (await res.json().catch(() => ({}))) as Problem;
  return { ok: false, problem: problem.title ? problem : { title: "Could not reach the server" } };
}

/** Two steps: phone number, then the 6-digit code. */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  // What was typed: national digits for the selected country, or a full "+..." number. `sentTo` is the E.164 number the code went to.
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [phoneError, setPhoneError] = useState<string>();
  const [cooldown, setCooldown] = useState(0);
  // A new account's country sets its payment currency. Browser language is only a starting guess, replaced by a code the
  // customer chooses; a number's own country is not a choice of currency, so typing "+44..." moves the selector, not this.
  const guess = useSyncExternalStore(subscribeNever, () => guessCountry(navigator.languages), () => DEFAULT_COUNTRY);
  const [picked, setPicked] = useState<string>();
  const [followed, setFollowed] = useState<string>();
  const accountCountry = picked ?? guess;
  const country = followed ?? picked ?? DEFAULT_COUNTRY;
  const shownPhone = formatLoginPhone(phone, country);
  const phoneId = useId();
  const phoneInput = useRef<HTMLInputElement>(null);
  const caret = useRef<number | undefined>(undefined);
  const [, redraw] = useState(0);

  // Regrouping moves the cursor to the end; an edit in the middle of the number puts it back beside the same digit.
  useLayoutEffect(() => {
    if (caret.current === undefined || !phoneInput.current) return;
    const position = caretAfterDigits(phoneInput.current.value, caret.current);
    phoneInput.current.setSelectionRange(position, position);
    caret.current = undefined;
  });

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function changePhone(e: ChangeEvent<HTMLInputElement>) {
    const edit = editLoginPhone(e.target.value, shownPhone, e.target.selectionStart ?? e.target.value.length, (e.nativeEvent as InputEvent).inputType === "deleteContentForward");
    const next = readLoginPhone(edit.value, country);
    const resolved = resolveLoginEntry(next.phone, country);
    if (resolved) setFollowed(resolved.country);
    caret.current = resolved ? undefined : edit.caret;
    setPhone(resolved?.phone ?? next.phone);
    setPhoneError(next.blocked ? LOGIN_FIRST_DIGIT_ERROR : undefined);
    redraw((n) => n + 1);
  }

  function changeCountry(next: string) {
    const kept = switchLoginCountry(phone, country, next);
    setPicked(next);
    setFollowed(undefined);
    setPhone(kept);
    setPhoneError(kept ? loginPhoneError(kept, next) : undefined);
    phoneInput.current?.focus();
  }

  async function request() {
    const validationError = loginPhoneError(phone, country);
    const normalised = loginPhoneE164(phone, country);
    setPhoneError(validationError);
    if (validationError || !normalised) return;
    setSentTo(normalised);
    setBusy(true);
    setError(undefined);
    const r = await post("/api/auth/otp/request", { phone: normalised });
    setBusy(false);
    if (!r.ok) return setError(r.problem.detail || r.problem.title);
    setStep("code");
    setCooldown(30);
  }

  async function verify() {
    setBusy(true);
    setError(undefined);
    const r = await post("/api/auth/otp/verify", { phone: sentTo, code, country: accountCountry });
    if (!r.ok) {
      setBusy(false);
      return setError(r.problem.detail || r.problem.title);
    }
    await signedIn();
  }

  async function continueAsGuest() {
    setBusy(true);
    setError(undefined);
    const r = await post("/api/auth/guest", {});
    if (!r.ok) {
      setBusy(false);
      return setError(r.problem.detail || r.problem.title);
    }
    await signedIn();
  }

  // Whoever was browsing before had their own cart, pending booking and saved travellers: drop them so checkout
  // loads this account's, not what was cached a moment ago.
  async function signedIn() {
    for (const key of ["cart", "pending-booking", "travellers"]) qc.removeQueries({ queryKey: [key] });
    await qc.invalidateQueries({ queryKey: ["session"] });
    router.replace(next);
    router.refresh();
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-5 p-6 sm:p-10">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{step === "phone" ? "Sign in or create an account" : "Enter the code"}</h1>
        <p className="mt-1 text-sm text-muted">
          {step === "phone" ? "We will text you a 6-digit code. No password needed." : `Sent to ${sentTo}.`}
        </p>
      </div>

      {step === "phone" ? (
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void request();
          }}
        >
          {/* Not the shared Field: that is a <label>, and a click inside the country list would re-trigger its first control. */}
          <div className="space-y-1.5">
            <label htmlFor={phoneId} className="block text-[13px] font-semibold text-foreground">Mobile number</label>
            <div className={cx("relative flex min-h-[46px] w-full min-w-0 rounded-xl border bg-surface text-sm transition hover:border-primary/40 focus-within:border-primary focus-within:ring-4 focus-within:ring-sky/15", phoneError ? "border-danger" : "border-border")}>
              <LoginCountrySelect value={country} onChange={changeCountry} />
              <input ref={phoneInput} id={phoneId} type="tel" inputMode="tel" autoComplete="tel" required autoFocus value={shownPhone} onChange={changePhone} aria-invalid={!!phoneError} placeholder={loginPhonePlaceholder(country)} className="min-w-0 flex-1 rounded-r-xl bg-transparent px-3 py-3 text-sm text-foreground outline-none placeholder:text-muted/70" />
            </div>
            {phoneError ? <span className="block text-xs text-danger" role="alert">{phoneError}</span> : !loginCallingCode(country) && <span className="block text-xs text-muted">Include + and the country code</span>}
          </div>
          {error && <Alert>{error}</Alert>}
          <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-2 p-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <div>
              <p className="text-sm font-semibold text-foreground">Secure, password-free login</p>
              <p className="text-xs text-muted">Your phone number is verified with a one-time code.</p>
            </div>
          </div>
          <Button type="submit" className="w-full" loading={busy}>
            Send code
          </Button>
          <SocialSignIn
            country={accountCountry}
            onDone={() => void signedIn()}
          />
          <div className="flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-border" />
            or
            <span className="h-px flex-1 bg-border" />
          </div>
          <Button type="button" variant="secondary" className="w-full" loading={busy} onClick={() => void continueAsGuest()}>
            Continue as guest
          </Button>
        </form>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <Field label="6-digit code">
            <Input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="text-center text-xl tracking-[0.5em]" />
          </Field>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" className="w-full" loading={busy} disabled={code.length !== 6}>
            Verify and continue
          </Button>
          <div className="flex justify-between text-sm">
            <button type="button" className="text-primary hover:underline" onClick={() => { setStep("phone"); setCode(""); setError(undefined); setPhoneError(undefined); }}>
              Change number
            </button>
            <button type="button" className="text-primary hover:underline disabled:text-muted disabled:no-underline" disabled={cooldown > 0 || busy} onClick={() => void request()}>
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
