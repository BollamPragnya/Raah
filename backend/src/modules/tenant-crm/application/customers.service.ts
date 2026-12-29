import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { scopeWhere } from '../../../common/tenant/tenant-scope';
import { normalizePhone } from '../../identity';

export interface CustomerInput {
  name: string;
  phone?: string;
  email?: string;
  city?: string;
  notes?: string;
  source?: string;
  consent?: boolean;
  branchId?: string;
}

export const PAGE_MAX = 100;
export const page = (p?: number, size?: number) => {
  const pageSize = Math.min(Math.max(size ?? 25, 1), PAGE_MAX);
  return { skip: (Math.max(p ?? 1, 1) - 1) * pageSize, take: pageSize, pageSize };
};

/** A business's own customers. Contact details are the business's own copy; the global account is only a link. */
@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(t: TenantContext, q: { search?: string; page?: number; pageSize?: number }) {
    const { skip, take, pageSize } = page(q.page, q.pageSize);
    const s = q.search?.trim();
    const where: Prisma.TenantCustomerWhereInput = {
      ...(scopeWhere(t, 'ownerId') as Prisma.TenantCustomerWhereInput),
      ...(s ? { OR: [{ name: { contains: s, mode: 'insensitive' } }, { phone: { contains: s } }, { email: { contains: s, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await Promise.all([this.prisma.tenantCustomer.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }), this.prisma.tenantCustomer.count({ where })]);
    return { items, total, page: Math.floor(skip / pageSize) + 1, pageSize };
  }

  async get(t: TenantContext, id: string) {
    const c = await this.prisma.tenantCustomer.findFirst({ where: { id, ...(scopeWhere(t, 'ownerId') as Prisma.TenantCustomerWhereInput) } });
    if (!c) throw new AppError('NOT_FOUND', 'Customer not found');
    return c;
  }

  async create(t: TenantContext, input: CustomerInput) {
    const phone = input.phone?.trim() ? normalizePhone(input.phone) : undefined;
    if (input.phone?.trim() && !phone) throw new AppError('VALIDATION_FAILED', 'Phone number is not valid');
    const email = input.email?.trim().toLowerCase() || undefined;
    if (!phone && !email) throw new AppError('VALIDATION_FAILED', 'A phone number or an email is required');
    const branchId = await this.resolveBranch(t, input.branchId);
    const userId = await this.linkAccount(input.name.trim(), phone, email);

    try {
      const c = await this.prisma.tenantCustomer.create({
        data: { id: uuid7(), tenantId: t.tenantId, branchId, userId, name: input.name.trim(), phone, email, city: input.city?.trim(), notes: input.notes?.trim(), source: input.source, ownerId: t.role === 'AGENT' ? t.userId : undefined, consentAt: input.consent ? new Date() : undefined, createdBy: t.userId },
      });
      await this.audit.record({ actorId: t.userId, action: 'tenant.customer.create', entityType: 'TenantCustomer', entityId: c.id, after: { tenantId: t.tenantId } });
      return c;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'This person is already one of your customers');
      throw err;
    }
  }

  async update(t: TenantContext, id: string, patch: { name?: string; city?: string; notes?: string; ownerId?: string | null }) {
    const existing = await this.get(t, id);
    if (patch.ownerId !== undefined) {
      if (t.role === 'AGENT') throw new AppError('FORBIDDEN', 'You cannot reassign customers');
      if (patch.ownerId && !(await this.prisma.tenantMembership.findFirst({ where: { tenantId: t.tenantId, userId: patch.ownerId, status: 'ACTIVE' }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Team member not found');
    }
    const c = await this.prisma.tenantCustomer.update({ where: { id: existing.id, tenantId: t.tenantId }, data: { name: patch.name?.trim(), city: patch.city?.trim(), notes: patch.notes?.trim(), ownerId: patch.ownerId } });
    await this.audit.record({ actorId: t.userId, action: 'tenant.customer.update', entityType: 'TenantCustomer', entityId: id, after: { tenantId: t.tenantId } });
    return c;
  }

  /** Branch a record belongs to: the caller's own if they are branch-limited, else the one they picked (must be theirs to use). */
  async resolveBranch(t: TenantContext, requested?: string): Promise<string | null> {
    if (t.branchId) {
      if (requested && requested !== t.branchId) throw new AppError('FORBIDDEN', 'You can only work in your own branch');
      return t.branchId;
    }
    if (!requested) return null;
    if (!(await this.prisma.branch.findFirst({ where: { id: requested, tenantId: t.tenantId, status: 'ACTIVE' }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Branch not found');
    return requested;
  }

  /**
   * The global traveller account this customer's bookings hang on. Found by phone, then email; created when new.
   * Staff, tenant and supplier accounts are never reused. Nothing about an existing account is read back to the tenant.
   */
  private async linkAccount(name: string, phone?: string, email?: string): Promise<string> {
    const found = (phone ? await this.prisma.user.findUnique({ where: { phone }, select: { id: true, kind: true } }) : null) ?? (email ? await this.prisma.user.findUnique({ where: { email }, select: { id: true, kind: true } }) : null);
    if (found) {
      if (found.kind !== 'CUSTOMER') throw new AppError('CONFLICT', 'This contact cannot be added as a customer');
      return found.id;
    }
    const id = uuid7();
    // If the other identifier already belongs to someone else, leave it off the global account; the tenant keeps its own copy.
    const emailTaken = email ? await this.prisma.user.findUnique({ where: { email }, select: { id: true } }) : null;
    await this.prisma.user.create({ data: { id, kind: 'CUSTOMER', roles: ['CUSTOMER'], name, phone, email: emailTaken ? undefined : email } });
    return id;
  }
}
