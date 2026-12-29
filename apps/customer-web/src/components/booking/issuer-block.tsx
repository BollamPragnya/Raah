import { Phone } from "lucide-react";
import type { Issuer } from "@/types/api";

/**
 * Who the customer actually bought from. The same block is printed at the top of every invoice and voucher; a
 * booking page that never names the company, its address or its GSTIN reads like a form rather than a business.
 */
export function IssuerBlock({ issuer, bookingRef }: { issuer: Issuer; bookingRef: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-2/40 p-4 text-sm">
      <p className="font-semibold">{issuer.name}</p>
      <p className="mt-0.5 leading-6 text-muted">{issuer.address}</p>
      <p className="mt-0.5 text-muted">GSTIN {issuer.gstin}</p>
      <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <Phone className="size-4 text-primary" aria-hidden />
        <a href={`tel:${issuer.phone.replace(/\s/g, "")}`} className="font-semibold text-primary-ink hover:underline">
          {issuer.phone}
        </a>
        <span className="text-muted">· quote booking {bookingRef}</span>
      </p>
    </div>
  );
}
