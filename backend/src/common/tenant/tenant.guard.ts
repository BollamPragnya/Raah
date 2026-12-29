import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { TENANT_ALLOW_PENDING_KEY, TENANT_PERMISSION_KEY, TENANT_SCOPED_KEY } from './tenant.decorators';
import { enterTenant, TENANT_HEADER, TenantContext } from './tenant-context';
import { permissionsFor } from './tenant-permissions';

/**
 * Global guard for @TenantScoped routes. The tenant id in the header is only a request: access is granted when the
 * authenticated user holds an ACTIVE membership in an ACTIVE tenant. Platform roles never substitute for a membership;
 * platform staff reach tenants through the audited /admin/tenants routes instead.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (!this.reflector.getAllAndOverride<boolean>(TENANT_SCOPED_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest<Request & { tenant?: TenantContext }>();
    const user = req.user;
    if (!user) throw new AppError('UNAUTHENTICATED');
    if (user.kind !== 'tenant') throw new AppError('FORBIDDEN', 'Not a tenant account');

    const wanted = req.header(TENANT_HEADER);
    if (!wanted || !/^[0-9a-f-]{36}$/i.test(wanted)) throw new AppError('FORBIDDEN', 'Select a business first');

    // One query: the membership and its tenant. Same answer whether the tenant is missing or just not theirs.
    const allowPending = this.reflector.getAllAndOverride<boolean>(TENANT_ALLOW_PENDING_KEY, targets) === true;
    const m = await this.prisma.tenantMembership.findFirst({
      where: { tenantId: wanted, userId: user.sub, status: 'ACTIVE', tenant: { status: allowPending ? { in: ['ACTIVE', 'PENDING'] } : 'ACTIVE' } },
      select: { role: true, branchId: true, tenant: { select: { type: true } } },
    });
    if (!m) throw new AppError('FORBIDDEN', 'No access to this business');

    const permissions = permissionsFor(m.role);
    const needed = this.reflector.getAllAndOverride<string[]>(TENANT_PERMISSION_KEY, targets) ?? [];
    if (!needed.every((p) => permissions.includes(p as never))) throw new AppError('FORBIDDEN', 'Insufficient permission');

    req.tenant = { tenantId: wanted, userId: user.sub, branchId: m.branchId ?? undefined, tenantType: m.tenant.type, role: m.role, permissions };
    enterTenant(req.tenant);
    return true;
  }
}
