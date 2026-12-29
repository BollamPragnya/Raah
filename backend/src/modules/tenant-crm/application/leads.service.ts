import { Injectable } from '@nestjs/common';
import { Prisma, TenantLeadStatus } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { toCsv } from '../../../common/format/csv';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { scopeWhere } from '../../../common/tenant/tenant-scope';
import { normalizePhone } from '../../identity';
import { canMove, isOpen, LEAD_SOURCES, NEEDS_REASON, OPEN_STATUSES, SERVICES } from '../domain/lead-workflow';
import { CustomersService, page } from './customers.service';

export interface LeadInput {
  name: string;
  phone: string;
  email?: string;
  source: string;
  serviceInterest?: string;
  destination?: string;
  travelFrom?: string;
  travellers?: number;
  expectedValuePaise?: number;
  assigneeId?: string;
  branchId?: string;
  note?: string;
}

const IMPORT_MAX = 500;
const EXPORT_MAX = 5000;

/** A business's own leads. Every query carries the caller's tenant (and branch / own-work limits) from the verified context. */
@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly customers: CustomersService,
  ) {}

  private where(t: TenantContext, extra: Prisma.TenantLeadWhereInput = {}): Prisma.TenantLeadWhereInput {
    return { ...(scopeWhere(t, 'assigneeId') as Prisma.TenantLeadWhereInput), ...extra };
  }

  async list(t: TenantContext, q: { status?: string[]; assigneeId?: string; source?: string; search?: string; followUpDue?: boolean; page?: number; pageSize?: number }) {
    const { skip, take, pageSize } = page(q.page, q.pageSize);
    const s = q.search?.trim();
    const where = this.where(t, {
      ...(q.status?.length ? { status: { in: q.status as TenantLeadStatus[] } } : {}),
      ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}),
      ...(q.source ? { source: q.source } : {}),
      ...(q.followUpDue ? { followUpAt: { lte: new Date() }, status: { in: [...OPEN_STATUSES] as TenantLeadStatus[] } } : {}),
      ...(s ? { OR: [{ name: { contains: s, mode: 'insensitive' } }, { phone: { contains: s } }, { email: { contains: s, mode: 'insensitive' } }] } : {}),
    });
    const [items, total] = await Promise.all([this.prisma.tenantLead.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }), this.prisma.tenantLead.count({ where })]);
    return { items, total, page: Math.floor(skip / pageSize) + 1, pageSize };
  }

  async get(t: TenantContext, id: string) {
    const lead = await this.prisma.tenantLead.findFirst({ where: this.where(t, { id }), include: { activities: { orderBy: { createdAt: 'desc' }, take: 200 }, customer: { select: { id: true, name: true, phone: true } } } });
    if (!lead) throw new AppError('NOT_FOUND', 'Lead not found');
    return lead;
  }

  async create(t: TenantContext, input: LeadInput) {
    const data = await this.prepare(t, input);
    const lead = await this.prisma.$transaction(async (tx) => this.insert(tx, t, data, input.note));
    await this.audit.record({ actorId: t.userId, action: 'tenant.lead.create', entityType: 'TenantLead', entityId: lead.id, after: { tenantId: t.tenantId } });
    const duplicates = await this.prisma.tenantLead.count({ where: this.where(t, { phone: data.phone, id: { not: lead.id }, status: { in: [...OPEN_STATUSES] as TenantLeadStatus[] } }) });
    return { ...lead, possibleDuplicates: duplicates };
  }

  /** Up to 500 rows. Bad rows and phone numbers that already have an open lead are skipped and reported, not guessed at. */
  async import(t: TenantContext, rows: LeadInput[]) {
    if (rows.length === 0 || rows.length > IMPORT_MAX) throw new AppError('VALIDATION_FAILED', `Send between 1 and ${IMPORT_MAX} rows`);
    const skipped: Array<{ row: number; reason: string }> = [];
    const prepared: Array<{ row: number; data: Awaited<ReturnType<LeadsService['prepare']>> }> = [];
    const seen = new Set<string>();
    for (const [i, r] of rows.entries()) {
      try {
        const data = await this.prepare(t, { ...r, source: r.source || 'IMPORT' });
        if (seen.has(data.phone)) throw new AppError('CONFLICT', 'Same phone number appears twice in this file');
        seen.add(data.phone);
        prepared.push({ row: i + 1, data });
      } catch (err) {
        skipped.push({ row: i + 1, reason: err instanceof AppError ? (err.detail ?? err.title) : 'Invalid row' });
      }
    }
    const existing = new Set((await this.prisma.tenantLead.findMany({ where: this.where(t, { phone: { in: prepared.map((p) => p.data.phone) }, status: { in: [...OPEN_STATUSES] as TenantLeadStatus[] } }), select: { phone: true } })).map((l) => l.phone));
    const fresh = prepared.filter((p) => (existing.has(p.data.phone) ? (skipped.push({ row: p.row, reason: 'An open lead with this phone number already exists' }), false) : true));
    await this.prisma.$transaction(async (tx) => {
      for (const p of fresh) await this.insert(tx, t, p.data);
    });
    await this.audit.record({ actorId: t.userId, action: 'tenant.lead.import', entityType: 'Tenant', entityId: t.tenantId, after: { created: fresh.length, skipped: skipped.length } });
    return { created: fresh.length, skipped: skipped.sort((a, b) => a.row - b.row) };
  }

  async setStatus(t: TenantContext, id: string, to: string, lostReason?: string) {
    const lead = await this.mustSee(t, id);
    if (!canMove(lead.status, to)) throw new AppError('CONFLICT', `A ${lead.status.toLowerCase().replace('_', ' ')} lead cannot become ${to.toLowerCase().replace('_', ' ')}`);
    if (NEEDS_REASON.includes(to) && !lostReason?.trim()) throw new AppError('VALIDATION_FAILED', 'Say why the lead was lost');
    return this.change(t, lead, { status: to as TenantLeadStatus, lostReason: to === 'LOST' ? lostReason!.trim() : null, closedAt: to === 'LOST' || to === 'CLOSED' ? new Date() : null }, 'STATUS', undefined, { from: lead.status, to });
  }

  async assign(t: TenantContext, id: string, assigneeId: string | null) {
    const lead = await this.mustSee(t, id);
    if (!isOpen(lead.status)) throw new AppError('CONFLICT', 'Only open leads can be assigned');
    const assignee = assigneeId ? await this.assertAssignable(t, assigneeId) : null;
    const status = assigneeId && lead.status === 'NEW' ? 'ASSIGNED' : !assigneeId && lead.status === 'ASSIGNED' ? 'NEW' : lead.status;
    // The lead follows its assignee into their branch, so a branch-limited person can see what they were given.
    const branchId = assignee?.branchId && assignee.branchId !== lead.branchId ? assignee.branchId : undefined;
    return this.change(t, lead, { assigneeId, status, ...(branchId ? { branchId } : {}) }, 'ASSIGN', undefined, { from: lead.assigneeId, to: assigneeId, ...(branchId ? { branchId } : {}) });
  }

  async scheduleFollowUp(t: TenantContext, id: string, at: Date, note?: string) {
    const lead = await this.mustSee(t, id);
    if (!isOpen(lead.status)) throw new AppError('CONFLICT', 'Only open leads can have a follow-up');
    if (at.getTime() <= Date.now()) throw new AppError('VALIDATION_FAILED', 'Pick a time in the future');
    return this.change(t, lead, { followUpAt: at, status: lead.status === 'NEW' || lead.status === 'ASSIGNED' || lead.status === 'CONTACTED' ? 'FOLLOW_UP' : lead.status }, 'FOLLOW_UP', note?.trim(), { at: at.toISOString() });
  }

  async addNote(t: TenantContext, id: string, body: string) {
    const lead = await this.mustSee(t, id);
    await this.prisma.tenantLeadActivity.create({ data: { id: uuid7(), tenantId: t.tenantId, leadId: lead.id, actorId: t.userId, kind: 'NOTE', body: body.trim() } });
    return this.get(t, id);
  }

  /** Creates (or links) the customer, marks the lead converted. The booking itself is attached when one is created for them. */
  async convert(t: TenantContext, id: string) {
    const lead = await this.mustSee(t, id);
    if (!isOpen(lead.status)) throw new AppError('CONFLICT', 'Only open leads can be converted');
    let customerId = lead.customerId;
    if (!customerId) {
      const existing = await this.prisma.tenantCustomer.findFirst({ where: { tenantId: t.tenantId, phone: lead.phone }, select: { id: true } });
      customerId = existing?.id ?? (await this.customers.create(t, { name: lead.name, phone: lead.phone, email: lead.email ?? undefined, source: `LEAD:${lead.source}`, branchId: lead.branchId ?? undefined })).id;
    }
    return this.change(t, lead, { status: 'CONVERTED', customerId, closedAt: new Date() }, 'CONVERTED', undefined, { customerId });
  }

  /**
   * An enquiry from a business's own website. There is no signed-in user: the tenant comes from the verified host and
   * the lead lands in THAT business's CRM only. An open lead for the same number gets a note instead of a duplicate.
   */
  async captureFromWebsite(tenantId: string, i: { name?: string; phone: string; email?: string; destination?: string; serviceInterest?: string; notes?: string; travellers?: number; travelFrom?: string }) {
    const phone = normalizePhone(i.phone ?? '');
    if (!phone) throw new AppError('VALIDATION_FAILED', 'Phone number is not valid');
    const existing = await this.prisma.tenantLead.findFirst({ where: { tenantId, phone, status: { in: [...OPEN_STATUSES] as TenantLeadStatus[] } }, select: { id: true } });
    if (existing) {
      await this.prisma.tenantLeadActivity.create({ data: { id: uuid7(), tenantId, leadId: existing.id, kind: 'NOTE', body: `Asked again from the website${i.notes ? `: ${i.notes.slice(0, 500)}` : ''}` } });
      return { id: existing.id, duplicate: true };
    }
    const lead = await this.prisma.$transaction(async (tx) => {
      const created = await tx.tenantLead.create({
        data: { id: uuid7(), tenantId, name: i.name?.trim() || 'Website visitor', phone, email: i.email?.trim().toLowerCase() || null, source: 'WEBSITE', serviceInterest: i.serviceInterest && (SERVICES as readonly string[]).includes(i.serviceInterest) ? i.serviceInterest : null, destination: i.destination?.trim().slice(0, 120) || null, travellers: i.travellers ?? null, travelFrom: i.travelFrom ? new Date(i.travelFrom) : null, status: 'NEW' },
      });
      await tx.tenantLeadActivity.create({ data: { id: uuid7(), tenantId, leadId: created.id, kind: 'CREATED', body: i.notes?.trim().slice(0, 1000) || null, meta: { source: 'WEBSITE' } } });
      return created;
    });
    return { id: lead.id, duplicate: false };
  }

  async exportCsv(t: TenantContext): Promise<string> {
    const rows = await this.prisma.tenantLead.findMany({ where: this.where(t), orderBy: { createdAt: 'desc' }, take: EXPORT_MAX });
    await this.audit.record({ actorId: t.userId, action: 'tenant.lead.export', entityType: 'Tenant', entityId: t.tenantId, after: { rows: rows.length } });
    return toCsv(rows as unknown as Array<Record<string, unknown>>, [
      { key: 'createdAt', header: 'Created' }, { key: 'name', header: 'Name' }, { key: 'phone', header: 'Phone' }, { key: 'email', header: 'Email' },
      { key: 'source', header: 'Source' }, { key: 'serviceInterest', header: 'Service' }, { key: 'destination', header: 'Destination' },
      { key: 'expectedValuePaise', header: 'Expected value (paise)' }, { key: 'status', header: 'Status' }, { key: 'lostReason', header: 'Lost reason' },
    ]);
  }

  // -- helpers ---------------------------------------------------------------------------------------------

  /** A lead the caller may see, or 404. Used before every change so a guessed id never reaches another business. */
  private async mustSee(t: TenantContext, id: string) {
    const lead = await this.prisma.tenantLead.findFirst({ where: this.where(t, { id }) });
    if (!lead) throw new AppError('NOT_FOUND', 'Lead not found');
    return lead;
  }

  private async assertAssignable(t: TenantContext, userId: string) {
    const m = await this.prisma.tenantMembership.findFirst({ where: { tenantId: t.tenantId, userId, status: 'ACTIVE', ...(t.branchId ? { branchId: t.branchId } : {}) }, select: { id: true, branchId: true } });
    if (!m) throw new AppError('NOT_FOUND', 'Team member not found');
    return m;
  }

  /** Compare-and-set on the status we read, so two people acting at once cannot both win silently. */
  private async change(t: TenantContext, lead: { id: string; status: TenantLeadStatus }, data: Prisma.TenantLeadUncheckedUpdateManyInput, kind: string, body?: string, meta?: Prisma.InputJsonValue) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.tenantLead.updateMany({ where: { id: lead.id, tenantId: t.tenantId, status: lead.status }, data });
      if (count !== 1) throw new AppError('CONFLICT', 'Someone else just changed this lead; reload and try again');
      await tx.tenantLeadActivity.create({ data: { id: uuid7(), tenantId: t.tenantId, leadId: lead.id, actorId: t.userId, kind, body, meta } });
    });
    return this.get(t, lead.id);
  }

  private async prepare(t: TenantContext, i: LeadInput) {
    const phone = normalizePhone(i.phone ?? '');
    if (!phone) throw new AppError('VALIDATION_FAILED', 'Phone number is not valid');
    if (!(LEAD_SOURCES as readonly string[]).includes(i.source)) throw new AppError('VALIDATION_FAILED', `Source must be one of ${LEAD_SOURCES.join(', ')}`);
    if (i.serviceInterest && !(SERVICES as readonly string[]).includes(i.serviceInterest)) throw new AppError('VALIDATION_FAILED', `Service must be one of ${SERVICES.join(', ')}`);
    if (!i.name?.trim()) throw new AppError('VALIDATION_FAILED', 'Name is required');
    const branchId = await this.customers.resolveBranch(t, i.branchId);
    // Agents work their own leads; anyone else may name an assignee.
    const assigneeId = t.role === 'AGENT' ? t.userId : (i.assigneeId ?? null);
    if (assigneeId && assigneeId !== t.userId) await this.assertAssignable(t, assigneeId);
    return {
      tenantId: t.tenantId, branchId, name: i.name.trim(), phone, email: i.email?.trim().toLowerCase() || null, source: i.source,
      serviceInterest: i.serviceInterest ?? null, destination: i.destination?.trim() || null,
      travelFrom: i.travelFrom ? new Date(i.travelFrom) : null, travellers: i.travellers ?? null, expectedValuePaise: i.expectedValuePaise ?? null,
      assigneeId, status: (assigneeId ? 'ASSIGNED' : 'NEW') as TenantLeadStatus, createdBy: t.userId,
    };
  }

  private async insert(tx: Tx, t: TenantContext, data: Awaited<ReturnType<LeadsService['prepare']>>, note?: string) {
    const lead = await tx.tenantLead.create({ data: { id: uuid7(), ...data } });
    await tx.tenantLeadActivity.create({ data: { id: uuid7(), tenantId: t.tenantId, leadId: lead.id, actorId: t.userId, kind: 'CREATED', body: note?.trim() || null, meta: { source: data.source, assigneeId: data.assigneeId } } });
    return lead;
  }
}
