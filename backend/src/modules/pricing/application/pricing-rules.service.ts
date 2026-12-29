import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { MarkupRule, selectMarkupRule, TaxRule } from '../domain/pricing-engine';

const MEMO_MS = 30_000;

export interface MarkupRuleInput {
  name: string;
  scope: 'GLOBAL' | 'PRODUCT_TYPE' | 'DESTINATION' | 'ITEM';
  productType?: string;
  destinationId?: string;
  itemId?: string;
  kind: 'PERCENT' | 'FLAT';
  valueBps?: number;
  flatPaise?: number;
  priority?: number;
  effectiveFrom?: string;
  /** Makes this a net-rate rule for one B2B agent. */
  agentId?: string;
  /** Why this rule is being set, kept in the history. */
  note?: string;
}

export interface TaxRuleInput {
  code: 'GST' | 'TCS';
  name: string;
  productType?: string;
  region?: 'DOMESTIC' | 'INTERNATIONAL' | 'ALL';
  rateBps: number;
  effectiveFrom?: string;
  /** Why this rule is being set, kept in the history. */
  note?: string;
}

/**
 * Rules are versioned, never edited: a change inserts a new row with a new
 * effectiveFrom and closes the previous one. Old quotes/invoices therefore
 * recompute against the rules that were in force when they were priced.
 */
