import type { TenantRole } from '../../../common/tenant/tenant-permissions';

/** Higher outranks lower. A person can only manage people ranked below them. */
const RANK: Record<TenantRole, number> = { OWNER: 5, ADMIN: 4, FINANCE_MANAGER: 3, CRM_MANAGER: 3, BRANCH_MANAGER: 2, AGENT: 1 };

/** Roles an invitation may grant. There is exactly one OWNER (created at provisioning); it is never handed out here. */
const GRANTABLE: Record<string, readonly TenantRole[]> = {
  OWNER: ['ADMIN', 'BRANCH_MANAGER', 'AGENT', 'FINANCE_MANAGER', 'CRM_MANAGER'],
  ADMIN: ['BRANCH_MANAGER', 'AGENT', 'FINANCE_MANAGER', 'CRM_MANAGER'],
  BRANCH_MANAGER: ['AGENT'],
};

export const canGrant = (callerRole: string, target: string): boolean => (GRANTABLE[callerRole] ?? []).includes(target as TenantRole);

export const rankOf = (role: string): number => RANK[role as TenantRole] ?? 0;

/** Whether `caller` may change or suspend `target`. Branch managers are further limited to agents in their own branch. */
export function canManageMember(caller: { role: string; branchId?: string }, target: { role: string; branchId: string | null }): boolean {
  if (rankOf(caller.role) <= rankOf(target.role)) return false;
  if (caller.role === 'BRANCH_MANAGER') return target.role === 'AGENT' && !!caller.branchId && target.branchId === caller.branchId;
  return rankOf(caller.role) >= RANK.ADMIN;
}

/** A branch manager may only place people in their own branch; a branch-limited caller can never widen scope. */
export function canPlaceInBranch(caller: { role: string; branchId?: string }, branchId: string | null): boolean {
  if (caller.branchId) return branchId === caller.branchId;
  return true;
}
