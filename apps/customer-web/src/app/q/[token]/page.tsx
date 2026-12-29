import type { Metadata } from "next";
import { SharedQuote } from "@/components/common/shared-quote";

export const metadata: Metadata = { title: "Your quote", robots: { index: false } };

export default async function QuotePage({ params }: PageProps<"/q/[token]">) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-xl py-4">
      <SharedQuote token={token} />
    </div>
  );
}
