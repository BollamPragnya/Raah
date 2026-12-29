import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const PRODUCT_TYPES = ['PACKAGE', 'EXPERIENCE', 'EVENT', 'CUSTOM_PACKAGE'] as const;

export class QuoteItemDto {
  @IsIn(PRODUCT_TYPES) productType!: string;
  @IsString() @MaxLength(200) productId!: string;
  @IsOptional() @IsUUID() departureId?: string;
  @IsOptional() @IsISO8601() checkIn?: string;
  @IsOptional() @IsISO8601() checkOut?: string;
  @IsInt() @Min(1) @Max(20) adults!: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) rooms?: number;
  /** Supplier offer reference returned by flight/hotel search. */
  @IsOptional() @IsString() @MaxLength(500) offerRef?: string;
  @IsOptional() @IsObject() options?: Record<string, unknown>;
}

export class CreateQuoteDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => QuoteItemDto) items!: QuoteItemDto[];
  @IsOptional() @IsString() @MaxLength(40) couponCode?: string;
  @IsOptional() @Matches(/^\d{6,8}$/) cardBin?: string;
}

export class MarkupRuleDto {
  @IsString() @MaxLength(120) name!: string;
  @IsIn(['GLOBAL', 'PRODUCT_TYPE', 'DESTINATION', 'ITEM']) scope!: 'GLOBAL' | 'PRODUCT_TYPE' | 'DESTINATION' | 'ITEM';
  @IsOptional() @IsString() productType?: string;
  @IsOptional() @IsUUID() destinationId?: string;
  @IsOptional() @IsString() itemId?: string;
  @IsIn(['PERCENT', 'FLAT']) kind!: 'PERCENT' | 'FLAT';
  @IsOptional() @IsInt() @Min(0) @Max(10_000) valueBps?: number;
  @IsOptional() @IsInt() @Min(0) flatPaise?: number;
  @IsOptional() @IsInt() priority?: number;
  @IsOptional() @IsISO8601() effectiveFrom?: string;
  /** Why the price is being set or changed; kept in the rule's history. */
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class TaxRuleDto {
  @IsIn(['GST', 'TCS']) code!: 'GST' | 'TCS';
  @IsString() @MaxLength(120) name!: string;
  @IsOptional() @IsString() productType?: string;
  @IsOptional() @IsIn(['DOMESTIC', 'INTERNATIONAL', 'ALL']) region?: 'DOMESTIC' | 'INTERNATIONAL' | 'ALL';
  @IsInt() @Min(0) @Max(10_000) rateBps!: number;
  @IsOptional() @IsISO8601() effectiveFrom?: string;
  /** Why the rate is being set or changed; kept in the rule's history. */
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
