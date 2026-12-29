import type { Tone } from "@/components/ui/kit";

export const LEAD_TONE: Record<string, Tone> = { NEW: "warning", ASSIGNED: "info", CONTACTED: "info", FOLLOW_UP: "warning", INTERESTED: "info", QUOTATION_SENT: "info", CONVERTED: "success", LOST: "danger", CLOSED: "neutral" };
export const LEAD_SOURCES = ["WALK_IN", "PHONE", "WHATSAPP", "WEBSITE", "REFERRAL", "SOCIAL", "OTHER"];
export const LEAD_SERVICES = ["HOLIDAY", "FLIGHT", "HOTEL", "CRUISE", "EXPERIENCE", "CAB", "VISA", "INSURANCE", "OTHER"];
export const BOOKING_TONE: Record<string, Tone> = { DRAFT: "neutral", HELD: "warning", PAYMENT_PENDING: "warning", CONFIRMED: "success", FULFILLED: "success", COMPLETED: "success", EXPIRED: "neutral", CANCELLED: "danger", REFUNDED: "danger" };
