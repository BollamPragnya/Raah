import type { Metadata } from "next";
import { Support } from "@/components/common/support";

export const metadata: Metadata = { title: "Help centre" };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ booking?: string }> }) {
  const { booking } = await searchParams;
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Help centre</h1>
      <Support bookingRef={booking} />
    </div>
  );
}
