import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { COMMISSION_BASES, COMMISSION_SERVICES, commissionFrom, eligibleAmount, selectCommissionRule, type CommissionBasis } from '../domain/commission';
import { commissionBpsFor } from '../domain/finance';
import { TermsService } from './terms.service';

export interface CommissionRuleInput {
  /** null / missing = the default for every business */
  tenantId?: string | null;
  /** null / missing = every service */
  service?: string | null;
  kind: 'PERCENT' | 'FIXED';
  valueBps?: number;
  fixedPaise?: number;
  basis?: CommissionBasis;
  settlementDelayDays?: number | null;
  effectiveFrom?: string;
}

/** What a booking's commission is worked out from, frozen onto the booking when it is made. */
export interface ResolvedCommission {
  ruleId: string | null;
  kind: 'PERCENT' | 'FIXED';
  valueBps: number;
  fixedPaise: number | null;
  basis: CommissionBasis;
  settlementDelayDays: number | null;
}

/**
 * Commission rules, versioned by date: a change never edits a rule, it ends it and starts the next one, and a booking
 * keeps the rule it was made under. Without any rule, the business's own terms apply as before.
 */
@Injectable()
export class CommissionRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly terms: TermsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async resolve(tenantId: string, service: string, at = new Date()): Promise<ResolvedCommission> {
    const rows = await this.prisma.commissionRule.findMany({ where: { active: true, OR: [{ tenantId: null }, { tenantId }], effectiveFrom: { lte: at } } });
    const rule = selectCommissionRule(rows.map((r) => ({ ...r, kind: r.kind as 'PERCENT' | 'FIXED', basis: r.basis as CommissionBasis })), { tenantId, service, at });
    if (rule) return { ruleId: rule.id, kind: rule.kind, valueBps: rule.valueBps ?? 0, fixedPaise: rule.fixedPaise, basis: rule.basis, settlementDelayDays: rule.settlementDelayDays };
    const t = await this.terms.get(tenantId);
    return { ruleId: null, kind: 'PERCENT', valueBps: commissionBpsFor(t, service), fixedPaise: null, basis: 'PARTNER_PRICE', settlementDelayDays: null };
  }

  /** The numbers a resolved rule gives for one sale. */
  apply(rule: ResolvedCommission, basePaise: number, sellingPaise: number) {
    const eligiblePaise = eligibleAmount(rule.basis, basePaise, sellingPaise);
    return { eligiblePaise, commissionPaise: commissionFrom(rule, eligiblePaise) };
  }

  list(filter: { tenantId?: string; includeEnded?: boolean } = {}) {
    return this.prisma.commissionRule.findMany({
      where: { ...(filter.tenantId ? { OR: [{ tenantId: filter.tenantId }, { tenantId: null }] } : {}), ...(filter.includeEnded ? {} : { active: true }) },
      orderBy: [{ effectiveFrom: 'desc' }],
      take: 300,
    });
  }

  async create(actor: AuthUser, i: CommissionRuleInput) {
    const cap = this.cfg.TENANT_MAX_COMMISSION_BPS;
    if (i.kind === 'PERCENT') {
      if (!Number.isInteger(i.valueBps) || i.valueBps! < 0 || i.valueBps! > cap) throw new AppError('VALIDATION_FAILED', `The percentage must be 0 to ${cap / 100}%`);
    } else if (i.kind === 'FIXED') {
      if (!Number.isInteger(i.fixedPaise) || i.fixedPaise! < 0 || i.fixedPaise! % 100 !== 0) throw new AppError('VALIDATION_FAILED', 'A fixed commission must be a whole-rupee amount');
    } else throw new AppError('VALIDATION_FAILED', 'Choose percentage or fixed');
    if (i.service && !(COMMISSION_SERVICES as readonly string[]).includes(i.service)) throw new AppError('VALIDATION_FAILED', `Choose a service: ${COMMISSION_SERVICES.join(', ')}`);
    const basis = i.basis ?? 'PARTNER_PRICE';
    if (!(COMMISSION_BASES as readonly string[]).includes(basis)) throw new AppError('VALIDATION_FAILED', 'Unknown calculation basis');
    if (i.settlementDelayDays != null && (!Number.isInteger(i.settlementDelayDays) || i.settlementDelayDays < 0 || i.settlementDelayDays > 180)) throw new AppError('VALIDATION_FAILED', 'Settlement delay is 0 to 180 days');
    if (i.kind === 'FIXED' && basis !== 'PARTNER_PRICE') throw new AppError('VALIDATION_FAILED', 'A fixed commission does not use a calculation basis');
    const from = i.effectiveFrom ? new Date(i.effectiveFrom) : new Date();
    if (Number.isNaN(from.getTime())) throw new AppError('VALIDATION_FAILED', 'Invalid start date');
    if (i.tenantId) {
      const t = await this.prisma.tenant.findUnique({ where: { id: i.tenantId }, select: { type: true } });
      if (!t) throw new AppError('NOT_FOUND', 'Business not found');
      // A lead-based agent can have one too: what it earns on its own website comes from the rule in force, not from a markup.
      if (t.type !== 'FRANCHISE' && t.type !== 'WHITE_LABEL' && t.type !== 'LEAD_BASED') throw new AppError('CONFLICT', 'Commission rules are for franchise, white-label and lead-based businesses.');
    }
    return this.prisma.inTransaction(async (tx) => {
      // The rule this replaces ends exactly when the new one begins.
      await tx.commissionRule.updateMany({ where: { tenantId: i.tenantId ?? null, service: i.service ?? null, active: true, effectiveTo: null, effectiveFrom: { lt: from } }, data: { effectiveTo: from } });
      const rule = await tx.commissionRule.create({ data: { id: uuid7(), tenantId: i.tenantId ?? null, service: i.service ?? null, kind: i.kind, valueBps: i.kind === 'PERCENT' ? i.valueBps : null, fixedPaise: i.kind === 'FIXED' ? i.fixedPaise : null, basis, settlementDelayDays: i.settlementDelayDays ?? null, effectiveFrom: from, createdBy: actor.sub } });
      await this.audit.record({ actorId: actor.sub, action: 'commission.rule.create', entityType: 'CommissionRule', entityId: rule.id, after: rule }, tx);
      return rule;
    });
  }

  async deactivate(actor: AuthUser, id: string) {
    const now = new Date();
    // A rule that has begun ends now; one that has not begun yet is simply switched off.
    const started = await this.prisma.commissionRule.updateMany({ where: { id, active: true, effectiveFrom: { lt: now } }, data: { active: false, effectiveTo: now } });
    const { count } = started.count ? started : await this.prisma.commissionRule.updateMany({ where: { id, active: true }, data: { active: false } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Rule not found or already off');
    await this.audit.record({ actorId: actor.sub, action: 'commission.rule.deactivate', entityType: 'CommissionRule', entityId: id });
  }
}
