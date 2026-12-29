"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { StayLoader } from "@/components/common/stay-loader";
import { cleanRefineSearch, REFINE_SEARCH_SYMBOLS_ERROR, refineSearchError, sanitiseRefineSearchInput, wholeRupeeError } from "@/components/common/travel-form-validation";

/** Long enough that typing "3 Days" does not flash an error at the "3". */
const TYPING_PAUSE_MS = 800;

/** Keep the current stay listing on screen while server-side filters fetch its replacement. */
export function SearchFilterForm({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<{ q?: string; maxPrice?: string }>({});
  const typingPause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(typingPause.current), []);
  return (
    <>
      <form action="/search" className="space-y-4" role="search" noValidate onInput={(event) => {
        const field = event.target;
        if (!(field instanceof HTMLInputElement)) return;
        if (field.name === "q") {
          const typed = field.value;
          field.value = sanitiseRefineSearchInput(typed);
          clearTimeout(typingPause.current);
          const pasted = (event.nativeEvent as InputEvent).inputType === "insertFromPaste";
          // Blocked symbols leave nothing to look at, so say why straight away.
          const q = typed.trim() && !field.value.trim() ? REFINE_SEARCH_SYMBOLS_ERROR : pasted ? refineSearchError(field.value) : undefined;
          setErrors((current) => ({ ...current, q }));
          if (!q && !pasted) typingPause.current = setTimeout(() => setErrors((current) => ({ ...current, q: refineSearchError(field.value) })), TYPING_PAUSE_MS);
        }
        if (field.name === "maxPrice") {
          field.value = field.value.replace(/\D/gu, "");
          setErrors((current) => ({ ...current, maxPrice: undefined }));
        }
      }} onSubmit={(event) => {
        clearTimeout(typingPause.current);
        const search = event.currentTarget.elements.namedItem("q");
        if (search instanceof HTMLInputElement && !refineSearchError(search.value)) search.value = cleanRefineSearch(search.value);
        const data = new FormData(event.currentTarget);
        const nextErrors = { q: refineSearchError(String(data.get("q") ?? "")), maxPrice: wholeRupeeError(String(data.get("maxPrice") ?? ""), "Maximum price") };
        setErrors(nextErrors);
        if (Object.values(nextErrors).some(Boolean)) {
          event.preventDefault();
          return;
        }
        if (data.get("type") !== "stay") return;
        event.preventDefault();
        const query = new URLSearchParams();
        data.forEach((value, key) => {
          if (typeof value === "string") query.append(key, value);
        });
        startTransition(() => router.push(`/search?${query.toString()}`, { scroll: false }));
      }}>
        {children}
        {(errors.q || errors.maxPrice) && <p className="text-xs text-danger" role="alert">{errors.q ?? errors.maxPrice}</p>}
      </form>
      <StayLoader fullScreen active={pending} />
    </>
  );
}
