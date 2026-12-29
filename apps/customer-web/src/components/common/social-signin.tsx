"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button } from "@/components/ui/kit";
import { APPLE_CLIENT_ID, enabledProviders, GOOGLE_CLIENT_ID, loadScript, newNonce, type SocialProvider } from "@/lib/social";

/* Minimal shapes of the two browser SDKs; only what is used here. */
interface GoogleId {
  initialize(c: { client_id: string; nonce: string; callback: (r: { credential?: string }) => void; use_fedcm_for_prompt?: boolean }): void;
  prompt(notify?: (n: { isNotDisplayed(): boolean; isSkippedMoment(): boolean }) => void): void;
}
interface AppleAuth {
  init(c: { clientId: string; scope: string; redirectURI: string; nonce: string; usePopup: boolean }): void;
  signIn(): Promise<{ authorization: { id_token: string }; user?: { name?: { firstName?: string; lastName?: string } } }>;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
    AppleID?: { auth: AppleAuth };
  }
}

const LABEL: Record<SocialProvider, string> = { google: "Continue with Google", apple: "Continue with Apple" };

async function exchange(provider: SocialProvider, idToken: string, nonce: string, country?: string): Promise<string | null> {
  const res = await fetch(`/api/auth/social/${provider}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken, nonce, country }) });
  if (res.ok) return null;
  const p = (await res.json().catch(() => ({}))) as { title?: string; detail?: string };
  return p.detail || p.title || "Sign-in failed";
}

/** Google and Apple buttons. Renders nothing until a client id is configured, so it is safe to place anywhere. */
export function SocialSignIn({ country, onDone, providers = enabledProviders() }: { country?: string; onDone: () => void; providers?: SocialProvider[] }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<SocialProvider>();
  const [error, setError] = useState<string>();
  if (providers.length === 0) return null;

  async function finish(provider: SocialProvider, idToken: string, nonce: string) {
    const err = await exchange(provider, idToken, nonce, country);
    if (err) throw new Error(err);
    await qc.invalidateQueries({ queryKey: ["session"] });
    onDone();
  }

  async function google() {
    await loadScript("https://accounts.google.com/gsi/client");
    const nonce = newNonce();
    await new Promise<void>((resolve, reject) => {
      window.google!.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        nonce,
        callback: (r) => (r.credential ? finish("google", r.credential, nonce).then(resolve, reject) : reject(new Error("Google sign-in was cancelled"))),
      });
      window.google!.accounts.id.prompt((n) => {
        if (n.isNotDisplayed() || n.isSkippedMoment()) reject(new Error("Google sign-in is unavailable in this browser"));
      });
    });
  }

  async function apple() {
    await loadScript("https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js");
    const nonce = newNonce();
    window.AppleID!.auth.init({ clientId: APPLE_CLIENT_ID, scope: "name email", redirectURI: window.location.origin, nonce, usePopup: true });
    const r = await window.AppleID!.auth.signIn();
    await finish("apple", r.authorization.id_token, nonce);
  }

  async function start(provider: SocialProvider) {
    setBusy(provider);
    setError(undefined);
    try {
      await (provider === "google" ? google() : apple());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="space-y-2">
      {providers.map((p) => (
        <Button key={p} type="button" variant="secondary" className="w-full" loading={busy === p} disabled={!!busy} onClick={() => void start(p)}>
          {LABEL[p]}
        </Button>
      ))}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
