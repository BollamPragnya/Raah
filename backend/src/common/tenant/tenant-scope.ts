import type { TenantContext } from './tenant-context';

/** What slice of a business's records a person may see. */
export interface Visibility {
  /** Only this branch (null = every branch). */
  branchId?: string;
  /** Only records assigned to / created by this user (null = everyone's). */
  ownerId?: string;
}

/** Roles that only ever see their own work, even in a branch-wide membership. */
const OWN_WORK_ROLES: ReadonlySet<string> = new Set(['AGENT']);

export function visibilityOf(ctx: Pick<TenantContext, 'role' | 'userId' | 'branchId'>): Visibility {
  return { branchId: ctx.branchId, ownerId: OWN_WORK_ROLES.has(ctx.role) ? ctx.userId : undefined };
}

/** Prisma `where` fragments for the tenant, its branch and (for lead/booking-like rows) the owner column. */
export function scopeWhere(ctx: TenantContext, ownerColumn?: string): Record<string, unknown> {
  const v = visibilityOf(ctx);
  return {
    tenantId: ctx.tenantId,
    ...(v.branchId ? { branchId: v.branchId } : {}),
    ...(v.ownerId && ownerColumn ? { [ownerColumn]: v.ownerId } : {}),
  };
}
