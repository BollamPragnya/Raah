import { GatewayError } from '../domain/gateway';

export interface JsonRequest {
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
}

/**
 * Small fetch wrapper: JSON in/out, classifies failures. 5xx/429/network are
 * retryable (the resilient caller retries them); 4xx are the gateway telling
 * us the request is wrong and must not be repeated.
 */
export async function jsonRequest<T>(req: JsonRequest): Promise<T> {
  let res: Response;
  try {
    res = await fetch(req.url, {
      method: req.method,
      headers: { 'content-type': 'application/json', accept: 'application/json', ...req.headers },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
      signal: req.signal,
    });
  } catch (err) {
    throw new GatewayError(`network error: ${(err as Error).message}`, true);
  }
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    const detail = (parsed as { error?: { description?: string }; message?: string })?.error?.description ?? (parsed as { message?: string })?.message ?? text.slice(0, 200);
    throw new GatewayError(`gateway ${res.status}: ${detail}`, res.status >= 500 || res.status === 429, res.status);
  }
  return parsed as T;
}

export const paiseToRupees = (paise: number): string => `${Math.trunc(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
export const rupeesToPaise = (rupees: number | string): number => Math.round(Number(rupees) * 100);
