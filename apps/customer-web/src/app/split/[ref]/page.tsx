import type { Metadata } from "next";
import { SplitPay } from "@/components/common/split-pay";

export const metadata: Metadata = { title: "Split the payment" };

export default async function SplitPage({ params }: PageProps<"/split/[ref]">) {
  const { ref } = await params;
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-4">
      <h1 className="text-3xl font-bold">Split the payment</h1>
      <SplitPay bookingRef={ref} />
    </div>
  );
}
