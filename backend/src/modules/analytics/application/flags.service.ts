import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { assignVariant, ExperimentDef, FlagDef, flagOn, Subject, validateExperiment } from '../domain/flags';
import { AnalyticsService } from './analytics.service';

/**
 * Feature flags and A/B assignment in one service. Other modules inject
 * FeatureFlags and ask `isOn('new-checkout', subject)` before shipping a risky
 * user-facing change; the admin dials the rollout up or kills it instantly.
 */
@Injectable()
export class FeatureFlags {
  private cache?: { at: number; flags: Map<string, FlagDef>; experiments: Map<string, ExperimentDef> };

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly analytics: AnalyticsService,
  ) {}

  async isOn(key: string, subject: Subject): Promise<boolean> {
    const f = (await this.load()).flags.get(key);
    return f ? flagOn(f, subject) : false; // unknown flag = off: a typo never turns something on
  }

  /** Every flag evaluated for one subject (what the web/app fetches at start). */
  async evaluateAll(subject: Subject): Promise<Record<string, boolean>> {
    const { flags } = await this.load();
    return Object.fromEntries([...flags.values()].map((f) => [f.key, flagOn(f, subject)]));
  }

  /** The subject's variant per running experiment; each first assignment is logged as an exposure for analysis. */
  async assignments(subject: Subject, who: { anonId: string; userId?: string }): Promise<Record<string, string>> {
    const { experiments } = await this.load();
    const out: Record<string, string> = {};
    for (const e of experiments.values()) {
      const variant = assignVariant(e, subject.id);
      if (!variant) continue;
      out[e.key] = variant;
      void this.analytics.track('experiment_exposure', { experiment: e.key, variant }, who).catch(() => undefined);
    }
    return out;
  }

  // -- admin ------------------------------------------------------------------------------

  async listFlags() {
    return this.prisma.featureFlag.findMany({ orderBy: { key: 'asc' } });
  }

  async saveFlag(actor: AuthUser, input: { key: string; enabled: boolean; rolloutPct: number; rules?: { userIds?: string[]; roles?: string[] }; description?: string }) {
    if (!/^[a-z0-9][a-z0-9._-]{1,60}$/.test(input.key)) throw new AppError('VALIDATION_FAILED', 'Flag keys are lowercase letters, digits, dot, dash or underscore');
    if (input.rolloutPct < 0 || input.rolloutPct > 100) throw new AppError('VALIDATION_FAILED', 'rolloutPct must be 0-100');
    const before = await this.prisma.featureFlag.findUnique({ where: { key: input.key } });
    const data = { enabled: input.enabled, rolloutPct: input.rolloutPct, rules: (input.rules ?? Prisma.JsonNull) as Prisma.InputJsonValue, description: input.description };
    const row = await this.prisma.featureFlag.upsert({ where: { key: input.key }, create: { key: input.key, ...data }, update: data });
    this.cache = undefined;
    await this.audit.record({ actorId: actor.sub, action: 'flags.save', entityType: 'feature_flag', entityId: input.key, before, after: row });
    return row;
  }

  /** The kill switch. */
  async disable(actor: AuthUser, key: string) {
    const before = await this.prisma.featureFlag.findUnique({ where: { key } });
    if (!before) throw new AppError('NOT_FOUND', 'Flag not found');
    const row = await this.prisma.featureFlag.update({ where: { key }, data: { enabled: false } });
    this.cache = undefined;
    await this.audit.record({ actorId: actor.sub, action: 'flags.disable', entityType: 'feature_flag', entityId: key, before, after: row });
    return row;
  }

  async saveExperiment(actor: AuthUser, input: { key: string; variants: Array<{ key: string; weight: number }>; trafficPct: number; status: 'DRAFT' | 'RUNNING' | 'STOPPED' }) {
    const problem = validateExperiment(input);
    if (problem) throw new AppError('VALIDATION_FAILED', problem);
    const existing = await this.prisma.experiment.findUnique({ where: { key: input.key } });
    // Changing weights of a running experiment would reshuffle people between arms and poison the result.
    if (existing?.status === 'RUNNING' && JSON.stringify(existing.variants) !== JSON.stringify(input.variants)) {
      throw new AppError('CONFLICT', 'Variants cannot change while an experiment is running; stop it and start a new one');
    }
    const row = await this.prisma.experiment.upsert({
      where: { key: input.key },
      create: { id: uuid7(), key: input.key, variants: input.variants as unknown as Prisma.InputJsonValue, trafficPct: input.trafficPct, status: input.status },
      update: { variants: input.variants as unknown as Prisma.InputJsonValue, trafficPct: input.trafficPct, status: input.status },
    });
    this.cache = undefined;
    await this.audit.record({ actorId: actor.sub, action: 'experiments.save', entityType: 'experiment', entityId: input.key, before: existing, after: row });
    return row;
  }

  listExperiments() {
    return this.prisma.experiment.findMany({ orderBy: { key: 'asc' } });
  }

  private async load() {
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache;
    const [flags, experiments] = await Promise.all([this.prisma.featureFlag.findMany(), this.prisma.experiment.findMany()]);
    this.cache = {
      at: Date.now(),
      flags: new Map(flags.map((f) => [f.key, { key: f.key, enabled: f.enabled, rolloutPct: f.rolloutPct, rules: f.rules as FlagDef['rules'] }])),
      experiments: new Map(experiments.map((e) => [e.key, { key: e.key, variants: e.variants as unknown as ExperimentDef['variants'], trafficPct: e.trafficPct, status: e.status as ExperimentDef['status'] }])),
    };
    return this.cache;
  }
}
