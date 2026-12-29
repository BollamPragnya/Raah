import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomInt } from 'node:crypto';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { BookingFacade } from '../../booking';
import { IdentityDirectory, normalizePhone } from '../../identity';
import { Consultant, inTeam, isOnShift, pickConsultant, teamFor } from '../domain/assignment';
import { OPEN_STATUSES, findOpenMatch, selectionKey } from '../domain/dedupe';
import { DEFAULT_CALENDAR, TeamCalendar, dueEscalation, policyFor, promisedMinutes, timerTimes } from '../domain/sla';

export type LeadSource = 'WEB_FORM' | 'CALLBACK' | 'WHATSAPP' | 'MISSED_CALL' | 'CUSTOMISER' | 'ZERO_RESULT' | 'SERVICE_ENQUIRY' | 'BOOKING_ENQUIRY' | 'CLUB_ENQUIRY' | 'MANUAL';
export type LeadChannel = 'WEB' | 'WHATSAPP' | 'PHONE' | 'CHAT' | 'STAFF';

/** Version of the consent wording the storefront forms show; stored on every request that carries consent. */
export const CONSENT_VERSION = 'v1-2026-10';
/** A request can be parked for a follow-up this many times, at most this many days ahead, before it must be closed. */
export const MAX_FOLLOW_UPS = 3;
export const MAX_FOLLOW_UP_DAYS = 14;
/** "They will get back to us" closes on its own after at most this many days of silence. */
export const MAX_WAIT_FOR_CUSTOMER_DAYS = 7;
/** Unanswered calls (the first and last at least this far apart) after which a request closes as not reachable. */
export const NO_ANSWER_TRIES = 2;
const NO_ANSWER_SPACING_MS = 2 * 60 * 60_000;
export const LOSS_REASONS = ['PRICE', 'DATES_UNAVAILABLE', 'CHOSE_COMPETITOR', 'NOT_REACHABLE', 'JUST_BROWSING', 'BOOKED_ELSEWHERE', 'OTHER'] as const;
export type LossReason = (typeof LOSS_REASONS)[number];

export interface CaptureLeadInput {
  phone: string;
  name?: string;
  email?: string;
  source: LeadSource;
  channel?: LeadChannel;
  destinationInterest?: string;
  productType?: string;
  productId?: string;
  productTitle?: string;
  productUrl?: string;
  selection?: Record<string, unknown>;
  travelFrom?: string;
  travelTo?: string;
  datesFlexible?: boolean;
  originCity?: string;
  tripType?: string;
  language?: string;
  travellers?: number;
  budgetPaise?: number;
  budgetMinPaise?: number;
  budgetMaxPaise?: number;
  notes?: string;
  userId?: string;
  /** One per form submission: a double click or retry with the same key is saved once. */
  idempotencyKey?: string;
  /** The customer ticked the consent box (storefront forms). */
  consent?: boolean;
  /** Staff-created request: owned by this consultant instead of routed. */
  ownerId?: string;
}

export interface CaptureResult {
  leadId: string;
  reference: string;
  duplicate: boolean;
  /** Minutes we promise to call back within (working minutes for holiday enquiries). */
  promiseMinutes: number;
}

const OPEN = [...OPEN_STATUSES] as Array<'NEW' | 'CONTACTED' | 'QUOTED'>;
const DAY = 86_400_000;
/** No 0/O/1/I: references are read out on the phone. */
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CACHE_MS = 30_000;

/** Two routers picked the same consultant from the same numbers: re-read and pick again. */
class RoutingClash extends Error {}

const newReference = (at: Date): string => `EQ-${String(at.getUTCFullYear()).slice(2)}-${Array.from({ length: 7 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join('')}`;
const dateOnly = (s?: string): Date | undefined => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : undefined);
const channelFor = (source: LeadSource): LeadChannel => (source === 'WHATSAPP' ? 'WHATSAPP' : source === 'MISSED_CALL' ? 'PHONE' : source === 'MANUAL' ? 'STAFF' : 'WEB');
const describe = (i: { productTitle?: string | null; destinationInterest?: string | null }) => i.productTitle ?? i.destinationInterest ?? 'a trip';

