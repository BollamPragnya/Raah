import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { OnboardingService } from '../application/onboarding.service';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { AllowPendingTenant, CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { TenantsService } from '../application/tenants.service';

class CreateTenantDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  /** Optional: derived from the name when left out. */
  @IsOptional() @IsString() @Matches(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/) slug?: string;
  @IsIn(['FRANCHISE', 'WHITE_LABEL', 'LEAD_BASED']) type!: 'FRANCHISE' | 'WHITE_LABEL' | 'LEAD_BASED';
  /** Give both to create the owner and send the invitation in the same step. */
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) ownerName?: string;
  @IsOptional() @IsEmail() @MaxLength(200) ownerEmail?: string;
  /** A published agreement template to send with the owner's invitation. */
  @IsOptional() @IsUUID() agreementTemplateId?: string;
}

class UpdateTenantDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/) slug?: string;
}

class StatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED']) status!: 'ACTIVE' | 'SUSPENDED';
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

@ApiTags('tenants')
@ApiBearerAuth()
@Controller()
export class TenantsController {
  constructor(
    private readonly tenants: TenantsService,
    private readonly onboarding: OnboardingService,
  ) {}

  /** The businesses this user may switch between. Never lists anything the user is not a member of. */
  @Get('tenant/memberships')
  memberships(@CurrentUser() user: AuthUser) {
    if (user.kind !== 'tenant') throw new AppError('FORBIDDEN', 'Not a tenant account');
    return this.tenants.myMemberships(user.sub);
  }

  /** The active business (X-Tenant-Id), the caller's role in it, and what that role may do. */
  @TenantScoped()
  @AllowPendingTenant()
  @Get('tenant/me')
  me(@CurrentTenant() t: TenantContext) {
    return this.tenants.current(t);
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('admin/tenants')
  async list(@Query('type') type?: string, @Query('status') status?: string) {
    return { items: await this.tenants.list({ type, status }) };
  }

  /** Used by the Add business form to reject an owner email that already has an account, before the final step. */
  @Roles('ADMIN')
  @Get('admin/tenant-owner-email')
  async ownerEmail(@Query('email') email = '') {
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new AppError('VALIDATION_FAILED', 'Enter a valid email address');
    return { available: await this.onboarding.ownerEmailAvailable(email) };
  }

  @Roles('ADMIN', 'FINANCE')
  @Get('admin/tenants/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.tenants.get(id);
  }

  @Roles('ADMIN')
  @Post('admin/tenants')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTenantDto) {
    if (!!dto.ownerName !== !!dto.ownerEmail) throw new AppError('VALIDATION_FAILED', 'Give both the owner\'s name and email, or neither');
    if (dto.ownerName && dto.ownerEmail) return this.onboarding.createWithOwner(user, { name: dto.name, slug: dto.slug, type: dto.type, ownerName: dto.ownerName, ownerEmail: dto.ownerEmail, agreementTemplateId: dto.agreementTemplateId });
    return this.tenants.create(user, dto);
  }

  @Roles('ADMIN')
  @Put('admin/tenants/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTenantDto) {
    return this.tenants.update(user, id, dto);
  }

  @Roles('ADMIN')
  @Delete('admin/tenants/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.tenants.remove(user, id);
  }

  @Roles('ADMIN')
  @Post('admin/tenants/:id/status')
  setStatus(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.tenants.setStatus(user, id, dto.status, dto.reason);
  }
}
