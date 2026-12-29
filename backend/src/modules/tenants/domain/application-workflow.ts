export type ApplicationStatus = 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED' | 'PROVISIONED';
export type ApplicationAction = 'request_changes' | 'resubmit' | 'approve' | 'reject' | 'provision';

/** The only legal moves. Anything else is a conflict, never a silent no-op. */
const NEXT: Record<ApplicationStatus, Partial<Record<ApplicationAction, ApplicationStatus>>> = {
  SUBMITTED: { request_changes: 'CHANGES_REQUESTED', approve: 'APPROVED', reject: 'REJECTED' },
  CHANGES_REQUESTED: { resubmit: 'SUBMITTED', reject: 'REJECTED' },
  APPROVED: { provision: 'PROVISIONED' },
  REJECTED: {},
  PROVISIONED: {},
};

export function transition(from: ApplicationStatus, action: ApplicationAction): ApplicationStatus | undefined {
  return NEXT[from][action];
}

/** Actions that need a written reason or instruction for the applicant. */
export const NEEDS_NOTE: readonly ApplicationAction[] = ['request_changes', 'reject'];
