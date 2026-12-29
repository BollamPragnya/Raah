import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { clientIp } from '../../../common/context/correlation-id.middleware';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { StaffAuthService } from '../application/staff-auth.service';
import {
  AdminResetStaffPasswordDto,
  ChangePasswordDto,
  CreateStaffDto,
  DisableTwoFactorDto,
  SetAvatarDto,
  StaffLoginDto,
  TwoFactorCodeDto,
  UpdateStaffDto,
  UpdateStaffProfileDto,
  UpdateStaffStatusDto,
} from './dto/auth.dto';

const ALL_STAFF = ['ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE', 'CONTENT_EDITOR'] as const;

@ApiTags('identity')
@Controller()
export class StaffAuthController {
  constructor(private readonly staff: StaffAuthService) {}

  @Public()
  @Post('auth/staff/login')
  @HttpCode(200)
  @RateLimit(
    { name: 'staff-login-ip', limit: 10, windowSeconds: 600, by: ['ip'], failClosed: true },
    { name: 'staff-login-min', limit: 5, windowSeconds: 60, by: ['ip'], failClosed: true },
  )
  login(@Body() dto: StaffLoginDto, @Req() req: Request) {
    return this.staff.login(dto, { ip: clientIp(req), userAgent: req.header('user-agent') });
  }

  @Public()
  @Post('auth/partner/login')
  @HttpCode(200)
  @RateLimit(
    { name: 'partner-login-ip', limit: 10, windowSeconds: 600, by: ['ip'], failClosed: true },
    { name: 'partner-login-min', limit: 5, windowSeconds: 60, by: ['ip'], failClosed: true },
  )
  partnerLogin(@Body() dto: StaffLoginDto, @Req() req: Request) {
    return this.staff.login(dto, { ip: clientIp(req), userAgent: req.header('user-agent') }, 'PARTNER');
  }

  /** Franchise / white-label users sign in here. Same lockout and 2FA as staff; a staff or partner password never works. */
  @Public()
  @Post('auth/tenant/login')
  @HttpCode(200)
  @RateLimit(
    { name: 'tenant-login-ip', limit: 10, windowSeconds: 600, by: ['ip'], failClosed: true },
    { name: 'tenant-login-min', limit: 5, windowSeconds: 60, by: ['ip'], failClosed: true },
  )
  tenantLogin(@Body() dto: StaffLoginDto, @Req() req: Request) {
    return this.staff.login(dto, { ip: clientIp(req), userAgent: req.header('user-agent') }, 'TENANT');
  }

  @ApiBearerAuth()
  @Post('auth/tenant/password')
  @HttpCode(204)
  @RateLimit({ name: 'tenant-password-change', limit: 5, windowSeconds: 600, by: ['user'] })
  async tenantPassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto): Promise<void> {
    if (user.kind !== 'tenant') throw new AppError('FORBIDDEN', 'Not a tenant account');
    await this.staff.changePassword(user, dto.currentPassword, dto.newPassword);
  }

  @ApiBearerAuth()
  @Post('auth/tenant/2fa/setup')
  @HttpCode(200)
  tenantSetup2fa(@CurrentUser() user: AuthUser) {
    if (user.kind !== 'tenant') throw new AppError('FORBIDDEN', 'Not a tenant account');
    return this.staff.beginTwoFactorSetup(user.sub);
  }

  @ApiBearerAuth()
  @Post('auth/tenant/2fa/enable')
  @HttpCode(204)
  async tenantEnable2fa(@CurrentUser() user: AuthUser, @Body() dto: TwoFactorCodeDto): Promise<void> {
    if (user.kind !== 'tenant') throw new AppError('FORBIDDEN', 'Not a tenant account');
    await this.staff.enableTwoFactor(user.sub, dto.code);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE', 'CONTENT_EDITOR')
  @Post('auth/staff/2fa/setup')
  @HttpCode(200)
  setup2fa(@CurrentUser() user: AuthUser) {
    return this.staff.beginTwoFactorSetup(user.sub);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE', 'CONTENT_EDITOR')
  @Post('auth/staff/2fa/enable')
  @HttpCode(204)
  async enable2fa(@CurrentUser() user: AuthUser, @Body() dto: TwoFactorCodeDto): Promise<void> {
    await this.staff.enableTwoFactor(user.sub, dto.code);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Post('auth/staff/2fa/disable')
  @HttpCode(204)
  @RateLimit({ name: 'staff-2fa-disable', limit: 5, windowSeconds: 600, by: ['user'] })
  async disable2fa(@CurrentUser() user: AuthUser, @Body() dto: DisableTwoFactorDto): Promise<void> {
    await this.staff.disableTwoFactor(user.sub, dto.password, dto.code);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Get('auth/staff/profile')
  profile(@CurrentUser() user: AuthUser) {
    return this.staff.getProfile(user.sub);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Put('auth/staff/profile')
  updateProfile(@CurrentUser() user: AuthUser, @Body() dto: UpdateStaffProfileDto) {
    return this.staff.updateProfile(user.sub, dto);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Put('auth/staff/profile/avatar')
  setAvatar(@CurrentUser() user: AuthUser, @Body() dto: SetAvatarDto) {
    return this.staff.setAvatar(user.sub, dto.assetId);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Delete('auth/staff/profile/avatar')
  removeAvatar(@CurrentUser() user: AuthUser) {
    return this.staff.removeAvatar(user.sub);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Post('auth/staff/password')
  @HttpCode(204)
  @RateLimit({ name: 'staff-password-change', limit: 5, windowSeconds: 600, by: ['user'] })
  async changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto): Promise<void> {
    await this.staff.changePassword(user, dto.currentPassword, dto.newPassword);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Get('auth/staff/sessions')
  sessions(@CurrentUser() user: AuthUser) {
    return this.staff.listSessions(user);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Delete('auth/staff/sessions')
  @HttpCode(204)
  async signOutOthers(@CurrentUser() user: AuthUser): Promise<void> {
    await this.staff.revokeOtherSessions(user);
  }

  @ApiBearerAuth()
  @Roles(...ALL_STAFF)
  @Delete('auth/staff/sessions/:id')
  @HttpCode(204)
  async signOutOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.staff.revokeSession(user, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('admin/staff')
  listStaff() {
    return this.staff.listStaff();
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/staff')
  createStaff(@CurrentUser() actor: AuthUser, @Body() dto: CreateStaffDto) {
    return this.staff.createStaff(actor, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Put('admin/staff/:id')
  updateStaff(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
  ) {
    return this.staff.updateStaff(actor, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Patch('admin/staff/:id/status')
  updateStaffStatus(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffStatusDto,
  ) {
    return this.staff.updateStaffStatus(actor, id, dto.status);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/staff/:id/reset-password')
  resetStaffPassword(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminResetStaffPasswordDto,
  ) {
    return this.staff.resetStaffPassword(actor, id, dto.password);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/staff/:id/revoke-sessions')
  revokeStaffSessions(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.staff.revokeStaffSessionsAdmin(actor, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Delete('admin/staff/:id')
  deleteStaff(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.staff.deleteStaff(actor, id);
  }
}
