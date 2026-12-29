import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { PLAN_FEATURE_TO_PORTAL } from '../domain/finance';
import { Feature, FEATURES, featuresFor } from '../domain/partner-pricing';
import { SubscriptionsService } from './subscriptions.service';

/** Which modules a business gets: its model's defaults, adjusted per business by AnytymFly. Enforced by the API, not just hidden in menus. */
@Injectable()
export class FeaturesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly subs: SubscriptionsService,
  ) {}

  async forTenant(tenantId: string): Promise<{ type: string; features: Feature[]; overrides: Record<string, boolean> }> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { type: true, terms: { select: { features: true } } } });
    const overrides = (t.terms?.features ?? {}) as Record<string, boolean>;
    // A plan that explicitly turns a feature off (for example no CRM) removes that screen, whatever the model's default.
    const plan = t.type === 'WHITE_LABEL' || t.type === 'FRANCHISE' ? await this.subs.planFeatures(tenantId) : null;
    const off = new Set(Object.entries(PLAN_FEATURE_TO_PORTAL).filter(([k]) => plan && (plan as Record<string, unknown>)[k] === false).map(([, v]) => v));
    return { type: t.type, features: featuresFor(t.type, overrides).filter((f) => !off.has(f)), overrides };
  }

  async has(tenantId: string, feature: Feature): Promise<boolean> {
    return (await this.forTenant(tenantId)).features.includes(feature);
  }

  async assert(tenantId: string, feature: Feature): Promise<void> {
    if (!(await this.has(tenantId, feature))) throw new AppError('FORBIDDEN', 'This feature is not available for your business.');
  }

  /** `enabled: null` clears the override and returns to the model's default. */
  async set(actor: AuthUser, tenantId: string, feature: string, enabled: boolean | null) {
    if (!(FEATURES as readonly string[]).includes(feature)) throw new AppError('VALIDATION_FAILED', `Unknown feature "${feature}"`);
    if (!(await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }))) throw new AppError('NOT_FOUND', 'Business not found');
    const before = await this.forTenant(tenantId);
    const next = { ...before.overrides };
    if (enabled === null) delete next[feature];
    else next[feature] = enabled;
    await this.prisma.tenantCommercialTerms.upsert({
      where: { tenantId },
      create: { tenantId, features: next as Prisma.InputJsonValue, updatedBy: actor.sub },
      update: { features: next as Prisma.InputJsonValue, updatedBy: actor.sub },
    });
    await this.audit.record({ actorId: actor.sub, action: 'tenant.feature.set', entityType: 'Tenant', entityId: tenantId, before: before.overrides, after: next });
    return this.forTenant(tenantId);
  }
}
