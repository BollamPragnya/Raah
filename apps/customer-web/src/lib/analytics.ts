"use client";
/**
 * Consent-gated analytics. Nothing is sent until the visitor has agreed; the API enforces
 * the same rule, so this is a courtesy (no wasted requests) rather than the only guard.
 */
import { useSyncExternalStore } from "react";

export interface Consent {
  analytics: boolean;
  ads: boolean;
  decided: boolean;
}

const CONSENT_KEY = "af_consent";
const ANON_KEY = "af_anon";
const ATTR_KEY = "af_attr";

const safe = <T,>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback; // storage can be unavailable (private mode, blocked cookies)
  }
};

const UNDECIDED: Consent = { analytics: false, ads: false, decided: false };
/** What the server renders: nothing to ask, so the banner never flashes for people who already chose. */
const SERVER_SNAPSHOT: Consent = { analytics: false, ads: false, decided: true };

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached: Consent = UNDECIDED;

/** A stable object per stored value (useSyncExternalStore compares snapshots by identity). */
function snapshot(): Consent {
  const raw = safe(() => localStorage.getItem(CONSENT_KEY), null);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = raw ? safe(() => ({ ...UNDECIDED, ...(JSON.parse(raw) as Partial<Consent>) }), UNDECIDED) : UNDECIDED;
  }
  return cached;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === CONSENT_KEY && cb(); // another tab changed it
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export const getConsent = (): Consent => (typeof window === "undefined" ? SERVER_SNAPSHOT : snapshot());

export function setConsent(c: Omit<Consent, "decided">): Consent {
  const value: Consent = { ...c, decided: true };
  safe(() => localStorage.setItem(CONSENT_KEY, JSON.stringify(value)), undefined);
  listeners.forEach((l) => l());
  return snapshot();
}

/** Current consent; re-renders when it changes. */
export const useConsent = (): Consent => useSyncExternalStore(subscribe, snapshot, () => SERVER_SNAPSHOT);

/** A random id for this browser. It is created only after analytics consent. */
function anonId(): string {
  return safe(() => {
    let id = localStorage.getItem(ANON_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(ANON_KEY, id);
    }
    return id;
  }, "anonymous");
}

/** First-touch campaign parameters, kept for the session so a later purchase can be attributed. */
function attribution(): Record<string, string> | undefined {
  return safe(() => {
    const stored = sessionStorage.getItem(ATTR_KEY);
    if (stored) return JSON.parse(stored) as Record<string, string>;
    const p = new URLSearchParams(window.location.search);
    const out: Record<string, string> = {};
    for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"]) {
      const v = p.get(k);
      if (v) out[k] = v.slice(0, 200);
    }
    if (Object.keys(out).length === 0) return undefined;
    sessionStorage.setItem(ATTR_KEY, JSON.stringify(out));
    return out;
  }, undefined);
}

interface QueuedEvent {
  name: string;
  props?: Record<string, string | number | boolean>;
  ts: string;
}

const queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

async function flush(): Promise<void> {
  timer = undefined;
  const events = queue.splice(0, 50);
  if (events.length === 0) return;
  const consent = getConsent();
  if (!consent.analytics) return;
  try {
    await fetch("/api/bff/analytics/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ anonId: anonId(), events, consent: { analytics: consent.analytics, ads: consent.ads }, attribution: attribution() }),
      keepalive: true,
    });
  } catch {
    // Analytics must never break the page.
  }
  if (queue.length) timer = setTimeout(flush, 1000);
}

export function track(name: string, props?: QueuedEvent["props"]): void {
  if (typeof window === "undefined" || !getConsent().analytics) return;
  queue.push({ name, props, ts: new Date().toISOString() });
  timer ??= setTimeout(flush, 800);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => void flush());
}
