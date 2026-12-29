import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import type { Response } from 'express';
import { Roles } from '../../../common/auth/auth.decorators';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { CrmReportsService, Range } from '../application/crm-reports.service';
import { CustomersService } from '../application/customers.service';
import { LeadsService } from '../application/leads.service';
import { LEAD_SOURCES, LEAD_STATUSES, SERVICES } from '../domain/lead-workflow';

class CustomerDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsString() @MaxLength(40) source?: string;
  @IsOptional() @IsBoolean() consent?: boolean;
  @IsOptional() @IsUUID() branchId?: string;
}
class CustomerPatchDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() ownerId?: string | null;
}
class LeadDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MaxLength(20) phone!: string;
  @IsOptional() @IsEmail() email?: string;
  @IsIn(LEAD_SOURCES as unknown as string[]) source!: string;
  @IsOptional() @IsIn(SERVICES as unknown as string[]) serviceInterest?: string;
  @IsOptional() @IsString() @MaxLength(120) destination?: string;
  @IsOptional() @IsDateString() travelFrom?: string;
  @IsOptional() @IsInt() @Min(1) @Max(500) travellers?: number;
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) expectedValuePaise?: number;
  @IsOptional() @IsUUID() assigneeId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}
class ImportRowDto {
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(30) phone!: string;
  @IsOptional() @IsString() @MaxLength(200) email?: string;
  @IsOptional() @IsString() @MaxLength(20) source?: string;
  @IsOptional() @IsString() @MaxLength(20) serviceInterest?: string;
  @IsOptional() @IsString() @MaxLength(120) destination?: string;
}
class ImportDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ImportRowDto) rows!: ImportRowDto[];
}
class StatusDto {
  @IsIn(LEAD_STATUSES as unknown as string[]) status!: string;
  @IsOptional() @IsString() @MaxLength(500) lostReason?: string;
}
class AssignDto {
  @ValidateIf((_, v) => v !== null) @IsUUID() assigneeId!: string | null;
}
class FollowUpDto {
  @IsDateString() at!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
class NoteDto {
  @IsString() @MinLength(1) @MaxLength(2000) body!: string;
}

const num = (v?: string) => (v ? Number(v) : undefined);
const range = (from?: string, to?: string): Range => ({ from: from ? new Date(from) : undefined, to: to ? new Date(to) : undefined });

@ApiTags('tenant-crm')
@ApiBearerAuth()
@Controller('tenant')
export class CrmController {
  constructor(
    private readonly customers: CustomersService,
    private readonly leads: LeadsService,
    private readonly reports: CrmReportsService,
  ) {}

  // -- customers -------------------------------------------------------------------------------------------

  @TenantScoped('customer:read')
  @Get('customers')
  listCustomers(@CurrentTenant() t: TenantContext, @Query('search') search?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.customers.list(t, { search, page: num(page), pageSize: num(pageSize) });
  }

  @TenantScoped('customer:write')
  @Post('customers')
  @RateLimit({ name: 'tenant-customer-create', limit: 120, windowSeconds: 600, by: ['user'] })
  createCustomer(@CurrentTenant() t: TenantContext, @Body() dto: CustomerDto) {
    return this.customers.create(t, dto);
  }

  @TenantScoped('customer:read')
  @Get('customers/:id')
  getCustomer(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.customers.get(t, id);
  }

  @TenantScoped('customer:write')
  @Put('customers/:id')
  updateCustomer(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CustomerPatchDto) {
    return this.customers.update(t, id, dto);
  }

  // -- leads -----------------------------------------------------------------------------------------------

  @TenantScoped('lead:read')
  @Get('leads')
  listLeads(@CurrentTenant() t: TenantContext, @Query('status') status?: string, @Query('assigneeId') assigneeId?: string, @Query('source') source?: string, @Query('search') search?: string, @Query('followUpDue') followUpDue?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.leads.list(t, { status: status?.split(',').filter((s) => (LEAD_STATUSES as readonly string[]).includes(s)), assigneeId: assigneeId && /^[0-9a-f-]{36}$/i.test(assigneeId) ? assigneeId : undefined, source, search, followUpDue: followUpDue === 'true', page: num(page), pageSize: num(pageSize) });
  }

  @TenantScoped('lead:write')
  @Post('leads')
  @RateLimit({ name: 'tenant-lead-create', limit: 300, windowSeconds: 600, by: ['user'] })
  createLead(@CurrentTenant() t: TenantContext, @Body() dto: LeadDto) {
    return this.leads.create(t, dto);
  }

  @TenantScoped('lead:write')
  @Post('leads/import')
  @HttpCode(200)
  @RateLimit({ name: 'tenant-lead-import', limit: 10, windowSeconds: 3600, by: ['user'] })
  importLeads(@CurrentTenant() t: TenantContext, @Body() dto: ImportDto) {
    return this.leads.import(t, dto.rows.map((r) => ({ ...r, source: r.source ?? 'IMPORT' })));
  }

  @TenantScoped('report:read')
  @Get('leads/export')
  @RateLimit({ name: 'tenant-lead-export', limit: 10, windowSeconds: 3600, by: ['user'] })
  async exportLeads(@CurrentTenant() t: TenantContext, @Res() res: Response) {
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', 'attachment; filename="leads.csv"');
    res.send(await this.leads.exportCsv(t));
  }

  @TenantScoped('lead:read')
  @Get('leads/:id')
  getLead(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.leads.get(t, id);
  }

  @TenantScoped('lead:write')
  @Post('leads/:id/status')
  @HttpCode(200)
  setStatus(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.leads.setStatus(t, id, dto.status, dto.lostReason);
  }

  @TenantScoped('lead:assign')
  @Post('leads/:id/assign')
  @HttpCode(200)
  assign(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    return this.leads.assign(t, id, dto.assigneeId);
  }

  @TenantScoped('lead:write')
  @Post('leads/:id/follow-up')
  @HttpCode(200)
  followUp(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FollowUpDto) {
    return this.leads.scheduleFollowUp(t, id, new Date(dto.at), dto.note);
  }

  @TenantScoped('lead:write')
  @Post('leads/:id/notes')
  note(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.leads.addNote(t, id, dto.body);
  }

  @TenantScoped('lead:write', 'customer:write')
  @Post('leads/:id/convert')
  @HttpCode(200)
  convert(@CurrentTenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.leads.convert(t, id);
  }

  // -- numbers ---------------------------------------------------------------------------------------------

  @TenantScoped('dashboard:read')
  @Get('crm/summary')
  summary(@CurrentTenant() t: TenantContext, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reports.summary(t, range(from, to));
  }

  @TenantScoped('report:read')
  @Get('crm/performance')
  async performance(@CurrentTenant() t: TenantContext, @Query('from') from?: string, @Query('to') to?: string) {
    return { items: await this.reports.performance(t, range(from, to)) };
  }

  @TenantScoped('report:read')
  @Get('crm/sources')
  async sources(@CurrentTenant() t: TenantContext, @Query('from') from?: string, @Query('to') to?: string) {
    return { items: await this.reports.sources(t, range(from, to)) };
  }
}

@ApiTags('tenant-crm')
@ApiBearerAuth()
@Controller('admin/tenants')
export class CrmAdminController {
  constructor(private readonly reports: CrmReportsService) {}

  /** Platform staff see activity totals for a business, never its customers' or leads' personal details. */
  @Roles('ADMIN', 'OPS_MANAGER', 'FINANCE')
  @Get(':id/stats')
  stats(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.tenantStats(id);
  }
}