@Injectable()
export class LeadService implements OnModuleInit {
  private readonly logger = new Logger(LeadService.name);
  private calendars?: { at: number; byTeam: Map<string, TeamCalendar & { name: string }> };
  private managerCache?: { at: number; ids: string[] };
  private consultantCache?: { at: number; ids: string[] };
  private sweeping?: Promise<void>;
  private sweepAgain = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: IdentityDirectory,
    private readonly outbox: OutboxService,
    private readonly queues: QueueService,
    private readonly policy: PolicyService,
    private readonly audit: AuditService,
    private readonly scheduled: ScheduledJobs,
    private readonly bookings: BookingFacade,
  ) {}

  onModuleInit(): void {
    // Every 15 seconds: escalate late requests and give queued ones an owner as soon as someone has room.
    this.scheduled.register('crm.sla-timers', '*/15 * * * * *', async () => {
      await this.runSlaTimers();
    });
  }

  // -- capture ------------------------------------------------------------------

  /**
   * One entry point for every channel. Finds the customer, then either adds the ask to the customer's matching OPEN
   * request (same trip) or opens a new trip request with its own reference and clock. Routing happens after, in the
   * `lead.created` handler, so the customer never waits for it. A per-customer lock makes two simultaneous asks
   * (double click, form + WhatsApp) resolve one after the other.
   */
  async capture(input: CaptureLeadInput): Promise<CaptureResult> {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new AppError('VALIDATION_FAILED', 'Enter a valid mobile number');
    const name = input.name?.trim().replace(/\s+/gu, ' ');
    if ((input.source === 'CALLBACK' || input.source === 'ZERO_RESULT') && (!name || name.length > 80 || !/^\p{L}[\p{L}\p{M}]*(?: \p{L}[\p{L}\p{M}]*)*$/u.test(name))) {
      throw new AppError('VALIDATION_FAILED', 'Enter your name using letters and spaces only');
    }
    const destinationInterest = input.destinationInterest?.trim();
    if (input.source === 'CALLBACK' && !destinationInterest) throw new AppError('VALIDATION_FAILED', 'Enter where you would like to go');
    if (input.source === 'CALLBACK' && (!Number.isInteger(input.travellers) || input.travellers! < 1 || input.travellers! > 100)) {
      throw new AppError('VALIDATION_FAILED', 'Enter a whole number of travellers from 1 to 100');
    }
    if (input.source === 'CALLBACK' && input.consent !== true) throw new AppError('VALIDATION_FAILED', 'Consent is required for a callback request');
    const now = new Date();
    const source = input.source;

    // The request belongs to the number on it. Someone signed in asking for another number does not become its owner.
    const signedIn = input.userId ? await this.directory.getContact(input.userId) : undefined;
    const userId = signedIn && (!signedIn.phone || signedIn.phone === phone) ? signedIn.userId : (await this.directory.findByPhone(phone))?.userId;
    const team = teamFor(source);
    const cal = await this.calendar(team);
    const sel = selectionKey(input.selection);
    const fields = {
      name: name || undefined,
      email: input.email?.trim().toLowerCase() || undefined,
      destinationInterest: destinationInterest || input.productTitle?.trim() || undefined,
      productType: input.productType,
      productId: input.productId,
      productTitle: input.productTitle?.trim() || undefined,
      productUrl: input.productUrl,
      selection: input.selection ? (input.selection as Prisma.InputJsonValue) : undefined,
      travelFrom: dateOnly(input.travelFrom),
      travelTo: dateOnly(input.travelTo),
      datesFlexible: input.datesFlexible,
      originCity: input.originCity?.trim() || undefined,
      tripType: input.tripType,
      language: input.language,
      travellers: input.travellers,
      budgetPaise: input.budgetPaise ?? input.budgetMaxPaise,
      budgetMinPaise: input.budgetMinPaise,
      budgetMaxPaise: input.budgetMaxPaise,
    };

    const result = await this.prisma.inTransaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead:${phone}`}))::text AS locked`;
      if (input.idempotencyKey) {
        const seen = await tx.leadSubmission.findUnique({ where: { key: input.idempotencyKey }, include: { lead: true } });
        if (seen) return { lead: seen.lead, duplicate: true };
      }
      const existing = await tx.lead.findMany({
        where: { OR: [{ phone }, ...(userId ? [{ userId }] : [])], status: { in: OPEN }, dedupeOfId: null, createdAt: { gte: new Date(now.getTime() - 7 * DAY) } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      const match = findOpenMatch(
        { source, productType: input.productType, productId: input.productId, destinationInterest: fields.destinationInterest, selectionKey: sel },
        existing.map((l) => ({ ...l, selectionKey: selectionKey(l.selection) })),
        now,
      );
      if (match) {
        const lead = existing.find((l) => l.id === match.id)!;
        const what = [`Asked again via ${source}`, input.productTitle ?? input.destinationInterest, input.notes].filter(Boolean).join(': ');
        await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'REQUEST', note: what.slice(0, 2000), data: { source, productType: input.productType, productId: input.productId, productUrl: input.productUrl, selection: input.selection ?? null } as Prisma.InputJsonValue } });
        // Fill in what we did not know yet; never overwrite what the customer or a consultant already gave.
        const fill: Prisma.LeadUncheckedUpdateInput = { updatedAt: now };
        for (const [k, v] of Object.entries({ ...fields, userId, consentAt: input.consent ? now : undefined, consentVersion: input.consent ? CONSENT_VERSION : undefined })) {
          if (v !== undefined && (lead as Record<string, unknown>)[k] == null) (fill as Record<string, unknown>)[k] = v;
        }
        // The customer came back on their own: a parked request is live again, and its owner hears about it.
        const woke = !!lead.followUpAt && lead.followUpAt > now;
        if (woke) Object.assign(fill, { followUpAt: null, followUpKind: null, followUpNotifiedAt: null }); // live again
        await tx.lead.update({ where: { id: lead.id }, data: fill });
        if (input.idempotencyKey) await tx.leadSubmission.create({ data: { key: input.idempotencyKey, leadId: lead.id, merged: true } });
        return { lead, duplicate: true, woke };
      }

      const id = uuid7();
      const { dueAt, secondDueAt, policy } = timerTimes(now, source, cal);
      const lead = await tx.lead.create({
        data: {
          id,
          reference: newReference(now),
          phone,
          ...fields,
          source,
          channel: input.channel ?? channelFor(source),
          team,
          priority: source === 'BOOKING_ENQUIRY' ? 'HIGH' : 'NORMAL',
          notes: input.notes,
          userId,
          assigneeId: input.ownerId,
          consentAt: input.consent ? now : undefined,
          consentVersion: input.consent ? CONSENT_VERSION : undefined,
          // One write: the request, its first history line, its clock (it starts now, whether or not anyone is free)
          // and the submission key that makes a retry a no-op.
          activities: { create: { id: uuid7(), type: 'NOTE', note: `Request received via ${source}${fields.productTitle ? `: ${fields.productTitle}` : ''}` } },
          slaTimers: { create: { id: uuid7(), policy, dueAt, secondDueAt } },
          ...(input.idempotencyKey ? { submissions: { create: { key: input.idempotencyKey } } } : {}),
        },
      });
      await this.outbox.publish(tx, { name: 'lead.created', payload: { leadId: id, source }, aggregateType: 'lead', aggregateId: id });
      return { lead, duplicate: false };
    });

    const reference = result.lead.reference ?? '';
    if ('woke' in result && result.woke && result.lead.assigneeId) {
      await this.backIntoPool({ ...result.lead, assigneeId: result.lead.assigneeId }, new Date(), 'The customer asked again on the website').catch((e: Error) => this.logger.warn(`could not put ${reference} back into a pool: ${e.message}`));
    }
    if (!result.duplicate) await this.acknowledge(result.lead, reference).catch((e: Error) => this.logger.warn(`acknowledgement for ${reference} not queued: ${e.message}`));
    return { leadId: result.lead.id, reference, duplicate: result.duplicate, promiseMinutes: promisedMinutes(result.lead.source) };
  }

  /** "We have your request EQ-…, we will call within N minutes" by SMS (DLT template) and email: one message per channel, never twice. */
  private async acknowledge(lead: { phone: string; email: string | null; name: string | null; userId: string | null; source: string; destinationInterest: string | null; productTitle: string | null }, reference: string) {
    const data = { name: lead.name ?? 'there', reference, minutes: promisedMinutes(lead.source), about: describe(lead) };
    const jobs: NotificationJob[] = [{ kind: 'direct', channel: 'SMS', to: lead.phone, templateKey: 'lead.received', data, userId: lead.userId ?? undefined, critical: true }];
    if (lead.email) jobs.push({ kind: 'direct', channel: 'EMAIL', to: lead.email, templateKey: 'lead.received', data, userId: lead.userId ?? undefined, critical: true });
    for (const j of jobs) await this.queues.add(QUEUES.NOTIFICATIONS, 'lead.received', j);
  }

  // -- assignment ------------------------------------------------------------------

  /**
   * Gives an open request an owner: same team, skills, shift, room under their limit; the customer's previous
   * consultant first. Lock-free and safe to run in parallel on many workers: the request is claimed only if it still
   * has no owner (so two routers never both assign it), and the consultant only if nobody picked them since we read
   * the numbers (compare-and-set on `lastAssignedAt`; on a clash we re-read and pick again). With nobody free the
   * request waits in the team queue; its clock keeps running.
   */
  async assign(leadId: string, opts: { exclude?: string[]; actorId?: string; reassign?: boolean; fromQueue?: boolean } = {}): Promise<{ consultantId?: string; queued: boolean; held?: boolean }> {
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead || !OPEN.includes(lead.status as never)) return { queued: false };
    if (lead.assigneeId && !opts.reassign) return { consultantId: lead.assigneeId, queued: false };
    // First come, first served: while older requests of this team wait, a new one joins the back of the queue instead
    // of taking a slot that frees up. The sweep then routes the queue in order (a manager's explicit action skips this).
    if (!opts.reassign && !opts.actorId && !opts.fromQueue) {
      const ahead = await this.prisma.lead.count({ where: { id: { not: leadId }, team: lead.team, assigneeId: null, status: { in: OPEN }, createdAt: { lt: lead.createdAt } } });
      if (ahead > 0) {
        const already = await this.prisma.leadActivity.count({ where: { leadId, type: 'QUEUED' } });
        if (!already) await this.prisma.leadActivity.create({ data: { id: uuid7(), leadId, type: 'QUEUED', note: `Waiting in the ${lead.team} queue behind ${ahead} earlier request${ahead === 1 ? '' : 's'}` } });
        void this.sweep();
        return { queued: true };
      }
    }
    // Whoever let this request run out of time (level 2) does not get it back from the queue, unless nobody else in
    // the team could ever take it.
    const missed = (await this.prisma.leadActivity.findMany({ where: { leadId, type: 'ESCALATED' }, select: { data: true } }))
      .map((a) => (a.data as { from?: string } | null)?.from)
      .filter((id): id is string => !!id);
    // A due follow-up waiting for a new owner goes back to the consultant who had it, if they free up first.
    const lastOwner = lead.followUpAt && !lead.assigneeId ? ((await this.prisma.leadActivity.findFirst({ where: { leadId, type: 'ASSIGNED' }, orderBy: { createdAt: 'desc' }, select: { data: true } }))?.data as { consultantId?: string } | null)?.consultantId : undefined;
    const preferredId = lastOwner ?? (await this.previousOwner(lead));
    const claim: Prisma.LeadWhereInput = opts.reassign ? { id: leadId, assigneeId: lead.assigneeId } : { id: leadId, assigneeId: null };

    let outcome: { consultantId?: string; queued: boolean; skipped?: boolean } = { queued: false };
    for (let attempt = 0; attempt < 6; attempt++) {
      const pool = await this.pool(this.prisma);
      const others = pool.some((c) => c.active && inTeam(c, lead.team) && !missed.includes(c.userId) && !(opts.exclude ?? []).includes(c.userId));
      const exclude = [...(opts.exclude ?? []), ...(others ? missed : [])];
      const choice = pickConsultant(pool, { destination: lead.destinationInterest, language: lead.language, team: lead.team, preferredId: preferredId && !exclude.includes(preferredId) ? preferredId : undefined }, new Date(), exclude);
      const before = choice ? pool.find((c) => c.userId === choice.consultantId)!.lastAssignedAt : null;
      try {
        outcome = await this.prisma.inTransaction(async (tx) => {
          if (!choice) {
            // Already waiting (a queue sweep or a repeat routing attempt): nothing new to record.
            if (!opts.reassign && !lead.assigneeId && (await tx.leadActivity.count({ where: { leadId, type: 'QUEUED' } })) > 0) return { queued: true };
            const moved = await tx.lead.updateMany({ where: claim, data: { assigneeId: null } });
            if (moved.count === 0) return { queued: false, skipped: true };
            await tx.leadActivity.create({ data: { id: uuid7(), leadId, type: 'QUEUED', note: `Waiting in the ${lead.team} queue: no consultant has room right now`, actorId: opts.actorId } });
            return { queued: true };
          }
          const claimed = await tx.lead.updateMany({ where: claim, data: { assigneeId: choice.consultantId } });
          if (claimed.count === 0) return { queued: false, skipped: true }; // someone else routed it meanwhile
          const taken = await tx.consultantProfile.updateMany({ where: { userId: choice.consultantId, lastAssignedAt: before }, data: { lastAssignedAt: new Date() } });
          if (taken.count === 0) throw new RoutingClash();
          if (opts.reassign && !lead.firstResponseAt) await this.restartClock(tx, lead);
          const why = { 'returning-customer': 'returning customer, back to their consultant', skills: 'free, matching skills', 'on-shift': 'free' }[choice.reason];
          await tx.leadActivity.create({ data: { id: uuid7(), leadId, type: 'ASSIGNED', note: `Assigned (${why})`, actorId: opts.actorId, data: { consultantId: choice.consultantId, reason: choice.reason } } });
          await this.outbox.publish(tx, { name: 'lead.assigned', payload: { leadId, assigneeId: choice.consultantId }, aggregateType: 'lead', aggregateId: leadId });
          return { consultantId: choice.consultantId, queued: false };
        });
        break;
      } catch (e) {
        if (!(e instanceof RoutingClash) || attempt === 5) throw e;
      }
    }

    if (outcome.skipped) {
      const now = await this.prisma.lead.findUnique({ where: { id: leadId }, select: { assigneeId: true } });
      return { consultantId: now?.assigneeId ?? undefined, queued: !now?.assigneeId };
    }
    if (outcome.consultantId) {
      const job: NotificationJob = { kind: 'event', event: 'lead.assigned', userId: outcome.consultantId, data: { leadName: lead.name ?? lead.phone, reference: lead.reference, source: lead.source, destination: describe(lead), minutes: policyFor(lead.source).firstMinutes } };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'lead.assigned', job);
    }
    // Waiting is normal with one request per consultant: managers hear about it only when the response clock runs out.
    // `held`: kept away from the consultant who missed it; others may still take it, so a queue sweep goes on.
    return { consultantId: outcome.consultantId, queued: outcome.queued, held: outcome.queued && missed.length > 0 };
  }

  /** The consultant who last served this customer (by account or phone), if any. */
  private async previousOwner(lead: { id: string; phone: string; userId: string | null }): Promise<string | undefined> {
    const prev = await this.prisma.lead.findFirst({
      where: { id: { not: lead.id }, assigneeId: { not: null }, OR: [{ phone: lead.phone }, ...(lead.userId ? [{ userId: lead.userId }] : [])] },
      orderBy: { createdAt: 'desc' },
      select: { assigneeId: true },
    });
    return prev?.assigneeId ?? undefined;
  }

  /** Consultants with their profile and how many open requests each holds right now. */
  private async pool(tx: Tx | PrismaService): Promise<Consultant[]> {
    const ids = await this.consultantIds();
    if (ids.length === 0) return [];
    // Profiles first, counts second: a routing that committed in between then shows up in the counts (or fails the
    // compare-and-set on lastAssignedAt), never as a fresh lastAssignedAt next to a stale count, which would overfill.
    const profiles = await tx.consultantProfile.findMany({ where: { userId: { in: ids } } });
    // Requests parked for a follow-up wait on the customer, not the consultant: they take a slot again only once the
    // job has put them back into a pool (followUpNotifiedAt), never in the seconds between "due" and that decision.
    const counts = await tx.lead.groupBy({ by: ['assigneeId'], where: { assigneeId: { in: ids }, status: { in: OPEN }, OR: [{ followUpAt: null }, { followUpNotifiedAt: { not: null } }] }, _count: { _all: true } });
    const open = new Map(counts.map((c) => [c.assigneeId, c._count._all]));
    return profiles.map((p) => ({ ...p, openCount: open.get(p.userId) ?? 0 }));
  }

  /** Staff with the Consultant role (cached briefly); a profile is created once for anyone who lacks one. */
  private async consultantIds(): Promise<string[]> {
    if (this.consultantCache && Date.now() - this.consultantCache.at < CACHE_MS) return this.consultantCache.ids;
    const staff = await this.directory.listStaffByRole('CONSULTANT');
    const ids = staff.map((s) => s.userId);
    if (ids.length) await this.prisma.consultantProfile.createMany({ data: ids.map((userId) => ({ userId, workDays: [1, 2, 3, 4, 5, 6] })), skipDuplicates: true });
    this.consultantCache = { at: Date.now(), ids };
    return ids;
  }

  private async restartClock(tx: Tx, lead: { id: string; source: string; team: string }) {
    const { dueAt, secondDueAt, policy } = timerTimes(new Date(), lead.source, await this.calendar(lead.team));
    await tx.slaTimer.updateMany({ where: { leadId: lead.id, satisfiedAt: null }, data: { satisfiedAt: new Date() } });
    await tx.slaTimer.create({ data: { id: uuid7(), leadId: lead.id, policy, dueAt, secondDueAt } });
  }

  async reassign(actor: AuthUser, leadId: string, toUserId?: string): Promise<{ assigneeId: string | null; assigneeName: string | null; queued: boolean }> {
    this.policy.assert(actor, 'lead:update', { assigneeId: null });
    const lead = await this.mustFind(leadId);
    if (!toUserId) {
      const r = await this.assign(leadId, { exclude: lead.assigneeId ? [lead.assigneeId] : [], actorId: actor.sub, reassign: true });
      if (lead.assigneeId && r.consultantId !== lead.assigneeId) void this.sweep();
      const owner = r.consultantId ?? (r.queued ? null : lead.assigneeId);
      return { assigneeId: owner, assigneeName: owner ? ((await this.directory.getContact(owner))?.name ?? null) : null, queued: r.queued };
    }
    const staff = await this.directory.getContact(toUserId);
    if (!staff) throw new AppError('NOT_FOUND', 'Assignee not found');
    await this.prisma.consultantProfile.upsert({ where: { userId: toUserId }, create: { userId: toUserId, workDays: [1, 2, 3, 4, 5, 6] }, update: {} });
    await this.prisma.inTransaction(async (tx) => {
      await tx.lead.update({ where: { id: leadId }, data: { assigneeId: toUserId } });
      if (!lead.firstResponseAt) await this.restartClock(tx, lead);
      await tx.leadActivity.create({ data: { id: uuid7(), leadId, type: 'ASSIGNED', note: 'Manually assigned', actorId: actor.sub, data: { consultantId: toUserId } } });
      await this.outbox.publish(tx, { name: 'lead.assigned', payload: { leadId, assigneeId: toUserId }, aggregateType: 'lead', aggregateId: leadId });
    });
    await this.audit.record({ actorId: actor.sub, action: 'crm.lead.reassign', entityType: 'lead', entityId: leadId, before: { assigneeId: lead.assigneeId }, after: { assigneeId: toUserId } });
    if (lead.assigneeId && lead.assigneeId !== toUserId) void this.sweep();
    return { assigneeId: toUserId, assigneeName: staff.name ?? staff.email ?? null, queued: false };
  }

  async bulkReassign(actor: AuthUser, leadIds: string[], toUserId?: string) {
    this.policy.assert(actor, 'lead:update', { assigneeId: null });
    const results: Array<{ id: string; success: boolean; error?: string }> = [];
    for (const leadId of leadIds) {
      try {
        await this.reassign(actor, leadId, toUserId);
        results.push({ id: leadId, success: true });
      } catch (err: any) {
        results.push({ id: leadId, success: false, error: err.message });
      }
    }
    return { reassigned: results.filter((r) => r.success).length, results };
  }

  async editLead(
    actor: AuthUser,
    leadId: string,
    input: {
      name?: string;
      phone?: string;
      email?: string;
      destinationInterest?: string;
      travellers?: number;
      budgetPaise?: number;
      travelFrom?: string;
      travelTo?: string;
      notes?: string;
    },
  ) {
    this.policy.assert(actor, 'lead:update', { assigneeId: null });
    const lead = await this.mustFind(leadId);
    const data: Prisma.LeadUpdateInput = {};
    if (input.name !== undefined) data.name = input.name.trim() || null;
    if (input.phone !== undefined) {
      const phone = normalizePhone(input.phone);
      if (phone) data.phone = phone;
    }
    if (input.email !== undefined) data.email = input.email.trim().toLowerCase() || null;
    if (input.destinationInterest !== undefined) data.destinationInterest = input.destinationInterest.trim() || null;
    if (input.travellers !== undefined) data.travellers = input.travellers;
    if (input.budgetPaise !== undefined) {
      data.budgetPaise = input.budgetPaise;
      data.budgetMaxPaise = input.budgetPaise;
    }
    if (input.travelFrom !== undefined) data.travelFrom = dateOnly(input.travelFrom);
    if (input.travelTo !== undefined) data.travelTo = dateOnly(input.travelTo);
    if (input.notes !== undefined) data.notes = input.notes.trim() || null;

    const updated = await this.prisma.lead.update({
      where: { id: leadId },
      data,
    });

    await this.audit.record({
      actorId: actor.sub,
      action: 'crm.lead.update',
      entityType: 'lead',
      entityId: leadId,
      before: {
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
        destinationInterest: lead.destinationInterest,
        travellers: lead.travellers,
        budgetPaise: lead.budgetPaise,
        travelFrom: lead.travelFrom,
        travelTo: lead.travelTo,
      },
      after: {
        name: updated.name,
        phone: updated.phone,
        email: updated.email,
        destinationInterest: updated.destinationInterest,
        travellers: updated.travellers,
        budgetPaise: updated.budgetPaise,
        travelFrom: updated.travelFrom,
        travelTo: updated.travelTo,
      },
    });

    return updated;
  }

  // -- working the lead ----------------------------------------------------------------

  async list(actor: AuthUser, q: { status?: string; q?: string; service?: string; source?: string; team?: string; queue?: boolean; mine?: boolean; followUp?: 'due' | 'later'; assigneeId?: string; slaOverdue?: boolean; page?: number; pageSize?: number }) {
    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(100, q.pageSize ?? 25);
    const managerView = this.policy.can(actor, 'lead:read', { assigneeId: null });
    const term = q.q?.trim();
    const digits = term?.replace(/\D/g, '') ?? '';
    const search: Prisma.LeadWhereInput | undefined = !term
      ? undefined
      : /^EQ-/i.test(term)
        ? { reference: term.toUpperCase() }
        : digits.length >= 4 && digits.length === term.replace(/[\s+()-]/g, '').length
          ? { phone: { contains: digits.slice(-10) } }
          : { OR: [{ name: { contains: term, mode: 'insensitive' } }, { destinationInterest: { contains: term, mode: 'insensitive' } }] };
    const where: Prisma.LeadWhereInput = {
      ...(q.status ? { status: q.status as never } : { status: { notIn: ['DUPLICATE'] } }),
      // Consultants only ever see what is assigned to them (row-level rule).
      ...(!managerView || q.mine
        ? { assigneeId: actor.sub }
        : q.assigneeId
          ? { assigneeId: q.assigneeId }
          : q.queue
            ? { assigneeId: null }
            : {}),
      ...(q.source ? { source: q.source } : {}),
      ...(q.team ? { team: q.team } : {}),
      ...(q.service ? { source: 'SERVICE_ENQUIRY', destinationInterest: { startsWith: q.service } } : {}),
      ...(q.slaOverdue ? { status: 'NEW', firstResponseAt: null, createdAt: { lte: new Date(Date.now() - 45 * 60_000) } } : {}),
      ...(search ?? {}),
      // Follow-ups: "due" is today's call list (soonest first); "later" is what waits on customers.
      ...(q.followUp ? { status: { in: OPEN }, ...(q.followUp === 'due' ? { followUpAt: { lte: new Date() }, followUpKind: 'CALL' } : { followUpAt: { gt: new Date() } }) } : {}),
    };
    const orderBy: Prisma.LeadOrderByWithRelationInput = q.followUp ? { followUpAt: 'asc' } : { createdAt: 'desc' };
    const [items, total] = await Promise.all([this.prisma.lead.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.lead.count({ where })]);
    const names = await this.names(items.map((l) => l.assigneeId));
    return { items: items.map((l) => ({ ...l, assigneeName: l.assigneeId ? (names.get(l.assigneeId) ?? null) : null })), total, page, pageSize };
  }

  async get(actor: AuthUser, leadId: string) {
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId }, include: { activities: { orderBy: { createdAt: 'asc' } }, quotes: { include: { versions: true } }, slaTimers: true } });
    if (!lead || !this.policy.can(actor, 'lead:read', { assigneeId: lead.assigneeId })) throw new AppError('CRM_LEAD_NOT_FOUND');
    // The customer's other trip requests: what they are weighing side by side.
    const related = await this.prisma.lead.findMany({
      where: { id: { not: lead.id }, status: { not: 'DUPLICATE' }, OR: [{ phone: lead.phone }, ...(lead.userId ? [{ userId: lead.userId }] : [])], createdAt: { gte: new Date(Date.now() - 365 * DAY) } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, reference: true, status: true, source: true, destinationInterest: true, productTitle: true, productType: true, travelFrom: true, budgetMaxPaise: true, budgetPaise: true, assigneeId: true, createdAt: true },
    });
    const names = await this.names([lead.assigneeId, ...lead.activities.map((a) => a.actorId), ...related.map((r) => r.assigneeId)]);
    const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    const booking = lead.bookingId ? await this.bookings.linkBooking({ id: lead.bookingId }) : undefined;
    return {
      ...lead,
      booking: booking ? { ref: booking.ref, status: booking.status, totalPaise: booking.totalPaise, paidPaise: booking.paidPaise } : null,
      assigneeName: nameOf(lead.assigneeId),
      activities: lead.activities.map((a) => ({ ...a, actorName: nameOf(a.actorId) })),
      related: related.map((r) => ({ ...r, assigneeName: nameOf(r.assigneeId), canOpen: this.policy.can(actor, 'lead:read', { assigneeId: r.assigneeId }) })),
    };
  }

  private async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (unique.length === 0) return new Map();
    const contacts = await this.directory.getContacts(unique);
    return new Map([...contacts].map(([id, c]) => [id, c.name ?? c.email ?? c.phone ?? id]));
  }

  async addActivity(actor: AuthUser, leadId: string, input: { type: 'NOTE' | 'CALL' | 'WHATSAPP' | 'NO_ANSWER'; note: string; firstResponse?: boolean }): Promise<{ closed: boolean }> {
    const lead = await this.mustFind(leadId);
    this.policy.assert(actor, 'lead:update', { assigneeId: lead.assigneeId });
    if (input.type === 'NO_ANSWER') return this.noAnswer(actor, lead, input.note);
    await this.prisma.inTransaction(async (tx) => {
      await tx.leadActivity.create({ data: { id: uuid7(), leadId, type: input.type, note: input.note, actorId: actor.sub } });
      // Talking to the customer is what stops the SLA clock (a private note is not).
      // Talking to the customer again ends a follow-up wait: the request is active work until parked again or closed.
      if ((input.type === 'CALL' || input.type === 'WHATSAPP') && lead.followUpAt) await tx.lead.update({ where: { id: leadId }, data: { followUpAt: null, followUpKind: null, followUpNotifiedAt: null } });
      if ((input.type === 'CALL' || input.type === 'WHATSAPP' || input.firstResponse) && !lead.firstResponseAt) {
        await tx.lead.update({ where: { id: leadId }, data: { firstResponseAt: new Date(), status: lead.status === 'NEW' ? 'CONTACTED' : lead.status, assigneeId: lead.assigneeId ?? actor.sub } });
        await tx.slaTimer.updateMany({ where: { leadId, satisfiedAt: null }, data: { satisfiedAt: new Date() } });
      }
    });
    return { closed: false };
  }

  /**
   * The consultant called and nobody picked up. The attempt counts as responding on time (the clock stops: we did
   * try), but not as having reached the customer. After NO_ANSWER_TRIES unanswered calls at least two hours apart,
   * with no conversation in between, the request closes as not reachable, so consultants stop chasing silent leads.
   */
  private async noAnswer(actor: AuthUser, lead: { id: string; status: string; followUpAt: Date | null }, note: string): Promise<{ closed: boolean }> {
    if (!OPEN.includes(lead.status as never)) throw new AppError('CONFLICT', 'This request is already closed');
    const lastTalk = await this.prisma.leadActivity.findFirst({ where: { leadId: lead.id, type: { in: ['CALL', 'WHATSAPP'] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    const tries = await this.prisma.leadActivity.findMany({ where: { leadId: lead.id, type: 'NO_ANSWER', ...(lastTalk ? { createdAt: { gt: lastTalk.createdAt } } : {}) }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } });
    const now = new Date();
    const close = tries.length + 1 >= NO_ANSWER_TRIES && now.getTime() - tries[0]!.createdAt.getTime() >= NO_ANSWER_SPACING_MS;
    await this.prisma.inTransaction(async (tx) => {
      await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'NO_ANSWER', note: note.trim() || 'Called, no answer', actorId: actor.sub, data: { attempt: tries.length + 1 } } });
      await tx.slaTimer.updateMany({ where: { leadId: lead.id, satisfiedAt: null }, data: { satisfiedAt: now } });
      if (close) {
        await tx.lead.update({ where: { id: lead.id }, data: { status: 'LOST', lossReason: 'NOT_REACHABLE', closedAt: now, followUpAt: null } });
        await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'STATUS', note: `Closed automatically: no answer on ${tries.length + 1} calls`, data: { from: lead.status, to: 'LOST', lossReason: 'NOT_REACHABLE' } } });
      } else if (lead.followUpAt) {
        // A due follow-up that was not answered stays active work until it is re-parked or closed.
        await tx.lead.update({ where: { id: lead.id }, data: { followUpAt: null, followUpKind: null, followUpNotifiedAt: null } });
      }
    });
    if (close) void this.sweep();
    return { closed: close };
  }

  async setStatus(actor: AuthUser, leadId: string, status: 'CONTACTED' | 'QUOTED' | 'WON' | 'LOST', note?: string, lossReason?: string) {
    const lead = await this.mustFind(leadId);
    this.policy.assert(actor, 'lead:update', { assigneeId: lead.assigneeId });
    if (status === 'LOST' && !LOSS_REASONS.includes(lossReason as LossReason)) throw new AppError('VALIDATION_FAILED', 'Choose why the request was lost', { reasons: LOSS_REASONS });
    const closing = status === 'WON' || status === 'LOST';
    await this.prisma.inTransaction(async (tx) => {
      await tx.lead.update({ where: { id: leadId }, data: { status, closedAt: closing ? new Date() : null, lossReason: status === 'LOST' ? lossReason : null, ...(closing ? { followUpAt: null } : {}) } });
      const label = status === 'LOST' ? `Status -> LOST (${lossReason!.replace(/_/g, ' ').toLowerCase()})${note ? `: ${note}` : ''}` : (note ?? `Status -> ${status}`);
      await tx.leadActivity.create({ data: { id: uuid7(), leadId, type: 'STATUS', note: label, actorId: actor.sub, data: { from: lead.status, to: status, lossReason: lossReason ?? null } } });
      if (closing) await tx.slaTimer.updateMany({ where: { leadId, satisfiedAt: null }, data: { satisfiedAt: new Date() } });
    });
    if (closing) void this.sweep();
  }

  /** Folds another request of the same customer into this one: its history and quotes move here, it closes as merged. */
  async merge(actor: AuthUser, leadId: string, otherReference: string) {
    this.policy.assert(actor, 'lead:update', { assigneeId: null });
    const lead = await this.mustFind(leadId);
    const other = await this.prisma.lead.findUnique({ where: { reference: otherReference.trim().toUpperCase() } });
    if (!other || other.id === lead.id) throw new AppError('NOT_FOUND', 'No other request with that reference');
    if (other.phone !== lead.phone && (!other.userId || other.userId !== lead.userId)) throw new AppError('CONFLICT', 'Only requests of the same customer can be merged');
    if (other.status === 'DUPLICATE') throw new AppError('CONFLICT', `${other.reference} is already merged`);
    await this.prisma.inTransaction(async (tx) => {
      await tx.leadActivity.updateMany({ where: { leadId: other.id }, data: { leadId: lead.id } });
      await tx.quote.updateMany({ where: { leadId: other.id }, data: { leadId: lead.id } });
      await tx.leadSubmission.updateMany({ where: { leadId: other.id }, data: { leadId: lead.id } });
      await tx.slaTimer.updateMany({ where: { leadId: other.id, satisfiedAt: null }, data: { satisfiedAt: new Date() } });
      await tx.lead.update({ where: { id: other.id }, data: { status: 'DUPLICATE', dedupeOfId: lead.id, closedAt: new Date() } });
      await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'MERGED', note: `Merged ${other.reference} into this request`, actorId: actor.sub, data: { mergedId: other.id } } });
      await tx.leadActivity.create({ data: { id: uuid7(), leadId: other.id, type: 'MERGED', note: `Merged into ${lead.reference}`, actorId: actor.sub, data: { into: lead.id } } });
    });
    await this.audit.record({ actorId: actor.sub, action: 'crm.lead.merge', entityType: 'lead', entityId: lead.id, after: { merged: other.id } });
    void this.sweep();
  }

  /** Splits a new trip out for the same customer (they asked about something else on the call). */
  async newRequest(actor: AuthUser, leadId: string, input: { destinationInterest?: string; notes?: string; travelFrom?: string; travelTo?: string; budgetMaxPaise?: number; travellers?: number }) {
    const lead = await this.mustFind(leadId);
    this.policy.assert(actor, 'lead:update', { assigneeId: lead.assigneeId });
    const isConsultant = actor.roles.includes('CONSULTANT');
    const r = await this.capture({
      phone: lead.phone,
      name: lead.name ?? undefined,
      email: lead.email ?? undefined,
      userId: lead.userId ?? undefined,
      source: 'MANUAL',
      channel: 'STAFF',
      destinationInterest: input.destinationInterest,
      travelFrom: input.travelFrom,
      travelTo: input.travelTo,
      budgetMaxPaise: input.budgetMaxPaise,
      travellers: input.travellers ?? lead.travellers ?? undefined,
      notes: [input.notes, `Raised by staff from ${lead.reference}`].filter(Boolean).join('\n'),
      ownerId: isConsultant ? actor.sub : undefined,
    });
    if (isConsultant && !r.duplicate) {
      await this.prisma.leadActivity.create({ data: { id: uuid7(), leadId: r.leadId, type: 'ASSIGNED', note: 'Assigned (raised by this consultant)', actorId: actor.sub, data: { consultantId: actor.sub } } });
    }
    await this.prisma.leadActivity.create({ data: { id: uuid7(), leadId, type: 'NOTE', note: `New trip request ${r.reference} raised for this customer`, actorId: actor.sub, data: { leadId: r.leadId } } });
    return r;
  }

  /** The customer booked after a call without the pay link: close the request as won against that booking. */
  async attachBooking(actor: AuthUser, leadId: string, ref: string) {
    const lead = await this.mustFind(leadId);
    this.policy.assert(actor, 'lead:update', { assigneeId: lead.assigneeId });
    const booking = await this.bookings.findByRef(ref.trim().toUpperCase());
    if (!booking) throw new AppError('NOT_FOUND', 'No booking with that reference');
    // Only this customer's own, paid booking, and only once: no claiming someone else's sale as a win.
    const sameCustomer = (lead.userId && booking.userId === lead.userId) || (!!booking.contactPhone && booking.contactPhone === lead.phone);
    if (!sameCustomer) throw new AppError('CONFLICT', 'That booking belongs to a different customer');
    if (booking.paidPaise <= 0 || ['CANCELLED', 'EXPIRED', 'REFUNDED'].includes(booking.status)) throw new AppError('CONFLICT', 'Only a paid booking can be attached');
    const taken = await this.prisma.lead.findFirst({ where: { bookingId: booking.id, id: { not: leadId } }, select: { reference: true } });
    if (taken) throw new AppError('CONFLICT', `Booking ${booking.ref} is already attached to request ${taken.reference}`);
    await this.prisma.inTransaction(async (tx) => {
      await tx.lead.update({ where: { id: leadId }, data: { status: 'WON', bookingId: booking.id, closedAt: new Date(), userId: lead.userId ?? booking.userId } });
      await tx.leadActivity.create({ data: { id: uuid7(), leadId, type: 'BOOKING', note: `Booking ${booking.ref} attached`, actorId: actor.sub, data: { bookingId: booking.id } } });
      await tx.slaTimer.updateMany({ where: { leadId, satisfiedAt: null }, data: { satisfiedAt: new Date() } });
    });
    void this.sweep();
  }

  /**
   * A booking was paid: the customer's open requests for the products booked (or with an accepted quote) are won.
   * Other open requests only get a note, so the consultant sees the customer booked something else.
   */
  async onBookingConfirmed(e: { bookingId: string; ref: string; userId: string }) {
    const src = await this.bookings.invoiceSource(e.bookingId);
    const phone = src.contact.phone ? normalizePhone(src.contact.phone) : undefined;
    const productIds = new Set(src.items.flatMap((i) => [i.productId, typeof i.meta.propertyId === 'string' ? i.meta.propertyId : '', typeof i.meta.cruiseId === 'string' ? i.meta.cruiseId : ''].filter(Boolean)));
    const open = await this.prisma.lead.findMany({
      where: { status: { in: OPEN }, createdAt: { gte: new Date(Date.now() - 60 * DAY) }, OR: [{ userId: e.userId }, ...(phone ? [{ phone }] : [])] },
      include: { quotes: { select: { status: true } } },
    });
    for (const lead of open) {
      const won = lead.bookingId === e.bookingId || (lead.productId && productIds.has(lead.productId)) || lead.quotes.some((q) => q.status === 'ACCEPTED');
      await this.prisma.inTransaction(async (tx) => {
        if (won) {
          await tx.lead.update({ where: { id: lead.id }, data: { status: 'WON', bookingId: e.bookingId, closedAt: new Date(), userId: lead.userId ?? e.userId } });
          await tx.slaTimer.updateMany({ where: { leadId: lead.id, satisfiedAt: null }, data: { satisfiedAt: new Date() } });
        }
        await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: won ? 'STATUS' : 'NOTE', note: won ? `Booking ${e.ref} confirmed` : `Customer booked ${e.ref} (${src.items.map((i) => i.title).join(', ').slice(0, 300)})`, data: { bookingId: e.bookingId } } });
      });
    }
    if (open.length) void this.sweep();
  }

  // -- follow-ups ----------------------------------------------------------------------

  /**
   * "The customer will think about it": park the request until a set time. A parked request does not count against
   * the consultant's limit, so they take new work from the queue at once; at that time it comes back to them as due
   * work (with a reminder). Only after the customer was actually contacted, at most 14 days ahead, at most 3 times:
   * after that it is closed as won or lost (the customer can always ask again).
   */
  async scheduleFollowUp(actor: AuthUser, leadId: string, input: { at: string; note: string; kind?: 'CALL' | 'CUSTOMER' }) {
    const kind = input.kind ?? 'CALL';
    const lead = await this.mustFind(leadId);
    this.policy.assert(actor, 'lead:update', { assigneeId: lead.assigneeId });
    if (!OPEN.includes(lead.status as never)) throw new AppError('CONFLICT', 'This request is already closed');
    if (!lead.assigneeId) throw new AppError('CONFLICT', 'Assign the request before scheduling a follow-up');
    // We must have tried: a conversation, or at least an unanswered call ("call me back in two hours").
    if (!lead.firstResponseAt && !(await this.prisma.leadActivity.count({ where: { leadId, type: 'NO_ANSWER' } }))) throw new AppError('CONFLICT', 'Call the customer first: log the call, WhatsApp or unanswered call, then schedule the follow-up');
    if (lead.followUps >= MAX_FOLLOW_UPS) throw new AppError('CONFLICT', `Already followed up ${MAX_FOLLOW_UPS} times: close it as won or lost (the customer can always ask again)`);
    const at = new Date(input.at);
    if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 5 * 60_000) throw new AppError('VALIDATION_FAILED', 'Pick a follow-up time at least 5 minutes from now');
    if (kind === 'CUSTOMER' && at.getTime() > Date.now() + MAX_WAIT_FOR_CUSTOMER_DAYS * DAY) throw new AppError('VALIDATION_FAILED', `Wait at most ${MAX_WAIT_FOR_CUSTOMER_DAYS} days for the customer to come back`);
    if (at.getTime() > Date.now() + MAX_FOLLOW_UP_DAYS * DAY) throw new AppError('VALIDATION_FAILED', `A follow-up can be at most ${MAX_FOLLOW_UP_DAYS} days away: if the customer needs longer, close it as lost (they can always ask again)`);
    const count = lead.followUps + 1;
    await this.prisma.inTransaction(async (tx) => {
      await tx.lead.update({ where: { id: leadId }, data: { followUpAt: at, followUpKind: kind, followUps: count, followUpNotifiedAt: null } });
      const when = at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      const what = kind === 'CALL' ? `Follow-up ${count} of ${MAX_FOLLOW_UPS}: call again on ${when}` : `Waiting for the customer to come back; closes as just browsing on ${when} if not`;
      await tx.leadActivity.create({ data: { id: uuid7(), leadId, type: 'FOLLOW_UP', note: `${what}: ${input.note.trim()}`, actorId: actor.sub, data: { at: at.toISOString(), count, kind } } });
    });
    void this.sweep(); // the slot it held is free now
    return { followUpAt: at, followUpKind: kind, followUps: count, left: MAX_FOLLOW_UPS - count };
  }

  /** Follow-ups whose time has come: remind the owner once (claimed per request, so parallel jobs never double-send). */
  private async remindFollowUps(now: Date) {
    const due = await this.prisma.lead.findMany({ where: { followUpAt: { lte: now }, followUpNotifiedAt: null, status: { in: OPEN } }, orderBy: { followUpAt: 'asc' }, take: 500, select: { id: true, status: true, reference: true, name: true, phone: true, assigneeId: true, followUps: true, followUpKind: true } });
    let closed = 0;
    for (const l of due) {
      if (l.followUpKind === 'CUSTOMER') {
        // They said they would get back to us and did not (asking again or booking would have ended the wait): close.
        const done = await this.prisma.inTransaction(async (tx) => {
          const c = await tx.lead.updateMany({ where: { id: l.id, followUpNotifiedAt: null, status: { in: OPEN } }, data: { status: 'LOST', lossReason: 'JUST_BROWSING', closedAt: now, followUpAt: null, followUpNotifiedAt: now } });
          if (c.count === 0) return false;
          await tx.leadActivity.create({ data: { id: uuid7(), leadId: l.id, type: 'STATUS', note: 'Closed automatically: the customer did not come back', data: { from: l.status, to: 'LOST', lossReason: 'JUST_BROWSING' } } });
          return true;
        });
        if (done) closed++;
        continue;
      }
      const claimed = await this.prisma.lead.updateMany({ where: { id: l.id, followUpNotifiedAt: null }, data: { followUpNotifiedAt: now } });
      if (claimed.count === 0 || !l.assigneeId) continue;
      await this.backIntoPool({ ...l, assigneeId: l.assigneeId }, now, `Follow-up ${l.followUps} of ${MAX_FOLLOW_UPS} is due now`);
    }
    return closed;
  }

  /**
   * A parked request is live again (its follow-up time came, or the customer came back) and now counts against its
   * owner's pool. It stays there if the owner is active, on shift and within their limit with it; otherwise it goes to
   * the next consultant with room, history and all, or to the front of the team queue (due follow-ups go first).
   */
  private async backIntoPool(l: { id: string; reference: string | null; name: string | null; phone: string; assigneeId: string }, now: Date, what: string) {
    const owner = (await this.pool(this.prisma)).find((c) => c.userId === l.assigneeId);
    const why = !owner || !owner.active ? 'their consultant is unavailable' : !isOnShift(owner, now) ? 'their consultant is off shift' : owner.maxOpen !== undefined && (owner.openCount ?? 0) > owner.maxOpen ? "their consultant's pool is full" : null;
    if (!why) {
      await this.queues.add(QUEUES.NOTIFICATIONS, 'lead.follow_up_due', { kind: 'event', event: 'lead.follow_up_due', userId: l.assigneeId, data: { leadName: l.name ?? l.phone, reference: l.reference, why: what } } satisfies NotificationJob);
      return;
    }
    const handed = await this.prisma.inTransaction(async (tx) => {
      const c = await tx.lead.updateMany({ where: { id: l.id, assigneeId: l.assigneeId }, data: { assigneeId: null } });
      if (c.count === 0) return false;
      await tx.leadActivity.create({ data: { id: uuid7(), leadId: l.id, type: 'HANDOVER', note: `${what}, but ${why}: handed to the next consultant with room, with the full history`, data: { from: l.assigneeId } } });
      return true;
    });
    if (handed) await this.assign(l.id, { fromQueue: true }).catch((e: Error) => this.logger.warn(`handover of ${l.reference} failed: ${e.message}`));
  }

  // -- the customer's own requests ------------------------------------------------------

  async myRequests(user: AuthUser) {
    const contact = await this.directory.getContact(user.sub);
    const phone = contact?.phone ? normalizePhone(contact.phone) : undefined;
    const rows = await this.prisma.lead.findMany({
      where: { status: { not: 'DUPLICATE' }, OR: [{ userId: user.sub }, ...(phone ? [{ phone }] : [])] },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { reference: true, status: true, source: true, destinationInterest: true, productTitle: true, productUrl: true, travelFrom: true, travelTo: true, travellers: true, createdAt: true, firstResponseAt: true, closedAt: true, followUpAt: true, followUpKind: true },
    });
    return rows.map((r) => ({ ...r, promiseMinutes: promisedMinutes(r.source), canCancel: OPEN.includes(r.status as never) }));
  }

  async cancelMine(user: AuthUser, reference: string) {
    const contact = await this.directory.getContact(user.sub);
    const phone = contact?.phone ? normalizePhone(contact.phone) : undefined;
    const lead = await this.prisma.lead.findUnique({ where: { reference: reference.toUpperCase() } });
    if (!lead || (lead.userId !== user.sub && lead.phone !== phone)) throw new AppError('NOT_FOUND', 'Request not found');
    if (!OPEN.includes(lead.status as never)) throw new AppError('CONFLICT', 'This request is already closed');
    await this.prisma.inTransaction(async (tx) => {
      await tx.lead.update({ where: { id: lead.id }, data: { status: 'CANCELLED', closedAt: new Date(), userId: lead.userId ?? user.sub } });
      await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'STATUS', note: 'Cancelled by the customer', data: { from: lead.status, to: 'CANCELLED' } } });
      await tx.slaTimer.updateMany({ where: { leadId: lead.id, satisfiedAt: null }, data: { satisfiedAt: new Date() } });
    });
    void this.sweep();
  }

  // -- SLA ---------------------------------------------------------------------------

  /**
   * Claims due timers in batches (FOR UPDATE SKIP LOCKED, so several workers share the load without double
   * escalating), escalates them, then gives queued requests an owner. Level 1 alerts the owner and the managers;
   * level 2 moves the request to someone else, or to the team queue when nobody has room.
   */
  async runSlaTimers(now = new Date()): Promise<number> {
    let escalated = 0;
    // The columns hold UTC wall-clock times (timestamp without time zone): compare with a UTC timestamp, never a
    // timestamptz, or a server running in IST would see every clock as five and a half hours late.
    const at = now.toISOString().replace('Z', '');
    for (let batch = 0; batch < 25; batch++) {
      const claimed = await this.prisma.$queryRaw<Array<{ id: string; leadId: string; level: number; prev: number }>>`
        WITH due AS (
          SELECT id, "escalatedLevel" AS prev FROM sla_timers
          WHERE "satisfiedAt" IS NULL AND (("escalatedLevel" < 1 AND "dueAt" <= ${at}::timestamp) OR ("escalatedLevel" < 2 AND "secondDueAt" <= ${at}::timestamp))
          ORDER BY "dueAt" LIMIT 200 FOR UPDATE SKIP LOCKED
        )
        UPDATE sla_timers t SET "escalatedLevel" = CASE WHEN t."secondDueAt" <= ${at}::timestamp THEN 2 ELSE 1 END
        FROM due WHERE t.id = due.id
        RETURNING t.id, t."leadId" AS "leadId", t."escalatedLevel" AS level, due.prev AS prev`;
      if (claimed.length === 0) break;
      const leads = new Map((await this.prisma.lead.findMany({ where: { id: { in: claimed.map((c) => c.leadId) } } })).map((l) => [l.id, l]));
      for (const t of claimed) {
        const lead = leads.get(t.leadId);
        if (!lead) continue;
        escalated++;
        await this.escalate(lead, t.level as 1 | 2).catch((e: Error) => this.logger.warn(`escalation of ${lead.reference} failed: ${e.message}`));
      }
      if (claimed.length < 200) break;
    }
    await this.remindFollowUps(now);
    await this.sweep();
    return escalated;
  }

  private async escalate(lead: { id: string; reference: string | null; name: string | null; phone: string; source: string; assigneeId: string | null; team: string }, level: 1 | 2) {
    const p = policyFor(lead.source);
    const minutes = level === 1 ? p.firstMinutes : p.firstMinutes + p.secondAfterMinutes;
    const note = level === 1 ? `No response within ${minutes} minutes` : `Still no response after ${minutes} minutes: moved to another consultant`;
    await this.prisma.inTransaction(async (tx) => {
      await tx.leadActivity.create({ data: { id: uuid7(), leadId: lead.id, type: 'ESCALATED', note, data: level === 2 && lead.assigneeId ? { level, from: lead.assigneeId } : { level } } });
      await this.outbox.publish(tx, { name: 'lead.sla_breached', payload: { leadId: lead.id, level }, aggregateType: 'lead', aggregateId: lead.id });
    });
    const data = { leadName: lead.name ?? lead.phone, reference: lead.reference, minutes, leadId: lead.id };
    await this.notifyManagers('lead.sla_breached', data);
    if (level === 1 && lead.assigneeId) await this.queues.add(QUEUES.NOTIFICATIONS, 'lead.sla_breached', { kind: 'event', event: 'lead.sla_breached', userId: lead.assigneeId, data } satisfies NotificationJob);
    if (level === 2) await this.assign(lead.id, { exclude: lead.assigneeId ? [lead.assigneeId] : [], reassign: true });
  }

  /**
   * Routes the waiting requests, oldest first, as soon as someone has room. Runs right after anything frees a slot
   * (a request closed, moved or merged, a limit raised) and every 15 seconds as a safety net. Calls made while a sweep
   * runs are folded into one more pass, so a burst of closes never stacks up sweeps.
   */
  sweep(): Promise<void> {
    if (this.sweeping) {
      this.sweepAgain = true;
      return this.sweeping;
    }
    this.sweeping = (async () => {
      do {
        this.sweepAgain = false;
        await this.assignQueued();
      } while (this.sweepAgain);
    })()
      .catch((e: Error) => this.logger.warn(`queue sweep failed: ${e.message}`))
      .finally(() => (this.sweeping = undefined));
    return this.sweeping;
  }

  private async assignQueued() {
    // One slot at a time, re-reading the queue after each: a lead that joined meanwhile (an escalation, a due
    // follow-up) may now rank first, and a list read before it arrived would give its slot to someone behind it.
    for (let round = 0; round < 1000; round++) {
      // Due follow-ups first (a call was promised for a time), then everyone else first come, first served.
      const waiting = await this.prisma.lead.findMany({ where: { assigneeId: null, status: { in: OPEN } }, orderBy: [{ followUpAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }], take: 200, select: { id: true, team: true } });
      const full = new Set<string>(); // teams where nobody has room: the rest of that team would queue too
      let routed = false;
      for (const w of waiting) {
        if (full.has(w.team)) continue;
        const r: { consultantId?: string; queued: boolean; held?: boolean } = await this.assign(w.id, { fromQueue: true }).catch((e: Error) => {
          this.logger.warn(`queue sweep could not route ${w.id}: ${e.message}`);
          return { queued: true, held: false };
        });
        if (r.consultantId) {
          routed = true;
          break;
        }
        if (r.queued && !r.held) full.add(w.team);
      }
      if (!routed) return;
    }
  }

  private async notifyManagers(event: string, data: Record<string, unknown>) {
    if (!this.managerCache || Date.now() - this.managerCache.at > CACHE_MS) {
      this.managerCache = { at: Date.now(), ids: (await this.directory.listStaffByRole('OPS_MANAGER', 'ADMIN')).map((m) => m.userId) };
    }
    for (const userId of this.managerCache.ids) await this.queues.add(QUEUES.NOTIFICATIONS, event, { kind: 'event', event, userId, data } satisfies NotificationJob);
  }

  // -- teams and consultants ----------------------------------------------------------

  private async calendar(team: string): Promise<TeamCalendar> {
    if (!this.calendars || Date.now() - this.calendars.at > CACHE_MS) {
      const rows = await this.prisma.crmTeam.findMany();
      this.calendars = { at: Date.now(), byTeam: new Map(rows.map((r) => [r.key, r])) };
    }
    return this.calendars.byTeam.get(team) ?? DEFAULT_CALENDAR;
  }

  listTeams() {
    return this.prisma.crmTeam.findMany({ orderBy: { key: 'asc' } });
  }

  async updateTeam(actor: AuthUser, key: string, input: { name?: string; workDays?: number[]; startMin?: number; endMin?: number; allHours?: boolean; holidays?: string[] }) {
    this.policy.assert(actor, 'lead:update', { assigneeId: null });
    if (input.startMin !== undefined && input.endMin !== undefined && input.endMin <= input.startMin) throw new AppError('VALIDATION_FAILED', 'The day must end after it starts');
    const before = await this.prisma.crmTeam.findUnique({ where: { key } });
    if (!before) throw new AppError('NOT_FOUND', 'Team not found');
    const row = await this.prisma.crmTeam.update({ where: { key }, data: input });
    this.calendars = undefined;
    await this.audit.record({ actorId: actor.sub, action: 'crm.team.update', entityType: 'crm_team', entityId: key, before, after: row });
    return row;
  }

  /** Every consultant's profile (created on first sight, with the server defaults the form then shows). */
  async listProfiles() {
    this.consultantCache = undefined;
    const pool = await this.pool(this.prisma);
    const contacts = await this.directory.getContacts(pool.map((p) => p.userId));
    return pool.map((p) => {
      const c = contacts.get(p.userId);
      return {
        ...p,
        name: c?.name ?? null,
        email: c?.email ?? null,
      };
    });
  }

  async upsertProfile(actor: AuthUser, userId: string, input: { destinations?: string[]; languages?: string[]; workDays?: number[]; workStartMin?: number; workEndMin?: number; active?: boolean; teams?: string[]; maxOpen?: number }) {
    this.policy.assert(actor, 'lead:update', { assigneeId: null });
    const row = await this.prisma.consultantProfile.upsert({ where: { userId }, create: { userId, workDays: input.workDays ?? [1, 2, 3, 4, 5, 6], ...input }, update: input });
    await this.audit.record({ actorId: actor.sub, action: 'crm.consultant.profile', entityType: 'consultant', entityId: userId, after: row });
    void this.sweep(); // a raised limit, new teams or a reactivated consultant may make room for the queue
    return row;
  }

  // -- operations tasks (post-booking work, never a sales lead) ---------------------------

  async createTask(input: { kind: string; title: string; notes?: string; bookingId?: string; bookingRef?: string; userId?: string; phone?: string; dueAt?: Date }) {
    const row = await this.prisma.opsTask.create({ data: { id: uuid7(), ...input } });
    await this.notifyManagers('ops.task_created', { title: input.title, bookingRef: input.bookingRef ?? '' }).catch(() => undefined);
    return row;
  }

  async listTasks(status = 'OPEN') {
    const rows = await this.prisma.opsTask.findMany({ where: { status }, orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' }, take: 200 });
    const names = await this.names(rows.map((r) => r.doneBy));
    return rows.map((r) => ({ ...r, doneByName: r.doneBy ? (names.get(r.doneBy) ?? null) : null }));
  }

  async completeTask(actor: AuthUser, id: string, note?: string) {
    const task = await this.prisma.opsTask.findUnique({ where: { id } });
    if (!task) throw new AppError('NOT_FOUND', 'Task not found');
    if (task.status === 'DONE') return task;
    const row = await this.prisma.opsTask.update({ where: { id }, data: { status: 'DONE', doneAt: new Date(), doneBy: actor.sub, notes: note ? [task.notes, `Done: ${note}`].filter(Boolean).join('\n') : task.notes } });
    await this.audit.record({ actorId: actor.sub, action: 'ops.task.done', entityType: 'ops_task', entityId: id, after: { status: 'DONE' } });
    return row;
  }

  private async mustFind(leadId: string) {
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new AppError('CRM_LEAD_NOT_FOUND');
    return lead;
  }
}
