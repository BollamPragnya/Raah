import type { Metadata } from "next";
import { BackLink } from "@/components/ui/kit";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Customiser } from "@/components/common/customiser";
import { publicGet } from "@/lib/public-api";
import type { PackageDetail } from "@/types/api";

export const metadata: Metadata = { title: "Customise your trip" };

export default async function CustomisePage({ params }: PageProps<"/packages/[slug]/customise">) {
  const { slug } = await params;
  const p = await publicGet<PackageDetail>(`packages/${slug}`, 300);
  if (!p || !p.customisable) notFound();
  return (
    <div className="holiday-customiser space-y-6">
      <div>
        <BackLink href={`/packages/${slug}`}>{p.title}</BackLink>
        <h1 className="mt-1 text-3xl font-bold">Customise your trip</h1>
        <p className="text-muted">Change hotels, activities and transfers. Review your total at checkout.</p>
      </div>
      <Customiser packageId={p.id} />
    </div>
  );
}
