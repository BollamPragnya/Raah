"use client";
import { ArrowRight, CheckCircle2, KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Alert, Field, Input, Spinner } from "@/components/ui/kit";
import { PasswordInput } from "@/components/ui/password-input";
import { tabFetch } from "@/lib/tab-fetch";

export function TenantLogin({ initialEmail = "", justJoined = false }: { initialEmail?: string; justJoined?: boolean }) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function submit() {
    setBusy(true);
    setError(undefined);
    const res = await tabFetch("/api/auth/tenant-login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, totp: totp || undefined }) });
    if (res.ok) {
      window.location.assign("/business");
      return;
    }
    const p = (await res.json().catch(() => ({}))) as { code?: string; title?: string; detail?: string };
    setBusy(false);
    if (p.code === "AUTH_2FA_REQUIRED") return setNeedsCode(true);
    setError(p.code === "AUTH_CREDENTIALS_INVALID" ? "That email and password do not match." : p.detail || p.title || "Could not sign in.");
  }

  return (
    <div className="flex h-full flex-col justify-center p-6 sm:p-10 lg:py-16">
      <div className="mx-auto w-full max-w-md space-y-7">
        <header className="space-y-4 text-center">
          <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-[var(--invite-soft)] text-[var(--invite)]"><KeyRound className="size-8" aria-hidden /></span>
          <div>
            <h1 className="text-[30px] font-extrabold leading-tight tracking-tight">Welcome back</h1>
            <p className="mt-1 text-[15px] text-muted">Sign in to your business account.</p>
          </div>
        </header>

        {justJoined && (
          <div role="status" className="flex items-start gap-3 rounded-2xl border border-success/25 bg-success-soft p-3.5 text-sm text-success">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden />
            <p>Your account is ready. Sign in with the email below and the password you just chose.</p>
          </div>
        )}

        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <Field label="Email">
            <span className="relative block"><Mail className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" aria-hidden /><Input type="email" required autoFocus autoComplete="username" placeholder="you@company.com" className="pl-11" value={email} onChange={(e) => setEmail(e.target.value)} disabled={needsCode} /></span>
          </Field>
          <Field label="Password">
            <span className="relative block"><Lock className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-[18px] -translate-y-1/2 text-muted" aria-hidden /><PasswordInput required autoComplete="current-password" placeholder="Enter password" className="pl-11" value={password} onChange={(e) => setPassword(e.target.value)} disabled={needsCode} /></span>
          </Field>
          {needsCode && (
            <Field label="Authenticator code" hint="Enter the 6-digit code from your authenticator app.">
              <Input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ""))} className="text-center text-lg tracking-[0.5em]" />
            </Field>
          )}
          {error && <Alert>{error}</Alert>}
          <button type="submit" disabled={busy} className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[var(--invite)] to-[var(--invite-dark)] text-base font-bold text-white shadow-[0_10px_24px_-10px_var(--invite)] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--invite)] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none">
            {busy ? <Spinner /> : null}
            {needsCode ? "Verify and sign in" : "Sign in"}{!busy && <ArrowRight className="size-5" aria-hidden />}
          </button>
        </form>

        <div className="space-y-3 border-t border-border pt-5 text-center">
          <p className="text-sm text-muted">For franchise, white-label and lead-based partners. Raah staff sign in <a className="font-semibold text-[var(--invite)] hover:underline" href="/login">here</a>.</p>
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted"><ShieldCheck className="size-4 shrink-0" aria-hidden />Your details are encrypted and only used for your Raah account.</p>
        </div>
      </div>
    </div>
  );
}
