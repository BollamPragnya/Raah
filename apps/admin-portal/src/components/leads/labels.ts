/** Routing teams and loss reasons, as the CRM API names them. */
export const TEAM_LABEL: Record<string, string> = { "booking-desk": "Booking desk", holidays: "Holidays", services: "Services" };

export const LOSS_REASON_LABEL: Record<string, string> = {
  PRICE: "Price too high",
  DATES_UNAVAILABLE: "Dates not available",
  CHOSE_COMPETITOR: "Chose another agency",
  NOT_REACHABLE: "Could not reach the customer",
  JUST_BROWSING: "Just browsing",
  BOOKED_ELSEWHERE: "Booked directly elsewhere",
  OTHER: "Other",
};

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
