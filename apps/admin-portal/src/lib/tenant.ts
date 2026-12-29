/**
 * Which business this browser tab is acting for (the franchise / white-label area only). Kept per tab in
 * sessionStorage, like the tab's sign-in. It is a request, not proof: the API checks the user's membership every time.
 */
const KEY = "admin-active-tenant";
let memo: string | undefined;
const listeners = new Set<() => void>();

export function activeTenantId(): string | undefined {
  if (memo) return memo;
  try {
    memo = sessionStorage.getItem(KEY) ?? undefined;
  } catch {
    /* storage blocked: the choice lasts until reload */
  }
  return memo;
}

export function setActiveTenantId(id: string | undefined): void {
  memo = id;
  try {
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch {
    /* see above */
  }
  listeners.forEach((l) => l());
}

export const subscribeTenant = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

export interface Membership {
  id: string;
  slug: string;
  name: string;
  type: "PLATFORM" | "FRANCHISE" | "WHITE_LABEL" | "LEAD_BASED";
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "TERMINATED";
  role: string;
  usable: boolean;
}

export interface TenantMe {
  tenant: { id: string; slug: string; name: string; type: Membership["type"]; status: Membership["status"] };
  role: string;
  permissions: string[];
  /** The modules this business gets (its model's defaults, adjusted by Raah). */
  features: string[];
  /** Travel services the plan includes (Services & access keys); null = all. */
  services: string[] | null;
}

export const ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  BRANCH_MANAGER: "Branch manager",
  AGENT: "Travel agent",
  FINANCE_MANAGER: "Finance manager",
  CRM_MANAGER: "CRM manager",
};

export const TYPE_LABEL: Record<string, string> = { PLATFORM: "Raah", FRANCHISE: "Franchise", WHITE_LABEL: "White-label", LEAD_BASED: "Lead-based agent" };

const PRODUCT_SERVICE: Record<string, string> = { PACKAGE: "holidays", EXPERIENCE: "experiences" };
/** The bookable product types a plan's travel services allow (null = all). */
export const allowedTypes = (all: string[][], services: string[] | null | undefined): string[][] => all.filter(([v]) => Boolean(PRODUCT_SERVICE[v!]) && (!services || services.includes(PRODUCT_SERVICE[v!]!)));

/** Services with no catalogue, sold from the Service booking page (keys match Services & access). */
