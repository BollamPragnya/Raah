import { randomBytes } from 'node:crypto';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { TenantDomain } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { normaliseDomain } from '../domain/handles';
import { challengeName, hostOf, isUnder, stripWww } from '../domain/white-label';
import { FeaturesService, SubscriptionsService } from '../../tenant-finance';
import { DnsResolver } from './dns-resolver';

const MAX_CUSTOM = 3;
const CHECK_GAP_MS = 10_000;
const CACHE_MS = 15_000;

export interface ResolvedSite {
  tenantId: string;
  tenantSlug: string;
  hostname: string;
}

/**
 * Hostnames a white-label website answers on. A custom domain moves PENDING -> VERIFIED (a DNS TXT record proves the
 * owner controls it) -> ACTIVE (it points at us and may be served, and Caddy may get a certificate for it).
 * Only ACTIVE domains of ACTIVE white-label businesses resolve; everything else is simply "unknown".
 */
@Injectable()
export class DomainsService implements OnModuleInit {
  private readonly cache = new Map<string, { at: number; value: ResolvedSite | null }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dns: DnsResolver,
    private readonly subs: SubscriptionsService,
    private readonly features: FeaturesService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  private base(): string | undefined {
    return this.cfg.TENANT_BASE_DOMAIN?.toLowerCase();
  }

  /** Names the platform itself serves; a business can never claim them. */
  private platformHosts(): string[] {
    return [this.cfg.WEB_DOMAIN, this.cfg.ADMIN_DOMAIN, this.cfg.API_DOMAIN, this.base()].filter((h): h is string => !!h).map((h) => h.toLowerCase());
  }

  /** What the owner must do in their DNS. */
  instructions(d: Pick<TenantDomain, 'hostname' | 'verificationToken' | 'kind'>) {
    if (d.kind === 'SUBDOMAIN') return null;
    return {
      verify: { type: 'TXT', name: challengeName(d.hostname), value: d.verificationToken },
      route: this.cfg.TENANT_CNAME_TARGET ? { type: 'CNAME', name: d.hostname, value: this.cfg.TENANT_CNAME_TARGET, note: 'For a bare domain (no www) use the A records below if your DNS host does not allow a CNAME there.' } : null,
      a: this.cfg.TENANT_SERVER_IPS ? this.cfg.TENANT_SERVER_IPS.split(',').map((x) => x.trim()).filter(Boolean) : null,
    };
  }

