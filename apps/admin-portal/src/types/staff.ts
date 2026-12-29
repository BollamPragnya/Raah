/** The business that sold a booking, the website it came through and what it earned. */
export interface StaffBookingBusiness {
  id: string;
  name: string;
  type: string;
  hostname: string | null;
  source: string | null;
  earning: { markupPaise: number; commissionPaise: number; markupSharePaise: number; earningPaise: number; lifecycle: string; status: string } | null;
}

export interface StaffBooking {
  business?: StaffBookingBusiness;
  id: string;
  ref: string;
  status: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  fraudDecision: string | null;
  tripStartDate: string | null;
  contact: { phone: string | null; email: string | null };
  items: Array<{ id: string; title: string; qty: number; totalPaise: number; status: string; meta?: { preferredDate?: string } }>;
  travellers: Array<{ id: string; firstName: string; lastName: string; status: string }>;
  createdAt: string;
  confirmedAt: string | null;
}

/** One trip request. A customer can hold several at once, one per trip they are weighing. */
export interface Lead {
  id: string;
  reference: string | null;
  phone: string;
  name: string | null;
  email: string | null;
  source: string;
  channel: string;
  team: string;
  priority: string;
  status: string;
  destinationInterest: string | null;
  productType: string | null;
  productId: string | null;
  productTitle: string | null;
  productUrl: string | null;
  selection: Record<string, unknown> | null;
  travelFrom: string | null;
  travelTo: string | null;
  datesFlexible: boolean | null;
  originCity: string | null;
  tripType: string | null;
  language: string | null;
  travellers: number | null;
  budgetPaise: number | null;
  budgetMinPaise: number | null;
  budgetMaxPaise: number | null;
  notes: string | null;
  assigneeId: string | null;
  assigneeName?: string | null;
  bookingId: string | null;
  /** The booking made from this request (consultant "Confirm booking"), if any. */
  booking?: { ref: string; status: string; totalPaise: number; paidPaise: number } | null;
  lossReason: string | null;
  consentAt: string | null;
  firstResponseAt: string | null;
  closedAt: string | null;
  followUpAt: string | null;
  followUps: number;
  followUpKind: "CALL" | "CUSTOMER" | null;
  createdAt: string;
}

export interface LeadActivity {
  id: string;
  type: string;
  note: string | null;
  actorId: string | null;
  actorName?: string | null;
  createdAt: string;
}

export interface RelatedRequest {
  id: string;
  reference: string | null;
  status: string;
  source: string;
  destinationInterest: string | null;
  productTitle: string | null;
  travelFrom: string | null;
  budgetMaxPaise: number | null;
  budgetPaise: number | null;
  assigneeName: string | null;
  canOpen: boolean;
  createdAt: string;
}

export interface LeadDetail extends Lead {
  activities: LeadActivity[];
  quotes: Array<{ id: string; status: string; currentVersion: number; versions: Array<{ version: number; totalPaise: number }> }>;
  slaTimers: Array<{ id: string; kind: string; policy: string | null; dueAt: string; secondDueAt: string | null; escalatedLevel: number; satisfiedAt: string | null }>;
  related: RelatedRequest[];
}

export interface CrmTeam {
  key: string;
  name: string;
  workDays: number[];
  startMin: number;
  endMin: number;
  allHours: boolean;
  holidays: string[];
}

export interface OpsTask {
  id: string;
  kind: string;
  title: string;
  notes: string | null;
  bookingRef: string | null;
  phone: string | null;
  status: string;
  dueAt: string | null;
  doneAt: string | null;
  doneByName: string | null;
  createdAt: string;
}
