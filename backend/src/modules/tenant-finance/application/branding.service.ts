import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { normalizePhone } from '../../identity';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { HEX, httpsUrl, primaryReadable, SOCIAL_KEYS } from '../../../common/tenant/brand-rules';

export interface BrandingInput {
  displayName?: string;
  logoUrl?: string | null;
  faviconUrl?: string | null;
  primaryColor?: string;
  secondaryColor?: string;
  websiteTitle?: string | null;
  websiteDescription?: string | null;
  supportEmail?: string | null;
  supportPhone?: string | null;
  social?: Record<string, string>;
  footerText?: string | null;
  legalName?: string | null;
  businessEmail?: string | null;
  businessPhone?: string | null;
  address?: string | null;
  website?: string | null;
  gstin?: string | null;
}

/** The identity printed on a quotation or customer document. Plain data, safe to freeze on a record. */
export interface DocumentBrand {
  /** OWN = the business's own identity; ANYTYMFLY = official AnytymFly branding (franchise, direct). */
  source: 'OWN' | 'ANYTYMFLY';
  displayName: string;
  legalName: string | null;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
  gstin: string | null;
}

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** Business types that present their own brand to customers. Franchise and AnytymFly Direct use the AnytymFly brand. */
export const OWN_BRAND_TYPES = ['WHITE_LABEL', 'LEAD_BASED'] as const;

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const text = (v: string | null | undefined, max: number, what: string): string | null => {
  const t = v?.trim();
  if (!t) return null;
  if (t.length > max) throw new AppError('VALIDATION_FAILED', `${what} is too long (${max} characters at most)`);
  // Branding is shown on a public website: no markup of any kind is stored.
  if (/[<>]/.test(t)) throw new AppError('VALIDATION_FAILED', `${what} cannot contain < or >`);
  return t;
};

