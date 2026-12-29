import type { Metadata } from "next";
import { AuthSplit } from "@/components/business/auth-split";
import { TenantLogin } from "@/components/business/tenant-login";

export const metadata: Metadata = { title: "Business sign in" };

export default async function BusinessLoginPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email } = await searchParams;
  const initial = email && email.length <= 200 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : "";
  return (
    <AuthSplit heading={<>Welcome<br />back</>} blurb="Sign in to manage your bookings, leads and team on the Raah Operations Console.">
      <TenantLogin initialEmail={initial} justJoined={Boolean(initial)} />
    </AuthSplit>
  );
}
