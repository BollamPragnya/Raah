import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PackagePresentation } from '@/components/common/package-presentation';
import { serviceChargePercent } from "@/lib/service-charge";
import { getCommerce } from '@/lib/commerce-server';
import { publicGet } from '@/lib/public-api';
import type { PackageDetail } from '@/types/api';
import { withDevIndiaPackageImage } from '@/lib/dev-india-package-images';

export async function generateMetadata({ params }: PageProps<'/packages/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const p = await publicGet<PackageDetail>(`packages/${slug}`, 300);
  return { title: p?.title ?? 'Package', description: p?.summary ?? undefined };
}
export default async function PackagePage({ params }: PageProps<'/packages/[slug]'>) {
  const { slug } = await params;
  const packageDetail = await publicGet<PackageDetail>(`packages/${slug}`, 300);
  if (!packageDetail) notFound();
  const p = withDevIndiaPackageImage(packageDetail);
  return <PackagePresentation p={p} commerce={await getCommerce()} serviceChargePercent={await serviceChargePercent("PACKAGE", p.id, p.destination?.id)} />;
}
