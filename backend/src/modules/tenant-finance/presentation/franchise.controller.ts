import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { AllowPendingTenant, CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { FranchiseService } from '../application/franchise.service';
import { TerritoriesService } from '../application/territories.service';

class ScheduleDto {
  @IsInt() @Min(100) amountPaise!: number;
  @IsDateString() dueDate!: string;
}
class FranchiseTermsDto {
  @IsOptional() @IsInt() @Min(0) joiningFeePaise?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(24) @ValidateNested({ each: true }) @Type(() => ScheduleDto) schedule?: ScheduleDto[];
  @IsOptional() @IsBoolean() installmentsAllowed?: boolean;
  @IsOptional() @IsBoolean() joiningFeeRefundable?: boolean;
  @IsOptional() @IsInt() @Min(0) depositPaise?: number;
  @IsOptional() @IsBoolean() depositRefundable?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) requiredDocuments?: string[];
}
class ManualPayDto {
  @IsIn(['BANK_TRANSFER', 'MANUAL']) method!: 'BANK_TRANSFER' | 'MANUAL';
  @IsString() @MaxLength(100) reference!: string;
}
class DepositCollectDto extends ManualPayDto {
  @IsInt() @Min(100) amountPaise!: number;
}
class ReasonDto {
  @IsString() @MaxLength(300) reason!: string;
}
class RefundDto {
  @IsInt() @Min(100) amountPaise!: number;
  @IsString() @MaxLength(300) reason!: string;
  @IsString() @MaxLength(100) reference!: string;
}
class AdjustDto {
  @IsInt() amountPaise!: number;
  @IsIn(['ADJUSTED', 'FORFEITED']) kind!: 'ADJUSTED' | 'FORFEITED';
  @IsString() @MaxLength(300) reason!: string;
  @IsString() @MaxLength(100) reference!: string;
}
class DocumentDto {
  @IsString() @MaxLength(80) name!: string;
  @IsIn(['PENDING', 'RECEIVED', 'VERIFIED', 'REJECTED']) status!: 'PENDING' | 'RECEIVED' | 'VERIFIED' | 'REJECTED';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
class TerritoryDto {
  @IsString() @MaxLength(80) name!: string;
  @IsIn(['COUNTRY', 'STATE', 'CITY', 'REGION']) level!: 'COUNTRY' | 'STATE' | 'CITY' | 'REGION';
  @IsOptional() @IsString() @MaxLength(2) countryCode?: string;
  @IsOptional() @IsString() @MaxLength(80) state?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsUUID() parentId?: string;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
}
class ActiveDto {
  @IsBoolean() active!: boolean;
}
class AssignDto {
  @IsUUID() tenantId!: string;
  @IsOptional() @IsBoolean() exclusive?: boolean;
}
class TransferDto extends AssignDto {
  @IsString() @MaxLength(300) reason!: string;
}

@ApiTags('franchise-admin')
@ApiBearerAuth()
@Controller('admin')
export class FranchiseAdminController {
  constructor(
    private readonly franchise: FranchiseService,
    private readonly territories: TerritoriesService,
  ) {}

  @Roles('ADMIN', 'FINANCE')
  @Get('franchises/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.franchise.get(id);
  }

  @Roles('ADMIN')
  @Put('franchises/:id/terms')
  setTerms(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FranchiseTermsDto) {
    return this.franchise.setTerms(u, id, dto);
  }

  @Roles('ADMIN')
  @Post('franchises/:id/approve')
  @HttpCode(200)
  approve(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.franchise.approve(u, id);
  }

  @Roles('ADMIN')
  @Post('franchises/:id/terminate')
  @HttpCode(200)
  terminate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.franchise.terminate(u, id, dto.reason);
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('franchises/:id/installments/:installmentId/pay')
  @HttpCode(200)
  @RateLimit({ name: 'franchise-fee-pay', limit: 60, windowSeconds: 600, by: ['user'] })
  payInstallment(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('installmentId', ParseUUIDPipe) iid: string, @Body() dto: ManualPayDto) {
    return this.franchise.recordInstallmentPayment(u, id, iid, dto);
  }

  @Roles('ADMIN')
  @Post('franchises/:id/installments/:installmentId/waive')
  @HttpCode(200)
  waive(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('installmentId', ParseUUIDPipe) iid: string, @Body() dto: ReasonDto) {
    return this.franchise.waiveInstallment(u, id, iid, dto.reason);
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('franchises/:id/fee-refund')
  @HttpCode(200)
  refundFee(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RefundDto) {
    return this.franchise.refundJoiningFee(u, id, dto.amountPaise, dto.reason, dto.reference);
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('franchises/:id/deposit/collect')
  @HttpCode(200)
  @RateLimit({ name: 'franchise-deposit', limit: 60, windowSeconds: 600, by: ['user'] })
  collect(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DepositCollectDto) {
    return this.franchise.collectDeposit(u, id, dto);
  }

  @Roles('ADMIN', 'FINANCE')
  @Post('franchises/:id/deposit/refund')
  @HttpCode(200)
  refundDeposit(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RefundDto) {
    return this.franchise.refundDeposit(u, id, dto);
  }

  @Roles('ADMIN')
  @Post('franchises/:id/deposit/adjust')
  @HttpCode(200)
  adjustDeposit(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdjustDto) {
    return this.franchise.adjustDeposit(u, id, dto);
  }

  @Roles('ADMIN')
  @Put('franchises/:id/documents')
  setDocument(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DocumentDto) {
    return this.franchise.setDocumentStatus(u, id, dto.name, dto.status, dto.note);
  }

  // -- territories --

  @Roles('ADMIN', 'FINANCE', 'OPS_MANAGER')
  @Get('territories')
  async list(@Query('level') level?: string) {
    return { items: await this.territories.list({ level }) };
  }

  @Roles('ADMIN')
  @Post('territories')
  create(@CurrentUser() u: AuthUser, @Body() dto: TerritoryDto) {
    return this.territories.create(u, dto);
  }

  @Roles('ADMIN')
  @Put('territories/:id/active')
  setActive(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ActiveDto) {
    return this.territories.setActive(u, id, dto.active);
  }

  @Roles('ADMIN')
  @Post('territories/:id/assign')
  @HttpCode(200)
  assign(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    return this.territories.assign(u, id, dto.tenantId, dto.exclusive ?? true);
  }

  @Roles('ADMIN')
  @Post('territory-assignments/:id/end')
  @HttpCode(204)
  async end(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto): Promise<void> {
    await this.territories.end(u, id, dto.reason);
  }

  @Roles('ADMIN')
  @Post('territory-assignments/:id/transfer')
  @HttpCode(200)
  transfer(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferDto) {
    return this.territories.transfer(u, id, dto.tenantId, dto.reason, dto.exclusive ?? true);
  }
}

@ApiTags('franchise')
@ApiBearerAuth()
@Controller('tenant')
export class FranchiseTenantController {
  constructor(private readonly franchise: FranchiseService) {}

  /** The franchise's own terms, payment schedule, deposit history and territories (read-only). */
  @TenantScoped('finance:read')
  @AllowPendingTenant()
  @Get('franchise')
  get(@CurrentTenant() t: TenantContext) {
    return this.franchise.get(t.tenantId);
  }
}
