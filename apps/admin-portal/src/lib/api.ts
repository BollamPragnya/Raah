import { tabFetch } from "@/lib/tab-fetch";
import { activeTenantId } from "@/lib/tenant";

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

const newKey = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

export interface ReqOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Mutations the API protects with Idempotency-Key. A key is generated unless one is passed. */
  idempotent?: boolean | string;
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
  // Only set inside the franchise / white-label area, where the person picked a business in the switcher.
  const tenant = activeTenantId();
  if (tenant) headers["x-tenant-id"] = tenant;
  const res = await tabFetch(`/api/bff/${path.replace(/^\//, "")}${qs(opts.query)}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    credentials: "same-origin",
  });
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

/** Friendly text for an error; never leaks stack traces. */
export const errorText = (e: unknown): string => (e instanceof ApiError ? e.problem.detail || e.problem.title : "Something went wrong. Please try again.");

/** Downloads a file the API streams to the signed-in person (no link is ever created). */
export async function downloadFile(path: string, fallbackName = "document.pdf"): Promise<void> {
  const headers: Record<string, string> = {};
  const tenant = activeTenantId();
  if (tenant) headers["x-tenant-id"] = tenant;
  const res = await tabFetch(`/api/bff/${path.replace(/^\//, "")}`, { headers, credentials: "same-origin" });
  if (!res.ok) {
    const data = safeJson(await res.text()) as Problem | undefined;
    throw new ApiError(res.status, { ...(data ?? { title: res.statusText || "Download failed" }), status: res.status });
  }
  const name = /filename="?([^";]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A chosen file as base64, for the JSON upload endpoints. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Could not read the file"));
    r.readAsDataURL(file);
  });
}
