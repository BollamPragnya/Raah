import { AsyncLocalStorage } from 'node:async_hooks';

/** The tenant a request acts inside. Set only by TenantGuard, after the membership has been verified. */
export interface TenantContext {
  tenantId: string;
  userId: string;
  /** Set when the membership is limited to one branch. */
  branchId?: string;
  tenantType: 'PLATFORM' | 'FRANCHISE' | 'WHITE_LABEL' | 'LEAD_BASED';
  role: string;
  permissions: readonly string[];
}

const storage = new AsyncLocalStorage<TenantContext>();

export function runWithTenant<T>(ctx: TenantContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/** Guards run outside the handler's callback, so they bind the context to the rest of the request's async chain. */
export function enterTenant(ctx: TenantContext): void {
  storage.enterWith(ctx);
}

export function currentTenant(): TenantContext | undefined {
  return storage.getStore();
}

/** For tenant-owned queries: throws instead of letting a query run unscoped. */
export function requireTenantId(): string {
  const t = storage.getStore();
  if (!t) throw new Error('No tenant context: this code path must run inside a tenant-scoped request');
  return t.tenantId;
}

/** Header the admin portal sends with the tenant picked in the switcher. It is only a request, never proof. */
export const TENANT_HEADER = 'x-tenant-id';
