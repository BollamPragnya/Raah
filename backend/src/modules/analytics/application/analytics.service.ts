import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { BUILT_IN_EVENTS, checkPropSpecs, clampTimestamp, EventEnvelope, EventSpec, validateProps, Violation } from '../domain/events';
import { EVENT_SINK, EventSink } from '../infrastructure/sinks';

export interface IncomingEvent {
  name: string;
  version?: number;
  ts?: string;
  sessionId?: string;
  props?: Record<string, unknown>;
}

export interface IngestContext {
  anonId: string;
  userId?: string;
  ip?: string;
  userAgent?: string;
  /** What the person has agreed to, as sent by the consent banner. */
  consent: { analytics: boolean; ads?: boolean };
  /** Ad-click identifiers; only kept when ads consent is on. */
  attribution?: Record<string, string>;
}

export interface IngestResult {
  accepted: number;
  dropped: number;
  rejected: Array<{ index: number; name: string; violations: Violation[] }>;
}

const MAX_BATCH = 50;

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);
  private specs?: { at: number; map: Map<string, EventSpec> };

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EVENT_SINK) private readonly sink: EventSink,
    private readonly audit: AuditService,
  ) {}

  /**
   * One typed pipeline for web and app. No analytics consent = nothing is
   * stored (not even anonymised); unknown events and malformed props are
   * rejected individually so one bad event never loses the rest of the batch.
   */
  async ingest(events: IncomingEvent[], ctx: IngestContext): Promise<IngestResult> {
    if (events.length === 0 || events.length > MAX_BATCH) throw new AppError('VALIDATION_FAILED', `Send 1-${MAX_BATCH} events per request`);
    if (ctx.userId) await this.rememberConsent(ctx);
    if (!ctx.consent.analytics) return { accepted: 0, dropped: events.length, rejected: [] };

    const now = new Date();
    const specs = await this.eventSpecs();
    const ok: EventEnvelope[] = [];
    const rejected: IngestResult['rejected'] = [];

    events.forEach((e, index) => {
      const spec = specs.get(`${e.name}@${e.version ?? this.latestVersion(specs, e.name)}`);
      if (!spec) return void rejected.push({ index, name: e.name, violations: [{ prop: '*', problem: 'unknown event or version' }] });
      const violations = validateProps(spec, e.props ?? {});
      if (violations.length) return void rejected.push({ index, name: e.name, violations });
      ok.push({
        eventId: uuid7(),
        name: spec.name,
        version: spec.version,
        ts: clampTimestamp(e.ts, now),
        receivedAt: now.toISOString(),
        anonId: ctx.anonId,
        sessionId: e.sessionId,
        userId: ctx.userId,
        props: e.props ?? {},
        // IP is never stored raw: a daily-salted hash still lets us count unique visitors per day.
        ctx: { ipHash: ctx.ip ? createHash('sha256').update(`${now.toISOString().slice(0, 10)}|${ctx.ip}`).digest('hex').slice(0, 16) : undefined, ua: ctx.userAgent?.slice(0, 200) },
      });
    });

    if (ok.length) await this.sink.write(ok);
    return { accepted: ok.length, dropped: 0, rejected };
  }

  /** Server-side events (purchase, experiment exposure) bypass the browser but obey the same consent. */
  async track(name: string, props: Record<string, unknown>, who: { anonId: string; userId?: string }): Promise<void> {
    const consent = who.userId ? await this.prisma.consentRecord.findUnique({ where: { userId: who.userId } }) : null;
    if (!consent?.analytics) return;
    await this.ingest([{ name, props }], { anonId: who.anonId, userId: who.userId, consent: { analytics: true, ads: consent.ads } });
  }

  // -- consent -----------------------------------------------------------------------

  async setConsent(userId: string, input: { analytics: boolean; ads: boolean }) {
    const row = await this.prisma.consentRecord.upsert({
      where: { userId },
      create: { userId, ...input },
      // Withdrawing ads consent deletes the click identifiers we were holding.
      update: { ...input, ...(input.ads ? {} : { attribution: Prisma.JsonNull }) },
    });
    return { analytics: row.analytics, ads: row.ads };
  }

  async getConsent(userId: string) {
    const row = await this.prisma.consentRecord.findUnique({ where: { userId } });
    return { analytics: row?.analytics ?? false, ads: row?.ads ?? false };
  }

  private async rememberConsent(ctx: IngestContext): Promise<void> {
    const ads = ctx.consent.ads === true;
    const hasAttribution = ads && ctx.attribution && Object.keys(ctx.attribution).length > 0;
    await this.prisma.consentRecord.upsert({
      where: { userId: ctx.userId! },
      create: { userId: ctx.userId!, analytics: ctx.consent.analytics, ads, attribution: hasAttribution ? (ctx.attribution as Prisma.InputJsonValue) : undefined },
      update: { analytics: ctx.consent.analytics, ads, ...(hasAttribution ? { attribution: ctx.attribution as Prisma.InputJsonValue } : ads ? {} : { attribution: Prisma.JsonNull }) },
    });
  }

  // -- schema registry ---------------------------------------------------------------------

  /** Built-in contracts plus any admin-registered events (name@version -> spec). */
  private async eventSpecs(): Promise<Map<string, EventSpec>> {
    if (this.specs && Date.now() - this.specs.at < 60_000) return this.specs.map;
    const map = new Map<string, EventSpec>(BUILT_IN_EVENTS.map((e) => [`${e.name}@${e.version}`, e]));
    const rows = await this.prisma.analyticsEventSchema.findMany();
    for (const r of rows) {
      const key = `${r.name}@${r.version}`;
      // A disabled event (built-in or custom) is unknown to ingestion; a built-in's row only switches it off.
      if (!r.active) map.delete(key);
      else if (!BUILT_IN_EVENTS.some((e) => e.name === r.name && e.version === r.version)) map.set(key, { name: r.name, version: r.version, props: r.jsonSchema as unknown as EventSpec['props'] });
    }
    this.specs = { at: Date.now(), map };
    return map;
  }

  private latestVersion(specs: Map<string, EventSpec>, name: string): number {
    return Math.max(0, ...[...specs.values()].filter((s) => s.name === name).map((s) => s.version));
  }

  /** K25: create (or re-define) a custom event. Every change is written to the audit log. */
  async registerEvent(spec: EventSpec, actorId: string, enabled = true) {
    const problems = checkPropSpecs(spec.props);
    if (problems.length) throw new AppError('VALIDATION_FAILED', problems.join('; '));
    if (BUILT_IN_EVENTS.some((e) => e.name === spec.name && e.version === spec.version)) throw new AppError('CONFLICT', 'That event version is built in and cannot be redefined');
    const before = await this.prisma.analyticsEventSchema.findUnique({ where: { name_version: { name: spec.name, version: spec.version } } });
    const row = await this.prisma.analyticsEventSchema.upsert({
      where: { name_version: { name: spec.name, version: spec.version } },
      create: { id: uuid7(), name: spec.name, version: spec.version, jsonSchema: spec.props as unknown as Prisma.InputJsonValue, active: enabled },
      update: { jsonSchema: spec.props as unknown as Prisma.InputJsonValue, active: enabled },
    });
    this.specs = undefined;
    await this.audit.record({ actorId, action: before ? 'analytics.event.updated' : 'analytics.event.created', entityType: 'analytics_event', entityId: row.id, before: before ? { props: before.jsonSchema, enabled: before.active } : undefined, after: { name: row.name, version: row.version, props: spec.props, enabled: row.active } });
    return this.view(row.name, row.version);
  }

  /** K25: change a custom event's properties and/or switch an event on or off. Built-ins can only be switched. */
  async updateEvent(name: string, version: number, patch: { props?: EventSpec['props']; enabled?: boolean }, actorId: string) {
    const builtIn = BUILT_IN_EVENTS.find((e) => e.name === name && e.version === version);
    const row = await this.prisma.analyticsEventSchema.findUnique({ where: { name_version: { name, version } } });
    if (!builtIn && !row) throw new AppError('NOT_FOUND', 'Unknown event');
    if (patch.props !== undefined) {
      if (builtIn) throw new AppError('CONFLICT', 'A built-in event contract cannot be edited; register a new version instead');
      const problems = checkPropSpecs(patch.props);
      if (problems.length) throw new AppError('VALIDATION_FAILED', problems.join('; '));
    }
    const wasEnabled = row ? row.active : true;
    const enabled = patch.enabled ?? wasEnabled;
    const saved = await this.prisma.analyticsEventSchema.upsert({
      where: { name_version: { name, version } },
      create: { id: uuid7(), name, version, jsonSchema: (builtIn?.props ?? {}) as unknown as Prisma.InputJsonValue, active: enabled },
      update: { ...(patch.props !== undefined ? { jsonSchema: patch.props as unknown as Prisma.InputJsonValue } : {}), active: enabled },
    });
    this.specs = undefined;
    await this.audit.record({
      actorId,
      action: patch.enabled !== undefined && patch.enabled !== wasEnabled && patch.props === undefined ? (enabled ? 'analytics.event.enabled' : 'analytics.event.disabled') : 'analytics.event.updated',
      entityType: 'analytics_event',
      entityId: saved.id,
      before: { name, version, enabled: wasEnabled, ...(patch.props !== undefined && row ? { props: row.jsonSchema } : {}) },
      after: { name, version, enabled, ...(patch.props !== undefined ? { props: patch.props } : {}) },
    });
    return this.view(name, version);
  }

  /** The catalogue: built-in and custom events with their switch state. */
  async catalog() {
    const rows = await this.prisma.analyticsEventSchema.findMany();
    const state = new Map(rows.map((r) => [`${r.name}@${r.version}`, r]));
    const out = BUILT_IN_EVENTS.map((e) => ({ name: e.name, version: e.version, props: e.props, builtIn: true, enabled: state.get(`${e.name}@${e.version}`)?.active ?? true, updatedAt: null as Date | null }));
    for (const r of rows) {
      if (BUILT_IN_EVENTS.some((e) => e.name === r.name && e.version === r.version)) continue;
      out.push({ name: r.name, version: r.version, props: r.jsonSchema as unknown as EventSpec['props'], builtIn: false, enabled: r.active, updatedAt: r.createdAt });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name) || a.version - b.version);
  }

  private async view(name: string, version: number) {
    return (await this.catalog()).find((e) => e.name === name && e.version === version)!;
  }
}
