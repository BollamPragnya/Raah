import { applyDecorators, createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { TenantContext } from './tenant-context';
import type { TenantPermission } from './tenant-permissions';

export const TENANT_SCOPED_KEY = 'tenant-scoped';
export const TENANT_PERMISSION_KEY = 'tenant-permissions';
export const TENANT_ALLOW_PENDING_KEY = 'tenant-allow-pending';

/**
 * Route acts inside one tenant. TenantGuard resolves it from X-Tenant-Id against the caller's active memberships.
 * Optionally lists permissions the caller needs (all of them).
 */
export const TenantScoped = (...permissions: TenantPermission[]) =>
  applyDecorators(SetMetadata(TENANT_SCOPED_KEY, true), SetMetadata(TENANT_PERMISSION_KEY, permissions));

/**
 * Lets a member of a business that is still PENDING (not yet live) use this route. Only for the few routes a new business
 * needs before it goes live: seeing and paying its first bills. Everything else stays ACTIVE-only.
 */
export const AllowPendingTenant = () => SetMetadata(TENANT_ALLOW_PENDING_KEY, true);

export const CurrentTenant = createParamDecorator((_: unknown, ctx: ExecutionContext): TenantContext => {
  return (ctx.switchToHttp().getRequest<Request>() as Request & { tenant?: TenantContext }).tenant as TenantContext;
});
