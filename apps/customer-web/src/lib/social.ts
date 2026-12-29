export type SocialProvider = "google" | "apple";

export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
export const APPLE_CLIENT_ID = process.env.NEXT_PUBLIC_APPLE_CLIENT_ID ?? "";

/** Random one-time value the provider echoes into the ID token, so a captured token cannot be replayed. */
export function newNonce(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Which providers have a client id configured for this build. */
export const enabledProviders = (ids: { google?: string; apple?: string } = { google: GOOGLE_CLIENT_ID, apple: APPLE_CLIENT_ID }): SocialProvider[] => {
  const out: SocialProvider[] = [];
  if (ids.google) out.push("google");
  if (ids.apple) out.push("apple");
  return out;
};

/** Loads a provider's browser SDK once. */
const loading = new Map<string, Promise<void>>();
export function loadScript(src: string): Promise<void> {
  const cached = loading.get(src);
  if (cached) return cached;
  const p = new Promise<void>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      loading.delete(src);
      reject(new Error("Could not load the sign-in script"));
    };
    document.head.appendChild(el);
  });
  loading.set(src, p);
  return p;
}
