import type { Metadata } from "next";
import { Account } from "@/components/common/account";

export const metadata: Metadata = { title: "Profile & settings" };

export default function AccountPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-3xl font-bold">Profile & settings</h1>
      <Account />
    </div>
  );
}
