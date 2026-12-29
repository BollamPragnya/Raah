import type { Metadata } from "next";
import { MyRequests } from "@/components/account/my-requests";

export const metadata: Metadata = { title: "Trip enquiries" };

export default function MyRequestsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Trip enquiries</h1>
        <p className="mt-1 text-muted">Every trip you have asked us about. Each one has its own reference to quote when we call.</p>
      </div>
      <MyRequests />
    </div>
  );
}
