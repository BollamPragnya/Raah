import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { clientIp } from '../../../common/context/correlation-id.middleware';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { AGREEMENT_KINDS, AgreementsService, type AgreementKind } from '../application/agreements.service';

class TemplateDto {
  @IsIn(AGREEMENT_KINDS as unknown as string[]) kind!: AgreementKind;
  @IsString() @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(1000) summary?: string;
  @IsString() @MaxLength(120) fileName!: string;
  @IsString() contentBase64!: string;
}
class UploadDto {
  @IsString() @MaxLength(120) title!: string;
  @IsString() @MaxLength(30) version!: string;
  @IsOptional() @IsString() @MaxLength(1000) summary?: string;
  @IsString() @MaxLength(120) fileName!: string;
  @IsString() contentBase64!: string;
}
class AttachDto {
  @IsOptional() @IsUUID() templateId?: string;
  @IsOptional() @ValidateNested() @Type(() => UploadDto) upload?: UploadDto;
}
class ReasonDto {
  @IsString() @MaxLength(300) reason!: string;
}
class AcceptDto {
  @IsString() @MaxLength(120) typedName!: string;
}

/** The file goes straight to the caller over the authenticated request: no link, nothing to share or guess. */
function send(res: Response, f: { fileName: string; body: Buffer }): void {
  res.set({ 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${f.fileName.replace(/[^\w. \-()]/g, '_')}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-length': String(f.body.length) });
  res.end(f.body);
}

@ApiTags('agreements-admin')
@ApiBearerAuth()
@Controller('admin')
export class AgreementsAdminController {
  constructor(private readonly agreements: AgreementsService) {}

  @Roles('ADMIN', 'FINANCE')
  @Get('agreement-templates')
  async templates() {
    return { items: await this.agreements.listTemplates(), kinds: AGREEMENT_KINDS };
  }

  @Roles('ADMIN')
  @Post('agreement-templates')
  @RateLimit({ name: 'agreement-upload', limit: 20, windowSeconds: 3600, by: ['user'] })
  upload(@CurrentUser() u: AuthUser, @Body() dto: TemplateDto) {
    return this.agreements.uploadTemplate(u, dto);
  }

  @Roles('ADMIN')
  @Post('agreement-templates/:id/publish')
  @HttpCode(200)
  publish(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.agreements.publishTemplate(u, id);
  }

  @Roles('ADMIN')
  @Post('agreement-templates/:id/retire')
  @HttpCode(204)
  async retire(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.agreements.retireTemplate(u, id);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('agreement-templates/:id/download')
  async downloadTemplate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    send(res, await this.agreements.templateFile(u, id, clientIp(req)));
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('tenants/:id/agreements')
  async list(@Param('id', ParseUUIDPipe) id: string) {
    return { items: await this.agreements.listFor(id), history: await this.agreements.history(id) };
  }

  @Roles('ADMIN')
  @Post('tenants/:id/agreements')
  @RateLimit({ name: 'agreement-attach', limit: 30, windowSeconds: 3600, by: ['user'] })
  attach(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AttachDto) {
    return this.agreements.attach(u, id, dto);
  }

  @Roles('ADMIN')
  @Post('agreements/:id/void')
  @HttpCode(204)
  async voidIt(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto): Promise<void> {
    await this.agreements.void(u, id, dto.reason);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('agreements/:id/download')
  async download(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    send(res, await this.agreements.file(id, { scope: null, actorId: u.sub, actorType: 'STAFF' }, clientIp(req)));
  }
}

@ApiTags('agreements')
@ApiBearerAuth()
@Controller('tenant/agreements')
export class AgreementsTenantController {
  constructor(private readonly agreements: AgreementsService) {}

  /** The business's agreements and the history of them. Owners and admins only: it is a commercial contract. */
  @TenantScoped('settings:write')
  @Get()
  async list(@CurrentTenant() t: TenantContext) {
    return { items: await this.agreements.listFor(t.tenantId), history: await this.agreements.history(t.tenantId) };
  }

  @TenantScoped('settings:write')
  @Get(':id/download')
  @RateLimit({ name: 'agreement-download', limit: 60, windowSeconds: 3600, by: ['user'] })
  async download(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    send(res, await this.agreements.file(id, { scope: t.tenantId, actorId: t.userId, actorType: 'TENANT' }, clientIp(req)));
  }

  @TenantScoped('settings:write')
  @Post(':id/accept')
  @HttpCode(200)
  @RateLimit({ name: 'agreement-accept', limit: 10, windowSeconds: 3600, by: ['user'] })
  accept(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AcceptDto, @Req() req: Request) {
    return this.agreements.accept(t, id, dto, { ip: clientIp(req), userAgent: req.header('user-agent') ?? undefined });
  }
}