@Injectable()
export class PricingRulesService {
  private memo?: { at: number; markup: MarkupRule[]; tax: TaxRule[] };

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly policy: PolicyService,
  ) {}

  /** Rules relevant at `asOf` (plus history so recomputing a past date works). */
  async load(asOf: Date = new Date()): Promise<{ markup: MarkupRule[]; tax: TaxRule[] }> {
    const isNow = Math.abs(asOf.getTime() - Date.now()) < 60_000;
    if (isNow && this.memo && Date.now() - this.memo.at < MEMO_MS) return this.memo;

    const [markup, tax] = await Promise.all([
      this.prisma.markupRule.findMany({ where: { effectiveFrom: { lte: asOf }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: asOf } }] } }),
      this.prisma.taxRule.findMany({ where: { effectiveFrom: { lte: asOf }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: asOf } }] } }),
    ]);
    const loaded = {
      markup: markup.map((r) => ({ ...r, scope: r.scope as MarkupRule['scope'], kind: r.kind as MarkupRule['kind'] })),
      tax: tax.map((r) => ({ ...r, code: r.code as TaxRule['code'], region: r.region as TaxRule['region'] })),
    };
    if (isNow) this.memo = { at: Date.now(), ...loaded };
    return loaded;
  }

  /** Forget the rules loaded for "now": another service has just written new ones. */
  invalidate(): void {
    this.memo = undefined;
  }

  /** Our markup (bps of cost) on a product right now: the search ranking's "margin" signal. */
  async markupBpsFor(productType: string, productId: string, destinationId?: string): Promise<number> {
    const { markup } = await this.load();
    const rule = selectMarkupRule({ lineId: '', productType, productId, title: '', costPaise: 0, destinationId, isInternational: false }, markup, new Date());
    return rule && rule.kind === 'PERCENT' ? (rule.valueBps ?? 0) : 0;
  }

  async createMarkupRule(actor: AuthUser, input: MarkupRuleInput) {
    this.policy.assert(actor, 'pricing:write');
    if (input.kind === 'PERCENT' && (input.valueBps === undefined || input.valueBps < 0 || input.valueBps > 10_000)) {
      throw new AppError('VALIDATION_FAILED', 'valueBps must be 0-10000');
    }
    if (input.kind === 'FLAT' && (input.flatPaise === undefined || input.flatPaise < 0)) {
      throw new AppError('VALIDATION_FAILED', 'flatPaise must be >= 0');
    }
    if (input.scope === 'PRODUCT_TYPE' && !input.productType) throw new AppError('VALIDATION_FAILED', 'productType required');
    if (input.scope === 'DESTINATION' && !input.destinationId) throw new AppError('VALIDATION_FAILED', 'destinationId required');
    if (input.scope === 'ITEM' && !input.itemId) throw new AppError('VALIDATION_FAILED', 'itemId required');

    const effectiveFrom = this.effectiveFrom(input.effectiveFrom);
    const row = await this.prisma.inTransaction(async (tx) => {
      // Close the version this one supersedes (same scope + target).
      await tx.markupRule.updateMany({
        where: {
          scope: input.scope,
          productType: input.productType ?? null,
          destinationId: input.destinationId ?? null,
          itemId: input.itemId ?? null,
          agentId: input.agentId ?? null,
          effectiveTo: null,
          effectiveFrom: { lte: effectiveFrom },
        },
        data: { effectiveTo: effectiveFrom },
      });
      // `note` explains the change in the history; it is not a column on the rule itself.
      const { note: _note, ...columns } = input;
      const created = await tx.markupRule.create({
        data: { id: uuid7(), ...columns, priority: input.priority ?? 0, effectiveFrom, createdBy: actor.sub },
      });
      await this.audit.record({ actorId: actor.sub, action: 'pricing.markup.create', entityType: 'markup_rule', entityId: created.id, after: created }, tx);
      await this.revise(tx, 'MARKUP', created, 'created', actor, undefined, input.note);
      return created;
    });
    this.memo = undefined;
    return row;
  }

  async createTaxRule(actor: AuthUser, input: TaxRuleInput) {
    this.policy.assert(actor, 'pricing:write');
    if (input.rateBps < 0 || input.rateBps > 10_000) throw new AppError('VALIDATION_FAILED', 'rateBps must be 0-10000');
    const effectiveFrom = this.effectiveFrom(input.effectiveFrom);
    const region = input.region ?? 'ALL';
    const row = await this.prisma.inTransaction(async (tx) => {
      await tx.taxRule.updateMany({
        where: { code: input.code, productType: input.productType ?? null, region, effectiveTo: null, effectiveFrom: { lte: effectiveFrom } },
        data: { effectiveTo: effectiveFrom },
      });
      const { note: _taxNote, ...taxColumns } = input;
      const created = await tx.taxRule.create({ data: { id: uuid7(), ...taxColumns, region, effectiveFrom } });
      await this.audit.record({ actorId: actor.sub, action: 'pricing.tax.create', entityType: 'tax_rule', entityId: created.id, after: created }, tx);
      await this.revise(tx, 'TAX', created, 'created', actor, undefined, input.note);
      return created;
    });
    this.memo = undefined;
    return row;
  }

  /** The net-rate rules currently in force for one agent (newest first). */
  listForAgent(agentId: string) {
    return this.prisma.markupRule.findMany({ where: { agentId, effectiveTo: null }, orderBy: { effectiveFrom: 'desc' }, take: 200 });
  }

  /** Switches one net-rate rule off. Quotes already issued keep the price they were given. */
  async deactivateAgentRule(actor: AuthUser, agentId: string, ruleId: string) {
    this.policy.assert(actor, 'pricing:write');
    const { count } = await this.prisma.markupRule.updateMany({ where: { id: ruleId, agentId, active: true }, data: { active: false, effectiveTo: new Date() } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Rate not found');
    await this.audit.record({ actorId: actor.sub, action: 'pricing.markup.agent_deactivate', entityType: 'markup_rule', entityId: ruleId, after: { agentId } });
    this.memo = undefined;
  }

  async list() {
    const [markup, tax] = await Promise.all([
      // Partner (LEAD_PARTNER) rules have their own screen; showing them here would look like retail pricing.
      this.prisma.markupRule.findMany({ where: { audience: 'RETAIL' }, orderBy: { effectiveFrom: 'desc' }, take: 500 }),
      this.prisma.taxRule.findMany({ orderBy: { effectiveFrom: 'desc' }, take: 500 }),
    ]);
    return { markup, tax };
  }

  // -- changing a rule after it is live ---------------------------------------------------------------------------

  /**
   * The admin's "edit". A rule that is already pricing bookings is never rewritten: the old version is closed as of
   * now and a new one opens with the new numbers, so an invoice from last week still recomputes to what was charged.
   * The history ties the two together.
   */
  async supersedeMarkupRule(actor: AuthUser, id: string, input: MarkupRuleInput) {
    this.policy.assert(actor, 'pricing:write');
    const before = await this.prisma.markupRule.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Rule not found');
    const created = await this.createMarkupRule(actor, { ...input, note: input.note ?? `Replaced rule "${before.name}"` });
    // Closed explicitly: createMarkupRule only closes rules whose scope and target match the new one exactly.
    if (!before.effectiveTo || before.effectiveTo > created.effectiveFrom) {
      await this.prisma.markupRule.update({ where: { id }, data: { effectiveTo: created.effectiveFrom, active: false } });
    }
    const after = await this.prisma.markupRule.findUniqueOrThrow({ where: { id } });
    await this.revise(this.prisma, 'MARKUP', after, 'superseded', actor, before, `Replaced by ${created.id}`);
    this.memo = undefined;
    return created;
  }

  async supersedeTaxRule(actor: AuthUser, id: string, input: TaxRuleInput) {
    this.policy.assert(actor, 'pricing:write');
    const before = await this.prisma.taxRule.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Rule not found');
    const created = await this.createTaxRule(actor, { ...input, note: input.note ?? `Replaced rule "${before.name}"` });
    if (!before.effectiveTo || before.effectiveTo > created.effectiveFrom) {
      await this.prisma.taxRule.update({ where: { id }, data: { effectiveTo: created.effectiveFrom } });
    }
    const after = await this.prisma.taxRule.findUniqueOrThrow({ where: { id } });
    await this.revise(this.prisma, 'TAX', after, 'superseded', actor, before, `Replaced by ${created.id}`);
    this.memo = undefined;
    return created;
  }

  /**
   * The admin's "delete". The rule stops applying from now, but the row stays so prices already quoted under it can
   * still be explained. Deleting a rule that never took effect removes it outright, since nothing was priced by it.
   */
  async endMarkupRule(actor: AuthUser, id: string, note?: string) {
    this.policy.assert(actor, 'pricing:write');
    const before = await this.prisma.markupRule.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Rule not found');
    const now = new Date();
    if (before.effectiveFrom > now) {
      await this.prisma.markupRule.delete({ where: { id } });
      await this.audit.record({ actorId: actor.sub, action: 'pricing.markup.delete', entityType: 'markup_rule', entityId: id, before });
      this.memo = undefined;
      return { deleted: true as const };
    }
    const after = await this.prisma.markupRule.update({ where: { id }, data: { active: false, effectiveTo: now } });
    await this.revise(this.prisma, 'MARKUP', after, 'ended', actor, before, note);
    await this.audit.record({ actorId: actor.sub, action: 'pricing.markup.end', entityType: 'markup_rule', entityId: id, before, after });
    this.memo = undefined;
    return after;
  }

  async endTaxRule(actor: AuthUser, id: string, note?: string) {
    this.policy.assert(actor, 'pricing:write');
    const before = await this.prisma.taxRule.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Rule not found');
    const now = new Date();
    if (before.effectiveFrom > now) {
      await this.prisma.taxRule.delete({ where: { id } });
      await this.audit.record({ actorId: actor.sub, action: 'pricing.tax.delete', entityType: 'tax_rule', entityId: id, before });
      this.memo = undefined;
      return { deleted: true as const };
    }
    const after = await this.prisma.taxRule.update({ where: { id }, data: { effectiveTo: now } });
    await this.revise(this.prisma, 'TAX', after, 'ended', actor, before, note);
    await this.audit.record({ actorId: actor.sub, action: 'pricing.tax.end', entityType: 'tax_rule', entityId: id, before, after });
    this.memo = undefined;
    return after;
  }

  /** Puts an ended rule back in force, for a stop made by mistake. */
  async restoreMarkupRule(actor: AuthUser, id: string) {
    this.policy.assert(actor, 'pricing:write');
    const before = await this.prisma.markupRule.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Rule not found');
    const after = await this.prisma.markupRule.update({ where: { id }, data: { active: true, effectiveTo: null } });
    await this.revise(this.prisma, 'MARKUP', after, 'restored', actor, before);
    await this.audit.record({ actorId: actor.sub, action: 'pricing.markup.restore', entityType: 'markup_rule', entityId: id, after });
    this.memo = undefined;
    return after;
  }

  /** Every recorded change to one rule, newest first, with the person's name resolved. */
  async history(ruleType: 'MARKUP' | 'TAX', ruleId: string) {
    const rows = await this.prisma.pricingRuleRevision.findMany({ where: { ruleType, ruleId }, orderBy: { createdAt: 'desc' }, take: 100 });
    const ids = [...new Set(rows.map((r) => r.actorId).filter((i): i is string => !!i))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
    const by = new Map(users.map((u) => [u.id, u.name ?? u.email]));
    return rows.map((r) => ({ ...r, actorName: (r.actorId ? by.get(r.actorId) : null) ?? 'Someone' }));
  }

  /** Fields worth a before/after; the rest are bookkeeping that would only clutter the history. */
  private static readonly TRACKED = ['name', 'scope', 'productType', 'destinationId', 'itemId', 'kind', 'valueBps', 'flatPaise', 'rateBps', 'code', 'region', 'minPaise', 'maxPaise', 'priority', 'active', 'effectiveFrom', 'effectiveTo'];

  private async revise(
    db: PrismaService | Tx,
    ruleType: 'MARKUP' | 'TAX',
    after: Record<string, unknown>,
    action: string,
    actor: AuthUser,
    before?: Record<string, unknown> | null,
    note?: string,
  ) {
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    if (before) {
      for (const k of PricingRulesService.TRACKED) {
        if (!(k in after)) continue;
        if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) changed[k] = { from: before[k] ?? null, to: after[k] ?? null };
      }
    }
    await db.pricingRuleRevision.create({
      data: {
        id: uuid7(),
        ruleType,
        ruleId: after.id as string,
        action,
        actorId: actor.sub,
        snapshot: JSON.parse(JSON.stringify(after)),
        changed: before ? JSON.parse(JSON.stringify(changed)) : undefined,
        note: note ?? null,
      },
    });
  }

  /** Rules may only take effect from now on: a rule can never rewrite already-quoted prices. */
  private effectiveFrom(input?: string): Date {
    const d = input ? new Date(input) : new Date();
    if (Number.isNaN(d.getTime())) throw new AppError('VALIDATION_FAILED', 'Invalid effectiveFrom');
    if (d.getTime() < Date.now() - 60_000) throw new AppError('VALIDATION_FAILED', 'effectiveFrom cannot be in the past');
    return d;
  }
}
