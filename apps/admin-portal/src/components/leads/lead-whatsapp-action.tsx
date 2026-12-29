"use client";

import { MessageSquare, Send, Check } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";

interface Props {
  leadId: string;
  phone: string;
  customerName?: string | null;
  destination?: string | null;
  travelDates?: string | null;
  travellers?: number | null;
  staffName?: string | null;
  quoteId?: string | null;
  compact?: boolean;
  className?: string;
  onActivityLogged?: () => void;
}

const STOREFRONT = process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "http://localhost:3000";

/** Normalizes Indian / international phone number for WhatsApp wa.me links */
function normalizeForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  // If 10 digits without country code, prefix with India 91
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function LeadWhatsAppAction({
  leadId,
  phone,
  customerName,
  destination,
  travelDates,
  travellers,
  staffName,
  quoteId,
  compact = false,
  className = "",
  onActivityLogged,
}: Props) {
  const [sent, setSent] = useState(false);

  const cleanPhone = normalizeForWhatsApp(phone);
  const name = customerName || "there";
  const dest = destination || "your upcoming trip";
  const advisor = staffName || "Raah Travel Consultant";

  let messageText = `Hi ${name}! 👋 Thank you for connecting with Raah regarding ${dest}.`;
  if (travelDates) {
    messageText += ` I've noted your planned travel dates (${travelDates}${travellers ? ` for ${travellers} travellers` : ""}).`;
  }
  if (quoteId) {
    messageText += `\n\n🌴 Your customized itinerary and quote are ready! You can review the full day-by-day plan and pricing here:\n${STOREFRONT}/quotes/${quoteId}\n\nPlease let me know if you would like any modifications!`;
  } else {
    messageText += `\n\nI'm ${advisor}, your personal trip advisor. Would you prefer a quick 5-min call to discuss options, or shall I share custom itineraries directly here on WhatsApp?`;
  }

  const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageText)}`;

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    // Open WhatsApp in new tab
    window.open(waUrl, "_blank", "noopener,noreferrer");

    // Automatically record activity in CRM
    try {
      await api(`ops/leads/${leadId}/activities`, {
        method: "POST",
        body: {
          type: "WHATSAPP",
          note: quoteId
            ? `Sent customized itinerary quote via WhatsApp`
            : `Initiated customer conversation via WhatsApp regarding ${dest}`,
          firstResponse: true,
        },
      });
      setSent(true);
      setTimeout(() => setSent(false), 4000);
      onActivityLogged?.();
    } catch {
      // Activity logging error shouldn't block WhatsApp open
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleClick}
        title={`Send WhatsApp message to ${cleanPhone}`}
        className={`inline-flex items-center justify-center size-7 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white border border-emerald-300 transition ${className}`}
      >
        {sent ? <Check size={13} /> : <MessageSquare size={13} />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs transition active:scale-98 ${className}`}
    >
      {sent ? <Check size={14} /> : <Send size={14} />}
      <span>{sent ? "WhatsApp Logged!" : "WhatsApp Itinerary"}</span>
    </button>
  );
}