/** A white-label business's look: name, logo, colours, contact details. Plain data only; the storefront renders it safely. */
@Injectable()
export class BrandingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /** Until a partner uploads its own logo, its pages carry the AnytymFly logo. */
  private defaultLogo(): string {
    return `${this.cfg.PUBLIC_WEB_URL.replace(/\/+$/, '')}/images/anytymfly-logo-480.png`;
  }

  async get(tenantId: string) {
    const row = await this.prisma.tenantBranding.findUnique({ where: { tenantId } });
    if (row) return { ...row, logoUrl: row.logoUrl ?? this.defaultLogo() };
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } });
    return { tenantId, displayName: t.name, legalName: null, businessEmail: null, businessPhone: null, address: null, website: null, gstin: null, logoUrl: this.defaultLogo(), faviconUrl: null, primaryColor: '#0679ab', secondaryColor: '#d93f2e', websiteTitle: null, websiteDescription: null, supportEmail: null, supportPhone: null, social: {}, footerText: null, updatedAt: null };
  }

  /**
   * The identity to print on a customer document for this business. One place decides it, so quotations, proposals and
   * confirmations never duplicate the rule: white-label and lead-based partners present themselves; franchises and
   * AnytymFly Direct present AnytymFly.
   */
  async documentBrand(tenantId: string): Promise<DocumentBrand> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { type: true, name: true } });
    if (!(OWN_BRAND_TYPES as readonly string[]).includes(t.type)) {
      return { source: 'ANYTYMFLY', displayName: 'AnytymFly', legalName: null, logoUrl: null, primaryColor: '#0679ab', secondaryColor: '#d93f2e', email: null, phone: null, address: null, website: null, gstin: null };
    }
    const b = await this.get(tenantId);
    return { source: 'OWN', displayName: b.displayName || t.name, legalName: b.legalName ?? null, logoUrl: b.logoUrl ?? null, primaryColor: b.primaryColor, secondaryColor: b.secondaryColor, email: b.businessEmail ?? b.supportEmail ?? null, phone: b.businessPhone ?? b.supportPhone ?? null, address: b.address ?? null, website: b.website ?? null, gstin: b.gstin ?? null };
  }

  async set(t: TenantContext, i: BrandingInput) {
    if (!(OWN_BRAND_TYPES as readonly string[]).includes(t.tenantType)) throw new AppError('FORBIDDEN', 'Branding is for white-label and lead-based businesses. Franchises use the AnytymFly brand.');
    const before = await this.get(t.tenantId);
    const url = (v: string | null | undefined, what: string): string | null => {
      if (v === undefined) return undefined as never;
      if (v === null || v === '' || (what === 'Logo' && v === this.defaultLogo())) return null; // the default is not stored: it follows the platform logo
      // A file uploaded through the platform's own checked pipeline is served from its storage address (plain http on a dev machine).
      if (v.startsWith(this.storage.publicUrl('media/'))) return v;
      const u = httpsUrl(v);
      if (!u) throw new AppError('VALIDATION_FAILED', `${what} must be a full https:// address`);
      return u;
    };
    const color = (v: string | undefined, what: string): string | undefined => {
      if (v === undefined) return undefined;
      if (!HEX.test(v)) throw new AppError('VALIDATION_FAILED', `${what} must look like #0679ab`);
      return v.toLowerCase();
    };
    const primary = color(i.primaryColor, 'Primary colour');
    if (primary && !primaryReadable(primary)) throw new AppError('VALIDATION_FAILED', 'That primary colour is too light: white button text would be hard to read. Pick a darker shade.');

    let social: Record<string, string> | undefined;
    if (i.social) {
      social = {};
      for (const [k, v] of Object.entries(i.social)) {
        if (!(SOCIAL_KEYS as readonly string[]).includes(k)) throw new AppError('VALIDATION_FAILED', `Unknown social link "${k}"`);
        if (!v) continue;
        const u = httpsUrl(v);
        if (!u) throw new AppError('VALIDATION_FAILED', `The ${k} link must be a full https:// address`);
        social[k] = u;
      }
    }
    let phone: string | null | undefined;
    if (i.supportPhone !== undefined) {
      phone = i.supportPhone ? (normalizePhone(i.supportPhone) ?? null) : null;
      if (i.supportPhone && !phone) throw new AppError('VALIDATION_FAILED', 'Support phone number is not valid');
    }
    if (i.supportEmail && !EMAIL.test(i.supportEmail.trim())) throw new AppError('VALIDATION_FAILED', 'Support email is not valid');

    let businessPhone: string | null | undefined;
    if (i.businessPhone !== undefined) {
      businessPhone = i.businessPhone ? (normalizePhone(i.businessPhone) ?? null) : null;
      if (i.businessPhone && !businessPhone) throw new AppError('VALIDATION_FAILED', 'Business phone number is not valid');
    }
    if (i.businessEmail && !EMAIL.test(i.businessEmail.trim())) throw new AppError('VALIDATION_FAILED', 'Business email is not valid');
    let website: string | null | undefined;
    if (i.website !== undefined) {
      website = i.website ? httpsUrl(i.website) : null;
      if (i.website && !website) throw new AppError('VALIDATION_FAILED', 'Website must be a full https:// address');
    }
    let gstin: string | null | undefined;
    if (i.gstin !== undefined) {
      gstin = i.gstin?.trim() ? i.gstin.trim().toUpperCase() : null;
      if (gstin && !GSTIN.test(gstin)) throw new AppError('VALIDATION_FAILED', 'GST number is not valid (15 characters, for example 29ABCDE1234F1Z5)');
    }

    const name = i.displayName === undefined ? undefined : text(i.displayName, 80, 'Business name');
    if (i.displayName !== undefined && !name) throw new AppError('VALIDATION_FAILED', 'Business name is required');
    const data = {
      displayName: name ?? undefined,
      logoUrl: url(i.logoUrl, 'Logo'),
      faviconUrl: url(i.faviconUrl, 'Favicon'),
      primaryColor: primary,
      secondaryColor: color(i.secondaryColor, 'Secondary colour'),
      websiteTitle: i.websiteTitle === undefined ? undefined : text(i.websiteTitle, 70, 'Website title'),
      websiteDescription: i.websiteDescription === undefined ? undefined : text(i.websiteDescription, 200, 'Website description'),
      supportEmail: i.supportEmail === undefined ? undefined : i.supportEmail?.trim().toLowerCase() || null,
      supportPhone: phone,
      social: social as Prisma.InputJsonValue | undefined,
      footerText: i.footerText === undefined ? undefined : text(i.footerText, 300, 'Footer text'),
      legalName: i.legalName === undefined ? undefined : text(i.legalName, 120, 'Legal business name'),
      businessEmail: i.businessEmail === undefined ? undefined : i.businessEmail?.trim().toLowerCase() || null,
      businessPhone,
      address: i.address === undefined ? undefined : text(i.address, 300, 'Business address'),
      website,
      gstin,
      updatedBy: t.userId,
    };
    const row = await this.prisma.tenantBranding.upsert({
      where: { tenantId: t.tenantId },
      create: { tenantId: t.tenantId, displayName: name ?? before.displayName, ...strip(data) },
      update: strip(data),
    });
    await this.audit.record({ actorId: t.userId, action: 'tenant.branding.update', entityType: 'Tenant', entityId: t.tenantId, before, after: row });
    return row;
  }
}

/** Drops keys that were not sent, so an update never wipes a field the form did not mention. */
function strip<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
