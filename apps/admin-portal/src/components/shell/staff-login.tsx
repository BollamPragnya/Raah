"use client";

import { Eye, EyeOff, KeyRound } from "lucide-react";
import { useState } from "react";
import { Spinner } from "@/components/ui/kit";
import { readStaffEmail, staffCodeError, staffEmailError, staffPasswordError } from "@/lib/staff-login-validation";
import { tabFetch } from "@/lib/tab-fetch";

interface StaffLoginProps {
  next: string;
}

export function StaffLogin({ next }: StaffLoginProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [totp, setTotp] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string; totp?: string }>({});

  async function submit() {
    const cleanEmail = email.trim();
    const errors = {
      email: staffEmailError(cleanEmail),
      password: staffPasswordError(password),
      totp: needsCode ? staffCodeError(totp) : undefined,
    };
    setEmail(cleanEmail);
    setFieldErrors(errors);
    if (errors.email || errors.password || errors.totp) return;

    setBusy(true);
    setError(undefined);

    const res = await tabFetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: cleanEmail, password, totp: totp || undefined }),
    });

    if (res.ok) {
      window.location.assign(next);
      return;
    }

    const p = (await res.json().catch(() => ({}))) as { code?: string; title?: string; detail?: string };
    setBusy(false);

    if (p.code === "AUTH_2FA_REQUIRED") {
      setNeedsCode(true);
      return;
    }
    if (p.code === "AUTH_ACCOUNT_SUSPENDED") {
      setError("Your account has been suspended. Please contact your system administrator.");
      return;
    }
    if (p.code === "AUTH_ACCOUNT_DELETED") {
      setError("This account has been deactivated.");
      return;
    }
    setError(p.code === "AUTH_CREDENTIALS_INVALID" ? "Invalid email or password." : p.detail || p.title || "Could not sign in.");
  }

  return (
    <div className="flex h-full flex-col justify-center p-8 sm:p-12 xl:p-14 text-slate-900">
      <div className="mx-auto w-full max-w-sm sm:max-w-md my-auto space-y-6">
        {/* Header - Reflecting Raah's complete travel ecosystem */}
        <header className="space-y-1.5 text-left">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
            Operations Console
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Sign in to Raah
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-normal leading-relaxed">
            Manage flights, holiday packages, cruises, hotels, bookings, and customer journeys from one unified console.
          </p>
        </header>

        {/* Clean Authentication Form (No demo suggestions, pure typing) */}
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {/* Work Email Field */}
          <div className="space-y-1.5 text-left">
            <div className="flex items-center justify-between">
              <label htmlFor="staff-email" className="block text-xs font-semibold text-slate-700">
                Work Email <span className="text-danger text-rose-500">*</span>
              </label>
              {fieldErrors.email && (
                <span className="text-[11px] font-semibold text-rose-600">{fieldErrors.email}</span>
              )}
            </div>
            <input
              id="staff-email"
              type="email"
              required
              autoFocus
              autoComplete="username"
              maxLength={254}
              placeholder="you@anytymfly.com"
              value={email}
              onChange={(e) => {
                const typing = /^(?:insertText|insertCompositionText|delete)/u.test((e.nativeEvent as InputEvent).inputType ?? "");
                const nextVal = readStaffEmail(e.target.value, email, typing, fieldErrors.email);
                setEmail(nextVal.value);
                setError(undefined);
                setFieldErrors((current) => ({ ...current, email: nextVal.error }));
              }}
              onBlur={() => {
                setEmail(email.trim());
                setFieldErrors((current) => ({ ...current, email: staffEmailError(email) }));
              }}
              aria-invalid={!!fieldErrors.email}
              disabled={needsCode}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#0c1f54] focus:ring-3 focus:ring-[#0c1f54]/10 focus:outline-hidden transition shadow-2xs"
            />
          </div>

          {/* Password Field */}
          <div className="space-y-1.5 text-left">
            <div className="flex items-center justify-between">
              <label htmlFor="staff-password" className="block text-xs font-semibold text-slate-700">
                Password <span className="text-danger text-rose-500">*</span>
              </label>
              {fieldErrors.password && (
                <span className="text-[11px] font-semibold text-rose-600">{fieldErrors.password}</span>
              )}
            </div>
            <div className="relative">
              <input
                id="staff-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(undefined);
                  setFieldErrors((current) => ({ ...current, password: undefined }));
                }}
                aria-invalid={!!fieldErrors.password}
                disabled={needsCode}
                className="w-full h-11 pl-3.5 pr-10 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#0c1f54] focus:ring-3 focus:ring-[#0c1f54]/10 focus:outline-hidden transition shadow-2xs"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded transition cursor-pointer"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          {/* 2FA Code if required */}
          {needsCode && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 shadow-inner-sm">
              <label htmlFor="staff-totp" className="block text-center text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                Enter 6-Digit Authenticator Code
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400" aria-hidden />
                <input
                  id="staff-totp"
                  aria-label="Authenticator code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={totp}
                  onChange={(e) => {
                    setTotp(e.target.value.replace(/\D/g, ""));
                    setFieldErrors((current) => ({ ...current, totp: undefined }));
                  }}
                  aria-invalid={!!fieldErrors.totp}
                  className="w-full pl-9 pr-3 h-10 rounded-lg border border-slate-200 bg-white text-slate-900 text-center font-mono text-base tracking-[0.35em] font-bold focus:border-[#0c1f54] focus:outline-hidden"
                />
              </div>
              {fieldErrors.totp && (
                <span className="block mt-1 text-center text-xs font-semibold text-rose-600">{fieldErrors.totp}</span>
              )}
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {/* Sign In Button */}
          <button
            type="submit"
            disabled={busy}
            className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0c1f54] hover:bg-[#12286b] text-sm font-bold text-white shadow-md shadow-[#0c1f54]/25 transition-all active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0c1f54] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none mt-2"
          >
            {busy ? <Spinner className="size-4" /> : null}
            <span>{needsCode ? "Verify and sign in" : "Sign in"}</span>
          </button>
        </form>

        {/* Clean, quiet compliance disclaimer */}
        <p className="text-[11px] text-slate-400 text-center pt-4">
          Raah Travel Operations · Enterprise Access Only
        </p>
      </div>
    </div>
  );
}
