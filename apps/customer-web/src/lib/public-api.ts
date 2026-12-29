import "server-only";
import { API_URL } from "./server-auth";

const TRANSIENT_ERRORS = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "UND_ERR_SOCKET"]);

function connectionCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  return (error.cause as { code?: string } | undefined)?.code;
}

/** Server-side public reads. Production caches briefly; dev always reads the local API. */
export async function publicGet<T>(path: string, revalidate = 120): Promise<T | null> {
  const url = `${API_URL}/${path.replace(/^\//, "")}`;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url, {
          // Dev's persistent fetch cache can revalidate in the background, where
          // a connection reset bypasses this catch and Next prints a bare error.
          ...(process.env.NODE_ENV === "development" ? { cache: "no-store" as const } : { next: { revalidate } }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`${path} -> ${res.status}`);
        return (await res.json()) as T;
      } catch (error) {
        // Only public GETs are retried, including a reset while reading the body.
        if (attempt === 0 && TRANSIENT_ERRORS.has(connectionCode(error) ?? "")) continue;
        throw error;
      }
    }
  } catch (e) {
    // The API being down must not take the whole storefront with it.
    console.error("publicGet failed", url, connectionCode(e) ?? (e as Error).message);
    return null;
  }
}
