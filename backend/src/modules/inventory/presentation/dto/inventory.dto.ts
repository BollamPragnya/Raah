import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, Min, ValidateNested } from 'class-validator';

export const ITEM_TYPES = ['PACKAGE', 'EXPERIENCE', 'EVENT', 'CRUISE', 'ROOM_TYPE'] as const;

export class AvailabilityQueryDto {
  @IsIn(ITEM_TYPES) itemType!: string;
  @IsUUID() itemId!: string;
  @IsISO8601() from!: string;
  @IsISO8601() to!: string;
}

export class CreateDepartureDto {
  @IsIn(ITEM_TYPES) itemType!: string;
  @IsUUID() itemId!: string;
  @IsOptional() @IsUUID() batchId?: string;
  @IsISO8601() date!: string;
  @IsOptional() @IsISO8601() endDate?: string;
  @IsInt() @Min(0) @Max(100_000) total!: number;
  @IsOptional() @IsInt() @Min(0) lowThreshold?: number;
}

export class ResizeDto {
  @IsInt() @Min(0) @Max(100_000) total!: number;
}

export class DepartureStatusDto {
  @IsIn(['OPEN', 'CLOSED', 'CANCELLED']) status!: 'OPEN' | 'CLOSED' | 'CANCELLED';
}

export class RateDto {
  @IsIn(ITEM_TYPES) itemType!: string;
  @IsUUID() itemId!: string;
  @IsISO8601() date!: string;
  @IsInt() @Min(0) costPaise!: number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsInt() @Min(1) minStay?: number;
}

export class SetRatesDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => RateDto) rates!: RateDto[];
}
