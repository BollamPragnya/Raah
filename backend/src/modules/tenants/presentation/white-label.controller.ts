import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { BrandingService } from '../../tenant-finance';
import { DomainsService } from '../application/domains.service';
import { SiteService } from '../application/site.service';
import { timingSafeEqual } from 'node:crypto';
import { Inject } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';

class BrandingDto {
  @IsOptional() @IsString() @MaxLength(80) displayName?: string;
  @IsOptional() @IsString() @MaxLength(500) logoUrl?: string | null;
  @IsOptional() @IsString() @MaxLength(500) faviconUrl?: string | null;
  @IsOptional() @IsString() @MaxLength(7) primaryColor?: string;
  @IsOptional() @IsString() @MaxLength(7) secondaryColor?: string;
  @IsOptional() @IsString() @MaxLength(100) websiteTitle?: string | null;
  @IsOptional() @IsString() @MaxLength(300) websiteDescription?: string | null;
  @IsOptional() @IsString() @MaxLength(200) supportEmail?: string | null;
  @IsOptional() @IsString() @MaxLength(30) supportPhone?: string | null;
  @IsOptional() @IsObject() social?: Record<string, string>;
  @IsOptional() @IsString() @MaxLength(400) footerText?: string | null;
  @IsOptional() @IsString() @MaxLength(120) legalName?: string | null;
  @IsOptional() @IsString() @MaxLength(200) businessEmail?: string | null;
  @IsOptional() @IsString() @MaxLength(30) businessPhone?: string | null;
  @IsOptional() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @IsString() @MaxLength(300) website?: string | null;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string | null;
}
class DomainDto {
  @IsString() @MaxLength(253) hostname!: string;
}
class ReasonDto {
  @IsString() @MaxLength(300) reason!: string;
}

// -- the business ----------------------------------------------------------------------------------------------

@ApiTags('white-label')
@ApiBearerAuth()
@Controller('tenant')
export class WhiteLabelController {
  constructor(
    private readonly branding: BrandingService,
    private readonly domains: DomainsService,
  ) {}

  @TenantScoped('dashboard:read')
  @Get('branding')
  getBranding(@CurrentTenant() t: TenantContext) {
    return this.branding.get(t.tenantId);
  }

  /** The identity printed on this business's quotations, proposals and confirmations (own brand, or AnytymFly's). */
  @TenantScoped('dashboard:read')
  @Get('document-brand')
  documentBrand(@CurrentTenant() t: TenantContext) {
    return this.branding.documentBrand(t.tenantId);
  }

  @TenantScoped('branding:write')
  @Put('branding')
  setBranding(@CurrentTenant() t: TenantContext, @Body() dto: BrandingDto) {
    return this.branding.set(t, dto);
  }

  @TenantScoped('domain:manage')
  @Get('domains')
  async listDomains(@CurrentTenant() t: TenantContext) {
    return { items: await this.domains.list(t.tenantId) };
  }

  @TenantScoped('domain:manage')
  @Post('domains')
  @RateLimit({ name: 'tenant-domain-add', limit: 20, windowSeconds: 3600, by: ['user'] })
  addDomain(@CurrentTenant() t: TenantContext, @Body() dto: DomainDto) {
    return this.domains.add(t, dto.hostname);
  }

  @TenantScoped('domain:manage')
  @Post('domains/:id/verify')
  @HttpCode(200)
  @RateLimit({ name: 'tenant-domain-verify', limit: 60, windowSeconds: 3600, by: ['user'] })
  verify(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.domains.verify(t, id);
  }

  @TenantScoped('domain:manage')
  @Post('domains/:id/activate')
  @HttpCode(200)
  @RateLimit({ name: 'tenant-domain-activate', limit: 60, windowSeconds: 3600, by: ['user'] })
  activate(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.domains.activate(t, id);
  }

  @TenantScoped('domain:manage')
  @Delete('domains/:id')
  @HttpCode(204)
  async remove(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.domains.remove(t, id);
  }
}

// -- AnytymFly staff -------------------------------------------------------------------------------------------

@ApiTags('white-label')
@ApiBearerAuth()
@Controller('admin')
export class WhiteLabelAdminController {
  constructor(
    private readonly branding: BrandingService,
    private readonly domains: DomainsService,
  ) {}

  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('tenants/:id/branding')
  getBranding(@Param('id', ParseUUIDPipe) id: string) {
    return this.branding.get(id);
  }

  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('tenants/:id/domains')
  async listDomains(@Param('id', ParseUUIDPipe) id: string) {
    return { items: await this.domains.list(id) };
  }

  @Roles('ADMIN')
  @Post('tenant-domains/:id/suspend')
  @HttpCode(204)
  async suspend(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto): Promise<void> {
    await this.domains.suspend(u.sub, id, dto.reason);
  }

  @Roles('ADMIN')
  @Post('tenant-domains/:id/reinstate')
  @HttpCode(204)
  async reinstate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.domains.reinstate(u.sub, id);
  }
}

// -- the public edge: what a website and the TLS proxy may ask ---------------------------------------------------

@ApiTags('white-label')
@Controller()
export class SiteController {
  constructor(
    private readonly site: SiteService,
    private readonly domains: DomainsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Branding for a website's own hostname. Public details only; an unknown or inactive host is a plain 404. */
  @Public()
  @Get('public/site-config')
  @Header('Cache-Control', 'public, max-age=30, s-maxage=60')
  @RateLimit({ name: 'site-config', limit: 300, windowSeconds: 60, by: ['ip'] })
  async config(@Query('host') host?: string) {
    const c = await this.site.config(host);
    if (!c) throw new AppError('NOT_FOUND', 'Unknown site');
    return c;
  }

  /**
   * Caddy's on-demand TLS asks here before it requests a certificate: 200 only for a hostname we serve. Needs the shared
   * secret, so the internet cannot use it to probe which domains are customers; without a configured secret it is off.
   */
  @Public()
  @Get('internal/tls/allow')
  @RateLimit({ name: 'tls-ask', limit: 600, windowSeconds: 60, by: ['ip'] })
  async allow(@Query('domain') domain?: string, @Query('secret') secret?: string) {
    const expected = this.cfg.TLS_ASK_SECRET;
    const ok = !!expected && !!secret && secret.length === expected.length && timingSafeEqual(Buffer.from(secret), Buffer.from(expected));
    if (!ok || !(await this.domains.tlsAllowed(domain))) throw new AppError('NOT_FOUND', 'Not found');
    return { allowed: true };
  }
}
