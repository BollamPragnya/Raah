import type { Metadata } from "next";
import { Trips } from "@/components/common/trips";

export const metadata: Metadata = { title: "My reservations" };

export default function BookingsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">My reservations</h1>
      <Trips />
    </div>
  );
}
