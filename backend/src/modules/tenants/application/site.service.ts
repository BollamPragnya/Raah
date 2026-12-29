import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { LeadsService } from '../../tenant-crm';
import { SubscriptionsService } from '../../tenant-finance';
import { BrandingService } from '../../tenant-finance';
import { DomainsService } from './domains.service';

const same = (a: string | undefined, b: string | undefined): boolean => {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export interface SiteEnquiry {
  name?: string;
  phone: string;
  email?: string;
  destinationInterest?: string;
  productTitle?: string;
  notes?: string;
  travellers?: number;
  travelFrom?: string;
}

/** What a white-label website may know about its business - public details only, never ids or finances. */
@Injectable()
export class SiteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly domains: DomainsService,
    private readonly branding: BrandingService,
    private readonly leads: LeadsService,
    private readonly subs: SubscriptionsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Branding for a hostname, or null when the host is not an active white-label site. */
  async config(host: string | undefined) {
    const site = await this.domains.resolve(host);
    if (!site) return null;
    const services = await this.subs.allowedServices(site.tenantId);
    const type = await this.domains.tenantType(site.tenantId);
    if (type === 'FRANCHISE') {
      // A franchise's website carries the Raah brand; the franchise is named in the footer. Its bookings and enquiries are still credited to it.
      const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: site.tenantId }, select: { name: true } });
      return {
        slug: site.tenantSlug,
        host: site.hostname,
        name: 'Raah',
        logoUrl: `${this.cfg.PUBLIC_WEB_URL.replace(/\/+$/, '')}/images/anytymfly-logo-480.png`,
        faviconUrl: null,
        primaryColor: '#0679ab',
        secondaryColor: '#d93f2e',
        title: 'Raah',
        description: null,
        supportEmail: null,
        supportPhone: null,
        address: null,
        social: {},
        footerText: `Booked through ${t.name}, an authorised Raah franchise.`,
        services,
      };
    }
    const b = await this.branding.get(site.tenantId);
    return {
      slug: site.tenantSlug,
      host: site.hostname,
      name: b.displayName,
      logoUrl: b.logoUrl,
      faviconUrl: b.faviconUrl,
      primaryColor: b.primaryColor,
      secondaryColor: b.secondaryColor,
      title: b.websiteTitle ?? b.displayName,
      description: b.websiteDescription,
      // The website's contact details: the support line if the business set one, otherwise its business contact details.
      supportEmail: b.supportEmail ?? b.businessEmail ?? null,
      supportPhone: b.supportPhone ?? b.businessPhone ?? null,
      address: b.address ?? null,
      social: b.social,
      footerText: b.footerText,
      /** The travel services this business's plan includes (null = all): the website shows only these. */
      services,
    };
  }

  /** Only the tenant storefront (which holds the shared secret) may say which host a request is for. */
  trustedHost(host: string | undefined, secret: string | undefined): string {
    if (!this.cfg.TENANT_SITE_SECRET || !same(secret, this.cfg.TENANT_SITE_SECRET)) throw new AppError('FORBIDDEN', 'Not allowed');
    if (!host) throw new AppError('NOT_FOUND', 'Unknown site');
    return host;
  }

  /** A website enquiry goes to the business that owns the site, and never to Raah's own CRM. */
  async capture(host: string | undefined, secret: string | undefined, e: SiteEnquiry) {
    const site = await this.domains.resolve(this.trustedHost(host, secret));
    if (!site) throw new AppError('NOT_FOUND', 'Unknown site');
    await this.leads.captureFromWebsite(site.tenantId, { name: e.name, phone: e.phone, email: e.email, destination: e.destinationInterest ?? e.productTitle, notes: e.notes, travellers: e.travellers, travelFrom: e.travelFrom });
    return { received: true };
  }
}
