/** Browser-side API client. Calls the same-origin BFF, which holds the tokens. */
export interface Problem {
  title: string;
  status: number;
  code?: string;
  detail?: string;
  errors?: unknown;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem,
  ) {
    super(problem.detail || problem.title);
  }
  get code(): string | undefined {
    return this.problem.code;
  }
}

/** Supplier searches fan out to several vendors; past this the user gets a retry instead of a spinner. */
export const SEARCH_TIMEOUT_MS = 45_000;

const newKey =(): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

export interface ReqOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Mutations the API protects with Idempotency-Key. A key is generated unless one is passed. */
  idempotent?: boolean | string;
  /** Give up after this many ms and throw a 504 ApiError, so a hung request cannot leave a loader spinning forever. */
  timeoutMs?: number;
  /** Aborts the request, e.g. react-query's signal so a superseded search is cancelled. */
  signal?: AbortSignal;
}

/** Aborts when any of the given signals does (AbortSignal.any is missing on older Safari). */
function anySignal(signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
  const live = signals.filter((s): s is AbortSignal => !!s);
  if (live.length <= 1) return live[0];
  const ctl = new AbortController();
  for (const s of live) {
    if (s.aborted) {
      ctl.abort(s.reason);
      break;
    }
    s.addEventListener("abort", () => ctl.abort(s.reason), { once: true });
  }
  return ctl.signal;
}

export function qs(query?: ReqOptions["query"]): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

const safeJson = (t: string): unknown => {
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
};

export async function api<T = unknown>(path: string, opts: ReqOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.idempotent) headers["idempotency-key"] = typeof opts.idempotent === "string" ? opts.idempotent : newKey();
  let res: Response;
  try {
    res = await fetch(`/api/bff/${path.replace(/^\//, "")}${qs(opts.query)}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: "same-origin",
      signal: anySignal([opts.signal, opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined]),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new ApiError(504, { title: "Request timed out", status: 504, detail: "This is taking too long. Please try again." });
    }
    throw err;
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  // An empty 200 means "no value" (e.g. no pending booking); react-query rejects undefined, so hand back null.
  if (res.ok && !text) return null as T;
  const data = text ? safeJson(text) : undefined;
  if (!res.ok) {
    const problem = (data as Problem | undefined) ?? { title: res.statusText || "Request failed", status: res.status };
    throw new ApiError(res.status, { ...problem, status: res.status });
  }
  return data as T;
}

/** Sends a file as the raw request body (the API reads Content-Type to know what it is). Used for photos and reels. */
export async function apiUpload<T = unknown>(path: string, file: File, query?: ReqOptions["query"]): Promise<T> {
  const res = await fetch(`/api/bff/${path.replace(/^\//, "")}${qs(query)}`, { method: "POST", headers: { "content-type": file.type }, body: file, credentials: "same-origin" });
  const text = await res.text();
  const data = text ? safeJson(text) : undefined;
  if (!res.ok) {
    const problem = (data as Problem | undefined) ?? { title: res.statusText || "Upload failed", status: res.status };
    throw new ApiError(res.status, { ...problem, status: res.status });
  }
  return data as T;
}

/** Friendly text for an error; never leaks stack traces. */
export const errorText = (e: unknown): string => (e instanceof ApiError ? e.problem.detail || e.problem.title : "Something went wrong. Please try again.");
