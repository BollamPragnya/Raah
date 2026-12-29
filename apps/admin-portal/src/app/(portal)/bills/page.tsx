import { redirect } from "next/navigation";

export default function BillsRedirect() {
  redirect("/billing?tab=invoices");
}
