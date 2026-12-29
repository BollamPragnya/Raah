import { TenantShell } from "@/components/business/tenant-shell";

export default function BusinessLayout({ children }: { children: React.ReactNode }) {
  return <TenantShell>{children}</TenantShell>;
}
