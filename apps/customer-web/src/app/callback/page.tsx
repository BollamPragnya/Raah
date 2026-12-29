import type { Metadata } from "next";
import { CallbackForm, type CallbackProduct } from "@/components/common/callback-form";

export const metadata: Metadata = { title: "Design my trip" };

/** Link `type` words (as product pages send them) to the request's product type. */
const TYPES: Record<string, CallbackProduct["type"]> = { stay: "STAY", hotel: "STAY", cruise: "CRUISE", package: "PACKAGE", experience: "EXPERIENCE", trek: "EXPERIENCE", destination: "DESTINATION" };

export default async function CallbackPage({ searchParams }: { searchParams: Promise<{ interest?: string; source?: string; type?: string; id?: string; url?: string }> }) {
  const { interest, source, type, id, url } = await searchParams;
  const productType = type ? TYPES[type] : undefined;
  // Only paths on this site: never echo an outside link back into the CRM.
  const productUrl = url && /^\/[^/\\]/.test(url) ? url.slice(0, 500) : undefined;
  const product: CallbackProduct | undefined = productType ? { type: productType, id: id?.slice(0, 200), title: interest?.slice(0, 200), url: productUrl } : undefined;
  return (
    <div className="planner-layout">
      <div>
        <h1 className="text-3xl font-bold">Design my trip</h1>
        <p className="mt-1 text-muted">Share your dates, favourite places and travel plans. A trip planner will call you to discuss the options.</p>
      </div>
      <CallbackForm interest={interest} source={source === "ZERO_RESULT" ? "ZERO_RESULT" : "CALLBACK"} product={product} />
    </div>
  );
}
