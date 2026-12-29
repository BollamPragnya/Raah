import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { TeamService } from '../application/team.service';

class BranchDto {
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @IsString() @MinLength(2) @MaxLength(20) code!: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
}
class BranchPatchDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsIn(['ACTIVE', 'CLOSED']) status?: string;
}
class InviteDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MaxLength(30) role!: string;
  @IsOptional() @IsUUID() branchId?: string;
}
class MemberPatchDto {
  @IsOptional() @IsString() @MaxLength(30) role?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() branchId?: string | null;
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED']) status?: 'ACTIVE' | 'SUSPENDED';
}

@ApiTags('tenant-team')
@ApiBearerAuth()
@Controller('tenant')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @TenantScoped('dashboard:read')
  @Get('branches')
  async branches(@CurrentTenant() t: TenantContext) {
    return { items: await this.team.listBranches(t) };
  }

  @TenantScoped('branch:manage')
  @Post('branches')
  createBranch(@CurrentTenant() t: TenantContext, @Body() dto: BranchDto) {
    return this.team.createBranch(t, dto);
  }

  @TenantScoped('branch:manage')
  @Put('branches/:id')
  updateBranch(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BranchPatchDto) {
    return this.team.updateBranch(t, id, dto);
  }

  @TenantScoped('employee:manage')
  @Get('employees')
  async employees(@CurrentTenant() t: TenantContext) {
    return { items: await this.team.listMembers(t) };
  }

  /** Names only, for the "assign to" picker. */
  @TenantScoped('lead:assign')
  @Get('assignees')
  async assignees(@CurrentTenant() t: TenantContext) {
    return { items: await this.team.assignees(t) };
  }

  @TenantScoped('employee:manage')
  @Post('employees/invite')
  invite(@CurrentTenant() t: TenantContext, @Body() dto: InviteDto) {
    return this.team.invite(t, dto);
  }

  @TenantScoped('employee:manage')
  @Put('employees/:userId')
  update(@CurrentTenant() t: TenantContext, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: MemberPatchDto) {
    return this.team.update(t, userId, dto);
  }
}