  async list(tenantId: string) {
    const rows = await this.prisma.tenantDomain.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({ id: r.id, hostname: r.hostname, kind: r.kind, status: r.status, verifiedAt: r.verifiedAt, activatedAt: r.activatedAt, lastCheckAt: r.lastCheckAt, lastError: r.lastError, suspendReason: r.suspendReason, instructions: r.status === 'PENDING' || r.status === 'VERIFIED' ? this.instructions(r) : null }));
  }

  async add(t: TenantContext, raw: string) {
    // White-label businesses always have domains. Franchises and lead-based partners have them by default; AnytymFly can switch the feature off per business.
    if (t.tenantType === 'LEAD_BASED' || t.tenantType === 'FRANCHISE') await this.features.assert(t.tenantId, 'domains');
    else if (t.tenantType !== 'WHITE_LABEL') throw new AppError('FORBIDDEN', 'Custom domains are for franchise, white-label and lead-based businesses.');
    const hostname = normaliseDomain(raw);
    if (!hostname) throw new AppError('VALIDATION_FAILED', 'Enter a plain domain such as www.abctravels.com (no https:// or path)');
    if (this.platformHosts().some((p) => isUnder(hostname, p))) throw new AppError('CONFLICT', 'That domain belongs to the platform. Your own subdomain is issued automatically.');
    if (hostname.startsWith('_') || hostname.includes('xn--')) throw new AppError('VALIDATION_FAILED', 'That domain cannot be used');
    await this.subs.assertRoom(t.tenantId, 'domain'); // the plan's domain allowance
    if ((await this.prisma.tenantDomain.count({ where: { tenantId: t.tenantId, kind: 'CUSTOM' } })) >= MAX_CUSTOM) throw new AppError('CONFLICT', `A business can connect up to ${MAX_CUSTOM} domains`);
    try {
      const d = await this.prisma.tenantDomain.create({ data: { id: uuid7(), tenantId: t.tenantId, hostname, kind: 'CUSTOM', status: 'PENDING', verificationToken: randomBytes(18).toString('hex') } });
      await this.audit.record({ actorId: t.userId, action: 'tenant.domain.add', entityType: 'Tenant', entityId: t.tenantId, after: { hostname } });
      return { ...(await this.list(t.tenantId)).find((x) => x.id === d.id)! };
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'You have already added this domain');
      throw err;
    }
  }

  /** Looks for the TXT proof. Safe to press repeatedly; checks are spaced out so DNS is not hammered. */
  async verify(t: TenantContext, id: string) {
    const d = await this.mine(t, id);
    if (d.status !== 'PENDING') return this.view(d);
    if (d.lastCheckAt && Date.now() - d.lastCheckAt.getTime() < CHECK_GAP_MS) throw new AppError('RATE_LIMITED', 'DNS was checked a moment ago. Wait a few seconds and try again.');
    const records = await this.dns.txt(challengeName(d.hostname));
    if (!records.some((r) => r.trim() === d.verificationToken)) {
      const row = await this.prisma.tenantDomain.update({ where: { id: d.id, tenantId: t.tenantId }, data: { lastCheckAt: new Date(), lastError: `No TXT record ${challengeName(d.hostname)} with the expected value was found yet. DNS changes can take a while to spread.` } });
      return this.view(row);
    }
    try {
      const row = await this.prisma.tenantDomain.update({ where: { id: d.id, tenantId: t.tenantId }, data: { status: 'VERIFIED', verifiedAt: new Date(), lastCheckAt: new Date(), lastError: null } });
      await this.audit.record({ actorId: t.userId, action: 'tenant.domain.verify', entityType: 'Tenant', entityId: t.tenantId, after: { hostname: d.hostname } });
      return this.view(row);
    } catch (err) {
      // The one-owner-per-hostname index: someone else proved this name first.
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'This domain is already registered by another business.');
      throw err;
    }
  }

  /** Switches the website on, once the domain is proven and (when we can tell) points at the platform. */
  async activate(t: TenantContext, id: string) {
    const d = await this.mine(t, id);
    if (d.status === 'ACTIVE') return this.view(d);
    if (d.status !== 'VERIFIED') throw new AppError('CONFLICT', d.status === 'SUSPENDED' ? 'This domain is suspended. Contact AnytymFly.' : 'Verify the domain first.');
    const routed = await this.routedHere(d.hostname);
    if (!routed) {
      const row = await this.prisma.tenantDomain.update({ where: { id: d.id, tenantId: t.tenantId }, data: { lastCheckAt: new Date(), lastError: 'The domain does not point at AnytymFly yet. Add the CNAME or A record shown, then try again.' } });
      return this.view(row);
    }
    const row = await this.prisma.tenantDomain.update({ where: { id: d.id, tenantId: t.tenantId }, data: { status: 'ACTIVE', activatedAt: new Date(), lastError: null } });
    this.cache.clear();
    await this.audit.record({ actorId: t.userId, action: 'tenant.domain.activate', entityType: 'Tenant', entityId: t.tenantId, after: { hostname: d.hostname } });
    return this.view(row);
  }

  async remove(t: TenantContext, id: string): Promise<void> {
    const d = await this.mine(t, id);
    if (d.kind === 'SUBDOMAIN') throw new AppError('CONFLICT', 'Your AnytymFly subdomain cannot be removed');
    await this.prisma.tenantDomain.delete({ where: { id: d.id, tenantId: t.tenantId } });
    this.cache.clear();
    await this.audit.record({ actorId: t.userId, action: 'tenant.domain.remove', entityType: 'Tenant', entityId: t.tenantId, after: { hostname: d.hostname } });
  }

  /** The free `<handle>.<base>` address every white-label business gets when it goes live. Safe to call again. */
  /** Businesses that went live before websites were issued to every type still get their address. Idempotent. */
  async onModuleInit(): Promise<void> {
    if (!this.base()) return;
    try {
      const rows = await this.prisma.tenant.findMany({ where: { status: 'ACTIVE', type: { in: ['WHITE_LABEL', 'LEAD_BASED', 'FRANCHISE'] }, domains: { none: { kind: 'SUBDOMAIN' } } }, select: { id: true, slug: true }, take: 500 });
      for (const t of rows) await this.ensureSubdomain(t.id, t.slug);
    } catch {
      /* the next start tries again */
    }
  }

  async ensureSubdomain(tenantId: string, slug: string): Promise<void> {
    const base = this.base();
    if (!base) return;
    const hostname = `${slug}.${base}`;
    await this.prisma.tenantDomain.upsert({
      where: { tenantId_hostname: { tenantId, hostname } },
      create: { id: uuid7(), tenantId, hostname, kind: 'SUBDOMAIN', status: 'ACTIVE', verificationToken: randomBytes(18).toString('hex'), verifiedAt: new Date(), activatedAt: new Date() },
      update: {},
    });
    this.cache.clear();
  }

  // -- platform staff --------------------------------------------------------------------------------------

  async suspend(actorId: string, id: string, reason: string) {
    if (reason.trim().length < 3) throw new AppError('VALIDATION_FAILED', 'Say why the domain is suspended');
    const { count } = await this.prisma.tenantDomain.updateMany({ where: { id, status: { in: ['VERIFIED', 'ACTIVE'] } }, data: { status: 'SUSPENDED', suspendReason: reason.trim() } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Domain not found or not live');
    this.cache.clear();
    await this.audit.record({ actorId, action: 'tenant.domain.suspend', entityType: 'TenantDomain', entityId: id, after: { reason } });
  }

  async reinstate(actorId: string, id: string) {
    const { count } = await this.prisma.tenantDomain.updateMany({ where: { id, status: 'SUSPENDED' }, data: { status: 'ACTIVE', suspendReason: null } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Domain not found or not suspended');
    this.cache.clear();
    await this.audit.record({ actorId, action: 'tenant.domain.reinstate', entityType: 'TenantDomain', entityId: id });
  }

  // -- resolving a request's host --------------------------------------------------------------------------

  /** The business a hostname belongs to, or null. Only ACTIVE domains of ACTIVE white-label businesses count. */
  async resolve(raw: string | undefined | null): Promise<ResolvedSite | null> {
    const host = hostOf(raw);
    if (!host) return null;
    const hit = this.cache.get(host);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const apex = stripWww(host);
    const row = await this.prisma.tenantDomain.findFirst({
      where: { hostname: { in: [host, apex, `www.${apex}`] }, status: 'ACTIVE', tenant: { status: 'ACTIVE', type: { in: ['WHITE_LABEL', 'LEAD_BASED', 'FRANCHISE'] } } },
      select: { hostname: true, tenantId: true, tenant: { select: { slug: true } } },
    });
    const value = row ? { tenantId: row.tenantId, tenantSlug: row.tenant.slug, hostname: row.hostname } : null;
    this.cache.set(host, { at: Date.now(), value });
    return value;
  }

  async tenantType(tenantId: string): Promise<string> {
    return (await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { type: true } })).type;
  }

  /** May Caddy obtain a certificate for this name? Only for names we would serve. */
  async tlsAllowed(raw: string | undefined | null): Promise<boolean> {
    return (await this.resolve(raw)) !== null;
  }

  clearCache(): void {
    this.cache.clear();
  }

  // -- helpers ---------------------------------------------------------------------------------------------

  private async mine(t: TenantContext, id: string): Promise<TenantDomain> {
    const d = await this.prisma.tenantDomain.findFirst({ where: { id, tenantId: t.tenantId } });
    if (!d) throw new AppError('NOT_FOUND', 'Domain not found');
    return d;
  }

  private view(d: TenantDomain) {
    return { id: d.id, hostname: d.hostname, kind: d.kind, status: d.status, verifiedAt: d.verifiedAt, activatedAt: d.activatedAt, lastCheckAt: d.lastCheckAt, lastError: d.lastError, instructions: d.status === 'PENDING' || d.status === 'VERIFIED' ? this.instructions(d) : null };
  }

  /** Whether the hostname points at us. When no target is configured the check is skipped (nothing to compare with). */
  private async routedHere(hostname: string): Promise<boolean> {
    const target = this.cfg.TENANT_CNAME_TARGET?.toLowerCase().replace(/\.$/, '');
    const ips = (this.cfg.TENANT_SERVER_IPS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!target && ips.length === 0) return true;
    if (target && (await this.dns.cname(hostname)).includes(target)) return true;
    if (ips.length) {
      const found = await this.dns.a(hostname);
      if (found.some((ip) => ips.includes(ip))) return true;
    }
    return false;
  }
}
