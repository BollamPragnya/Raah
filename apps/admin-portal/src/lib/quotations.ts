import type { Tone } from "@/components/ui/kit";

export interface Pricing {
  supplierBasePaise: number;
  anytymflyMarkupPaise: number;
  partnerPricePaise: number;
  partnerMarkupPaise: number;
  discountPaise: number;
  customerPricePaise: number;
  taxPaise: number;
  gstBps: number;
  yourMarginPaise?: number;
}

export interface Quotation {
  id: string;
  number: string;
  status: "DRAFT" | "SENT" | "EXPIRED" | "CONVERTED" | "CANCELLED";
  customerId: string | null;
  leadId: string | null;
  productType: string;
  productId: string;
  title: string;
  adults: number;
  children: number;
  travelFrom: string;
  travelTo: string | null;
  international: boolean;
  pricing: Pricing;
  validUntil: string | null;
  sentAt: string | null;
  bookingId: string | null;
  notes: string | null;
  createdAt: string;
  customerName?: string | null;
  customer?: { id: string; name: string; phone: string | null } | null;
}

export const QUOTE_TONE: Record<Quotation["status"], Tone> = { DRAFT: "neutral", SENT: "info", EXPIRED: "warning", CONVERTED: "success", CANCELLED: "danger" };
