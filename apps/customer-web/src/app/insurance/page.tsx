import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ServiceEnquiry } from "@/components/common/service-enquiry";
import { getCommerce } from "@/lib/commerce-server";
import { SERVICE_META } from "@/lib/services";

const meta = SERVICE_META["insurance"];

/** Off (a real 404) until there is an IRDAI tie-up: INSURANCE_ENABLED on the API. Checked here so it runs before streaming. */
export async function generateMetadata(): Promise<Metadata> {
  if (!(await getCommerce()).insuranceEnabled) notFound();
  return { title: meta.title, description: meta.blurb };
}

export default async function InsurancePage() {
  if (!(await getCommerce()).insuranceEnabled) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{meta.title}</h1>
        <p className="mt-1 text-muted">{meta.blurb}</p>
      </div>
      <ServiceEnquiry />
    </div>
  );
}
