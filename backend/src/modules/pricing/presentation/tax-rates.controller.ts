import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsISO8601, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { TaxRatesService } from '../application/tax-rates.service';

class TcsDto {
  /** TCS rate up to the yearly threshold, as a percentage. */
  @IsNumber() @Min(0) @Max(100) lowPct!: number;
  /** TCS rate above the threshold, as a percentage. Defaults to the current one. */
  @IsOptional() @IsNumber() @Min(0) @Max(100) highPct?: number;
  /** Yearly threshold in paise. Defaults to the current one. */
  @IsOptional() @IsInt() @Min(0) thresholdPaise?: number;
  /** Defaults to PACKAGE (overseas packages). */
  @IsOptional() @IsString() @MaxLength(30) productType?: string;
}

export class TaxRateDto {
  /** Service accounting code for the product type (4-8 digits). */
  @IsOptional() @IsString() @Matches(/^\d{4,8}$/, { message: 'A SAC is 4 to 8 digits' }) sac?: string;
  @IsOptional() @IsString() @MaxLength(30) productType?: string;
  /** GST rate as a percentage (18 or 5.5). */
  @IsOptional() @IsNumber() @Min(0) @Max(100) ratePct?: number;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsOptional() @ValidateNested() @Type(() => TcsDto) tcs?: TcsDto;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @IsISO8601() effectiveFrom?: string;
}

@ApiTags('tax')
@ApiBearerAuth()
@Roles('ADMIN', 'FINANCE')
@Controller('admin/tax')
export class TaxRatesController {
  constructor(private readonly rates: TaxRatesService) {}

  /** Every dated rate (newest first), what is in force now, and what is still a stand-in value. */
  @Get('rates')
  async list() {
    const now = new Date();
    const rows = await this.rates.list();
    return {
      rates: rows.map((r) => ({ ...r, ratePct: r.rateBps === null ? null : r.rateBps / 100, tcsHighPct: r.tcsHighBps === null ? null : r.tcsHighBps / 100, status: TaxRatesService.status(r, now) })),
      current: { gstin: await this.rates.supplierGstin(now), tcs: await this.rates.tcsPolicy(now), sac: await this.rates.sacMap(now) },
      placeholders: await this.rates.placeholders(),
    };
  }

  /** Adds a GST rate (with its SAC), a TCS policy and/or the supplier GSTIN from a date. Each closes the one it replaces. Audited. */
  @Post('rates')
  async create(@CurrentUser() user: AuthUser, @Body() dto: TaxRateDto) {
    const rows = await this.rates.create(user, dto);
    return { rows: rows.map((r) => ({ ...r, ratePct: r.rateBps === null ? null : r.rateBps / 100, status: TaxRatesService.status(r) })) };
  }
}
