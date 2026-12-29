/** Pure rules for franchise commercial terms. Amounts are whole paise; fees are whole rupees. */

export const STAGES = ['PENDING_APPROVAL', 'APPROVED', 'PAYMENT_PENDING', 'ACTIVE', 'SUSPENDED', 'TERMINATED'] as const;
export type Stage = (typeof STAGES)[number];

/** Which stage may follow which. ACTIVE is reached only through the activation checks, never by a plain transition. */
const NEXT: Record<Stage, readonly Stage[]> = {
  PENDING_APPROVAL: ['APPROVED', 'TERMINATED'],
  APPROVED: ['PAYMENT_PENDING', 'ACTIVE', 'TERMINATED'],
  PAYMENT_PENDING: ['APPROVED', 'ACTIVE', 'TERMINATED'],
  ACTIVE: ['SUSPENDED', 'TERMINATED'],
  SUSPENDED: ['ACTIVE', 'TERMINATED'],
  TERMINATED: [],
};
export const canMove = (from: Stage, to: Stage): boolean => NEXT[from].includes(to);

export interface ScheduleItem {
  amountPaise: number;
  dueDate: string;
}

/** A schedule must be whole rupees, add up to the fee exactly, and (when only one payment is allowed) have one line. */
export function validateSchedule(feePaise: number, items: ScheduleItem[], installmentsAllowed: boolean): string | null {
  if (feePaise === 0) return items.length ? 'There is no joining fee, so there is nothing to schedule' : null;
  if (!items.length) return 'Add at least one payment to the schedule';
  if (items.length > 24) return 'A schedule can have at most 24 payments';
  if (!installmentsAllowed && items.length > 1) return 'Instalments are not allowed for this franchise';
  let total = 0;
  for (const i of items) {
    if (!Number.isInteger(i.amountPaise) || i.amountPaise <= 0 || i.amountPaise % 100 !== 0) return 'Each payment must be a positive whole-rupee amount';
    if (Number.isNaN(new Date(`${i.dueDate}T00:00:00Z`).getTime())) return 'Each payment needs a valid due date';
    total += i.amountPaise;
  }
  if (total !== feePaise) return `The payments add up to ₹${total / 100}, but the joining fee is ₹${feePaise / 100}`;
  const dates = items.map((i) => i.dueDate);
  if (dates.some((d, k) => k > 0 && d < dates[k - 1]!)) return 'Payments must be in date order';
  return null;
}

export interface FranchiseState {
  stage: Stage;
  agreementAccepted: boolean;
  installments: Array<{ status: string }>;
  depositRequiredPaise: number;
  depositHeldPaise: number;
  requiredDocuments: string[];
  documents: Array<{ name: string; status: string }>;
  /** Active territory assignments. Left out by callers that do not know it; then the territory is not checked. */
  activeTerritories?: number;
}

/** Everything that still stands between a franchise and ACTIVE, in plain words. Empty = ready. */
export function activationBlockers(s: FranchiseState): string[] {
  const out: string[] = [];
  if (s.stage === 'PENDING_APPROVAL') out.push('The franchise has not been approved yet');
  if (s.stage === 'TERMINATED') out.push('The franchise is terminated');
  if (!s.agreementAccepted) out.push('The franchise agreement has not been accepted');
  const unpaid = s.installments.filter((i) => i.status === 'PENDING').length;
  if (unpaid) out.push(`${unpaid} joining-fee payment${unpaid > 1 ? 's' : ''} outstanding`);
  if (s.depositHeldPaise < s.depositRequiredPaise) out.push(`Security deposit short by ₹${(s.depositRequiredPaise - s.depositHeldPaise) / 100}`);
  if (s.activeTerritories === 0) out.push('No territory has been assigned yet');
  for (const name of s.requiredDocuments) if (s.documents.find((d) => d.name === name)?.status !== 'VERIFIED') out.push(`Document not verified: ${name}`);
  return out;
}

/** Money is still owed (fee or deposit): the franchise sits in PAYMENT_PENDING once approved. */
export const paymentsOutstanding = (s: Pick<FranchiseState, 'installments' | 'depositRequiredPaise' | 'depositHeldPaise'>): boolean =>
  s.installments.some((i) => i.status === 'PENDING') || s.depositHeldPaise < s.depositRequiredPaise;
