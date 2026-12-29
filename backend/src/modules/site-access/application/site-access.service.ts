import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { TabGrants } from '../../../common/auth/tab-grants.service';
import { KNOWN_TABS } from '../../../common/auth/tab-routes';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { CONFIGURABLE_ROLES, SERVICE_KEYS, SERVICES, serviceDefault } from '../domain/services';

@Injectable()
export class SiteAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly grants: TabGrants,
  ) {}

  /** key -> enabled for every known service; a service with no row counts as on (today's behaviour). */
  async enabledMap(): Promise<Record<string, boolean>> {
    const rows = await this.prisma.serviceSetting.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r.enabled]));
    return Object.fromEntries(SERVICES.map((s) => [s.key, byKey.get(s.key) ?? serviceDefault(s.key)]));
  }

  async isEnabled(key: string): Promise<boolean> {
    const row = await this.prisma.serviceSetting.findUnique({ where: { key } });
    return row?.enabled ?? serviceDefault(key);
  }

  async list() {
    const map = await this.enabledMap();
    return SERVICES.map((s) => ({ key: s.key, label: s.label, enabled: map[s.key]! }));
  }

  async setService(actor: AuthUser, key: string, enabled: boolean) {
    if (!SERVICE_KEYS.includes(key)) throw new AppError('NOT_FOUND', 'Unknown service');
    const before = await this.prisma.serviceSetting.findUnique({ where: { key } });
    const row = await this.prisma.serviceSetting.upsert({ where: { key }, create: { key, enabled, updatedBy: actor.sub }, update: { enabled, updatedBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: 'site.service.set', entityType: 'service_setting', entityId: key, before, after: row });
    return { key, enabled: row.enabled };
  }

  // -- admin sidebar access per role ----------------------------------------------------------

  async overrides(roles?: string[]) {
    const rows = await this.prisma.roleTabAccess.findMany({ where: roles ? { role: { in: roles } } : undefined, orderBy: [{ role: 'asc' }, { tab: 'asc' }] });
    return rows.map((r) => ({ role: r.role, tab: r.tab, enabled: r.enabled }));
  }

  async setTab(actor: AuthUser, input: { role: string; tab: string; enabled: boolean | null }) {
    if (!(CONFIGURABLE_ROLES as readonly string[]).includes(input.role)) throw new AppError('VALIDATION_FAILED', 'That role cannot be configured');
    if (!KNOWN_TABS.includes(input.tab)) throw new AppError('VALIDATION_FAILED', 'Unknown tab');
    const where = { role_tab: { role: input.role, tab: input.tab } };
    const before = await this.prisma.roleTabAccess.findUnique({ where });
    // null = back to the built-in default.
    if (input.enabled === null) {
      if (before) await this.prisma.roleTabAccess.delete({ where });
      await this.audit.record({ actorId: actor.sub, action: 'site.access.reset', entityType: 'role_tab_access', entityId: `${input.role}:${input.tab}`, before });
      this.grants.clear();
      return { role: input.role, tab: input.tab, enabled: null };
    }
    const row = await this.prisma.roleTabAccess.upsert({
      where,
      create: { role: input.role, tab: input.tab, enabled: input.enabled, updatedBy: actor.sub },
      update: { enabled: input.enabled, updatedBy: actor.sub },
    });
    await this.audit.record({ actorId: actor.sub, action: 'site.access.set', entityType: 'role_tab_access', entityId: `${input.role}:${input.tab}`, before, after: row });
    this.grants.clear();
    return { role: row.role, tab: row.tab, enabled: row.enabled };
  }
}
