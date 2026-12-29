import { publicGet } from "./public-api";

/**
 * The percentage we add on top of the listed price, so the product page can say so before checkout.
 * Every compulsory charge is named up front rather than appearing only on the payment screen.
 * Returns 0 when no markup rule applies or the call fails: better to say nothing than to state a wrong rate.
 */
export async function serviceChargePercent(productType: string, productId: string, destinationId?: string): Promise<number> {
  const q = new URLSearchParams({ productType, productId });
  if (destinationId) q.set("destinationId", destinationId);
  const fee = await publicGet<{ percent: number }>(`pricing/service-charge?${q}`, 300);
  return fee?.percent ?? 0;
}
