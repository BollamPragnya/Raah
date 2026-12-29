"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface CurrencyInfo {
  currency: string;
  country?: string;
  source: "selected" | "account" | "ip" | "language" | "default";
  supported: string[];
  /** Foreign units per 1 INR, margin included. */
  rates: Record<string, number>;
}

const KEY = "anytymfly.currency";

const stored = (): string | undefined => {
  try {
    return localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
};

/** The currency to show this visitor (guest or signed in) and a setter for the switcher. */
export function useCurrency() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["currency"],
    queryFn: () => api<CurrencyInfo>("currency/detect", { query: { selected: stored() } }),
    staleTime: 10 * 60_000,
  });
  const choose = (currency: string) => {
    try {
      localStorage.setItem(KEY, currency);
    } catch {
      // Private mode: the pick just won't survive a reload.
    }
    qc.setQueryData<CurrencyInfo>(["currency"], (old) => (old ? { ...old, currency, source: "selected" } : old));
  };
  return { info: query.data, currency: query.data?.currency ?? "INR", choose };
}
