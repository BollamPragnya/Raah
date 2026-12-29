import { rupees } from "@/lib/format";

/** Phones show the itinerary first, so keep the price and a way to the date picker in reach. */
export function MobileBookBar({ fromPaise }: { fromPaise?: number }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 px-4 py-3 shadow-[0_-8px_24px_-12px_rgb(15_34_51/0.25)] backdrop-blur lg:hidden">
      <a href="#book" className="flex items-center justify-between rounded-xl bg-accent px-5 py-3 font-semibold text-white shadow-[0_8px_18px_-8px_rgb(217_63_46/0.7)]">
        {fromPaise != null && <span className="leading-tight">
          <span className="block text-[11px] font-medium uppercase tracking-wide">From</span>
          <span className="text-lg font-extrabold">{rupees(fromPaise)}</span>
        </span>}
        <span className="mx-auto">Choose dates and book</span>
      </a>
    </div>
  );
}
