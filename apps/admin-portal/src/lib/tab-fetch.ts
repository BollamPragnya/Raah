/**
 * Each browser tab signs in on its own. The id lives in sessionStorage (one per tab, survives reloads) and goes out as
 * x-tab-id so the server picks this tab's cookies. Falls back to an in-memory id when storage is blocked.
 */
const KEY = "admin-tab-id";
let memo: string | undefined;

export function tabId(): string {
  if (memo) return memo;
  try {
    memo = sessionStorage.getItem(KEY) ?? undefined;
  } catch {
    /* storage blocked: the id lasts until reload */
  }
  if (!memo) {
    memo = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    try {
      sessionStorage.setItem(KEY, memo);
    } catch {
      /* see above */
    }
  }
  return memo;
}

/** fetch for same-origin /api/* calls: adds this tab's id. */
export function tabFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("x-tab-id", tabId());
  return fetch(input, { ...init, headers });
}
