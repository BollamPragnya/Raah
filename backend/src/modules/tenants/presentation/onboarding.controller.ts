import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { OnboardingService } from '../application/onboarding.service';

class ApplicationDto {
  @IsString() @MinLength(2) @MaxLength(120) businessName!: string;
  @IsIn(['FRANCHISE', 'WHITE_LABEL', 'LEAD_BASED']) type!: 'FRANCHISE' | 'WHITE_LABEL' | 'LEAD_BASED';
  @IsString() @MinLength(2) @MaxLength(120) ownerName!: string;
  @IsEmail() @MaxLength(200) email!: string;
  @IsString() @Length(7, 20) phone!: string;
  @IsString() @MinLength(5) @MaxLength(300) address!: string;
  @IsString() @MinLength(2) @MaxLength(80) country!: string;
  @IsString() @MinLength(2) @MaxLength(80) state!: string;
  @IsString() @MinLength(2) @MaxLength(80) city!: string;
  @IsOptional() @IsString() @MaxLength(60) registrationNumber?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @IsString() @MaxLength(253) requestedDomain?: string;
  @IsOptional() @IsString() @MaxLength(40) requestedSubdomain?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
}

class EmailDto {
  @IsEmail() email!: string;
}
class NoteDto {
  @IsString() @MinLength(3) @MaxLength(1000) note!: string;
}
class OptionalNoteDto {
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
class ProvisionDto {
  @IsOptional() @IsString() @MaxLength(40) slug?: string;
}
class OwnerDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsEmail() @MaxLength(200) email!: string;
}
class AgreementDto {
  @IsString() @MaxLength(20) version!: string;
}
class PreviewInviteDto {
  @IsString() @MinLength(20) @MaxLength(200) token!: string;
}
class AcceptInviteDto {
  @IsString() @MinLength(20) @MaxLength(200) token!: string;
  @IsOptional() @IsString() @MaxLength(200) password?: string;
  @IsOptional() @IsBoolean() acceptAgreement?: boolean;
  /** The owner's full name, typed to accept the agreement that came with the invitation. */
  @IsOptional() @IsString() @MaxLength(120) typedName?: string;
}

class InviteFileDto {
  @IsString() @MinLength(20) @MaxLength(200) token!: string;
  @IsString() @MaxLength(64) agreementId!: string;
}

@ApiTags('tenant-onboarding')
@Controller()
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  // -- applicant -------------------------------------------------------------------------------------------

  @Public()
  @Post('partner-applications')
  @RateLimit({ name: 'tenant-apply', limit: 5, windowSeconds: 3600, by: ['ip'], failClosed: true })
  submit(@Body() dto: ApplicationDto) {
    return this.onboarding.submit(dto);
  }

  /** POST rather than GET so the email does not end up in URLs and access logs. */
  @Public()
  @Post('partner-applications/:reference/status')
  @HttpCode(200)
  @RateLimit({ name: 'tenant-apply-status', limit: 20, windowSeconds: 3600, by: ['ip'], failClosed: true })
  status(@Param('reference') reference: string, @Body() dto: EmailDto) {
    return this.onboarding.status(reference, dto.email);
  }

  @Public()
  @Put('partner-applications/:reference')
  @RateLimit({ name: 'tenant-apply-update', limit: 10, windowSeconds: 3600, by: ['ip'], failClosed: true })
  resubmit(@Param('reference') reference: string, @Body() dto: ApplicationDto) {
    return this.onboarding.resubmit(reference, dto);
  }

  /** POST, so the token stays out of URLs and access logs. */
  @Public()
  @Post('tenant-invites/preview')
  @HttpCode(200)
  @RateLimit({ name: 'tenant-invite-preview', limit: 30, windowSeconds: 3600, by: ['ip'], failClosed: true })
  preview(@Body() dto: PreviewInviteDto) {
    return this.onboarding.previewInvite(dto.token);
  }

  @Public()
  @Post('tenant-invites/accept')
  @HttpCode(200)
  @RateLimit({ name: 'tenant-invite-accept', limit: 10, windowSeconds: 3600, by: ['ip'], failClosed: true })
  accept(@Body() dto: AcceptInviteDto, @Req() req: Request) {
    return this.onboarding.acceptInvite(dto.token, { password: dto.password, acceptAgreement: dto.acceptAgreement ?? false, typedName: dto.typedName }, { ip: req.ip, userAgent: req.headers['user-agent'] });
  }

  /** The agreement sent with an invitation, readable before the owner has an account. */
  @Public()
  @Post('tenant-invites/agreement-file')
  @HttpCode(200)
  @RateLimit({ name: 'tenant-invite-file', limit: 30, windowSeconds: 3600, by: ['ip'], failClosed: true })
  async agreementFile(@Body() dto: InviteFileDto, @Res() res: Response) {
    const f = await this.onboarding.inviteAgreementFile(dto.token, dto.agreementId);
    res.set({ 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${f.fileName.replace(/[^\w. \-()]/g, '_')}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-length': String(f.body.length) });
    res.end(f.body);
  }

  // -- platform staff --------------------------------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('admin/tenant-applications')
  async list(@Query('status') status?: string) {
    return { items: await this.onboarding.list({ status }) };
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('admin/tenant-applications/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.onboarding.get(id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/tenant-applications/:id/request-changes')
  @HttpCode(200)
  requestChanges(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.onboarding.requestChanges(u, id, dto.note);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/tenant-applications/:id/reject')
  @HttpCode(200)
  reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.onboarding.reject(u, id, dto.note);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/tenant-applications/:id/approve')
  @HttpCode(200)
  approve(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: OptionalNoteDto) {
    return this.onboarding.approve(u, id, dto.note);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/tenant-applications/:id/provision')
  provision(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ProvisionDto) {
    return this.onboarding.provision(u, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/tenants/:id/owner')
  addOwner(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: OwnerDto) {
    return this.onboarding.addOwner(u, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/tenants/:id/owner-invite')
  resendInvite(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.onboarding.resendOwnerInvite(u, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/tenants/:id/agreement')
  agreement(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AgreementDto) {
    return this.onboarding.recordAgreement(u, id, dto.version);
  }
}
