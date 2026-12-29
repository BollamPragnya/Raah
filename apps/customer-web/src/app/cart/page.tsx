import { redirect } from "next/navigation";

/** One trip is checked out at a time, so the cart and checkout are the same page. */
export default function CartPage() {
  redirect("/checkout");
}
