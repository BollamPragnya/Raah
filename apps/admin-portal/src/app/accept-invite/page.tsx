import type { Metadata } from "next";
import { AcceptInvite } from "@/components/business/accept-invite";
import { AuthSplit } from "@/components/business/auth-split";

export const metadata: Metadata = { title: "Accept invitation", robots: { index: false } };

export default async function AcceptInvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthSplit heading={<>Welcome to<br />Raah</>} blurb="Set up your account and start managing your travel business on the Raah Operations Console.">
      <AcceptInvite token={token ?? ""} />
    </AuthSplit>
  );
}
