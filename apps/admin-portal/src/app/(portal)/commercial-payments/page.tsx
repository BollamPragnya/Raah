import { redirect } from "next/navigation";

export default function CommercialPaymentsRedirect() {
  redirect("/billing?tab=payments");
}
