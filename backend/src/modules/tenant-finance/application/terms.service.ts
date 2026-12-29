import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { MarkupRule, SERVICES } from '../domain/finance';

export interface TermsInput {
  commissionBps?: number;
  serviceCommissionBps?: Record<string, number>;
  markupShareBps?: number;
  maxMarkupBps?: number;
  payoutDelayDays?: number;
}

export const DEFAULT_TERMS = { commissionBps: 0, serviceCommissionBps: {} as Record<string, number>, markupShareBps: 0, maxMarkupBps: 2000, payoutDelayDays: 0 };

const int = (v: unknown, min: number, max: number, what: string): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new AppError('VALIDATION_FAILED', `${what} must be a whole number from ${min} to ${max}`);
  return v;
};

/** What a business earns and may charge (set by AnytymFly), and the markup it applies by default (set by the business). */
@Injectable()
export class TermsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async get(tenantId: string) {
    const row = await this.prisma.tenantCommercialTerms.findUnique({ where: { tenantId } });
    return row ? { commissionBps: row.commissionBps, serviceCommissionBps: (row.serviceCommissionBps ?? {}) as Record<string, number>, markupShareBps: row.markupShareBps, maxMarkupBps: row.maxMarkupBps, payoutDelayDays: row.payoutDelayDays, updatedAt: row.updatedAt } : { ...DEFAULT_TERMS, updatedAt: null };
  }

  async set(actorId: string, tenantId: string, i: TermsInput) {
    if (!(await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Business not found');
    const cap = this.cfg.TENANT_MAX_COMMISSION_BPS;
    const before = await this.get(tenantId);
    const next = {
      commissionBps: i.commissionBps === undefined ? before.commissionBps : int(i.commissionBps, 0, cap, 'Commission (bps)'),
      markupShareBps: i.markupShareBps === undefined ? before.markupShareBps : int(i.markupShareBps, 0, 10_000, 'Markup share (bps)'),
      maxMarkupBps: i.maxMarkupBps === undefined ? before.maxMarkupBps : int(i.maxMarkupBps, 0, 10_000, 'Maximum markup (bps)'),
      payoutDelayDays: i.payoutDelayDays === undefined ? before.payoutDelayDays : int(i.payoutDelayDays, 0, 90, 'Payout delay (days)'),
      serviceCommissionBps: before.serviceCommissionBps,
    };
    if (i.serviceCommissionBps) {
      const m: Record<string, number> = {};
      for (const [k, v] of Object.entries(i.serviceCommissionBps)) {
        if (!(SERVICES as readonly string[]).includes(k)) throw new AppError('VALIDATION_FAILED', `Unknown service ${k}`);
        m[k] = int(v, 0, cap, `Commission for ${k} (bps)`);
      }
      next.serviceCommissionBps = m;
    }
    await this.prisma.tenantCommercialTerms.upsert({
      where: { tenantId },
      create: { tenantId, ...next, serviceCommissionBps: next.serviceCommissionBps as Prisma.InputJsonValue, updatedBy: actorId },
      update: { ...next, serviceCommissionBps: next.serviceCommissionBps as Prisma.InputJsonValue, updatedBy: actorId },
    });
    await this.audit.record({ actorId, action: 'tenant.terms.set', entityType: 'Tenant', entityId: tenantId, before, after: next });
    return this.get(tenantId);
  }

  // -- the business's own default markup -------------------------------------------------------------------

  listRules(tenantId: string) {
    return this.prisma.tenantMarkupRule.findMany({ where: { tenantId }, orderBy: { service: 'asc' } });
  }

  async setRule(t: TenantContext, i: { service: string; kind: 'PERCENT' | 'FLAT'; valueBps?: number; flatPaise?: number; active?: boolean }) {
    if (i.service !== 'ALL' && !(SERVICES as readonly string[]).includes(i.service)) throw new AppError('VALIDATION_FAILED', 'service must be ALL, PACKAGE, EXPERIENCE or CRUISE');
    const terms = await this.get(t.tenantId);
    if (i.kind === 'PERCENT') int(i.valueBps, 0, terms.maxMarkupBps, `Markup (bps, at most ${terms.maxMarkupBps} for your business)`);
    else if (i.kind === 'FLAT') {
      int(i.flatPaise, 0, 2_000_000_000, 'Flat markup (paise)');
      if (i.flatPaise! % 100 !== 0) throw new AppError('VALIDATION_FAILED', 'Enter the flat markup in whole rupees');
    } else throw new AppError('VALIDATION_FAILED', 'kind must be PERCENT or FLAT');
    const data = { kind: i.kind, valueBps: i.kind === 'PERCENT' ? i.valueBps : null, flatPaise: i.kind === 'FLAT' ? i.flatPaise : null, active: i.active ?? true };
    const rule = await this.prisma.tenantMarkupRule.upsert({ where: { tenantId_service: { tenantId: t.tenantId, service: i.service } }, create: { id: uuid7(), tenantId: t.tenantId, service: i.service, createdBy: t.userId, ...data }, update: data });
    await this.audit.record({ actorId: t.userId, action: 'tenant.markup.set', entityType: 'Tenant', entityId: t.tenantId, after: { service: i.service, ...data } });
    return rule;
  }

  async deleteRule(t: TenantContext, service: string): Promise<void> {
    const { count } = await this.prisma.tenantMarkupRule.deleteMany({ where: { tenantId: t.tenantId, service } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Rule not found');
    await this.audit.record({ actorId: t.userId, action: 'tenant.markup.delete', entityType: 'Tenant', entityId: t.tenantId, after: { service } });
  }

  /** The rule that applies to a service: its own, else the business-wide one. */
  async ruleFor(tenantId: string, service: string): Promise<MarkupRule | null> {
    const rows = await this.prisma.tenantMarkupRule.findMany({ where: { tenantId, active: true, service: { in: [service, 'ALL'] } } });
    const r = rows.find((x) => x.service === service) ?? rows.find((x) => x.service === 'ALL');
    return r ? { kind: r.kind as 'PERCENT' | 'FLAT', valueBps: r.valueBps, flatPaise: r.flatPaise } : null;
  }
}
