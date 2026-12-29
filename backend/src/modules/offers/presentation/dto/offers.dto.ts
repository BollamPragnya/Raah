import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class PreviewItemDto {
  @IsString() productType!: string;
  @IsString() productId!: string;
  @IsInt() @Min(0) amountPaise!: number;
  @IsOptional() metadata?: Record<string, any>;
}

export class PreviewOffersDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => PreviewItemDto) items!: PreviewItemDto[];
  @IsOptional() @IsString() @MaxLength(40) couponCode?: string;
  @IsOptional() @Matches(/^\d{6,8}$/) cardBin?: string;
}

export class CreateCouponDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{3,30}$/) code!: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsIn(['PERCENT', 'FLAT']) kind!: 'PERCENT' | 'FLAT';
  @IsOptional() @IsInt() @Min(1) @Max(10_000) valueBps?: number;
  @IsOptional() @IsInt() @Min(1) flatPaise?: number;
  @IsOptional() @IsInt() @Min(1) maxDiscountPaise?: number;
  @IsOptional() @IsInt() @Min(0) minOrderPaise?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) productTypes?: string[];
  @IsOptional() @IsBoolean() stackable?: boolean;
  @IsOptional() @IsInt() @Min(1) usageLimit?: number;
  @IsOptional() @IsInt() @Min(1) perUserLimit?: number;
  /** Loyalty tier needed to use the coupon. */
  @IsOptional() @IsIn(['SILVER', 'GOLD', 'PLATINUM']) minTier?: string;
  @IsOptional() targetingRules?: Record<string, any>;
  @IsISO8601() validFrom!: string;
  @IsOptional() @IsISO8601() validTo?: string;
}

export class CreateBankOfferDto {
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(80) bankName!: string;
  @IsArray() @ArrayMinSize(1) @IsString({ each: true }) binPrefixes!: string[];
  @IsIn(['PERCENT', 'FLAT']) kind!: 'PERCENT' | 'FLAT';
  @IsOptional() @IsInt() @Min(1) @Max(10_000) valueBps?: number;
  @IsOptional() @IsInt() @Min(1) flatPaise?: number;
  @IsOptional() @IsInt() @Min(1) maxDiscountPaise?: number;
  @IsOptional() @IsInt() @Min(0) minOrderPaise?: number;
  @IsOptional() @IsBoolean() stackable?: boolean;
  @IsOptional() @IsInt() @Min(1) usageLimit?: number;
  @IsISO8601() validFrom!: string;
  @IsOptional() @IsISO8601() validTo?: string;
}

export class CreateFlashDealDto {
  @IsString() @MaxLength(120) name!: string;
  @IsIn(['PACKAGE', 'EXPERIENCE']) itemType!: string;
  @IsUUID() itemId!: string;
  @IsInt() @Min(1) @Max(9_000) discountBps!: number;
  @IsInt() @Min(1) quantity!: number;
  @IsISO8601() startsAt!: string;
  @IsISO8601() endsAt!: string;
}

export class PackageOfferDto {
  @IsInt() @Min(1) offerPricePaise!: number;
  @IsOptional() @IsISO8601() startsAt?: string;
  @IsOptional() @IsISO8601() endsAt?: string;
}

class OfferProductRefDto {
  @IsIn(['package', 'experience']) type!: 'package' | 'experience';
  @IsUUID() id!: string;
}

export class BulkRemoveProductOffersDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1500) @ValidateNested({ each: true }) @Type(() => OfferProductRefDto) items!: OfferProductRefDto[];
}

export class BulkProductOffersDto extends BulkRemoveProductOffersDto {
  /** Exactly one of percentOff and amountOffPaise. */
  @IsOptional() @IsInt() @Min(1) @Max(90) percentOff?: number;
  @IsOptional() @IsInt() @Min(1) amountOffPaise?: number;
  @IsOptional() @IsISO8601() startsAt?: string;
  @IsISO8601() endsAt!: string;
}

export class ToggleDto {
  @IsBoolean() active!: boolean;
}

/** An offer card the admin writes for one service page. The money stays in Coupon; `couponCode` only names it. */
export class ServiceOfferDto {
  @IsIn(['flights', 'hotels', 'holidays', 'cruises', 'bus', 'cabs', 'self_drive', 'experiences', 'events']) service!: string;
  @IsString() @MaxLength(120) title!: string;
  @IsOptional() @IsString() @MaxLength(160) subtitle?: string;
  @IsOptional() @IsString() @MaxLength(60) highlight?: string;
  @IsOptional() @IsString() @MaxLength(40) couponCode?: string;
  @IsOptional() @IsIn(['PERCENT', 'FLAT']) discountKind?: 'PERCENT' | 'FLAT';
  @IsOptional() @IsInt() @Min(1) discountValue?: number;
  @IsOptional() @IsInt() @Min(1) maxDiscountPaise?: number;
  @IsOptional() @IsInt() @Min(1) minOrderPaise?: number;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(300, { each: true }) terms?: string[];
  @IsOptional() @IsString() @MaxLength(40) ctaLabel?: string;
  @IsOptional() @IsString() @MaxLength(300) ctaUrl?: string;
  @IsOptional() @IsUUID() imageMediaId?: string;
  @IsOptional() @IsBoolean() stackable?: boolean;
  @IsOptional() targetingRules?: Record<string, any>;
  @IsOptional() @IsISO8601() startsAt?: string;
  @IsOptional() @IsISO8601() endsAt?: string;
  @IsOptional() @IsInt() @Min(-1000) @Max(1000) sortOrder?: number;
}

/** Cards the storefront actually put on screen, so views are counted once per render rather than per offer request. */
export class OffersSeenDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsUUID(undefined, { each: true }) ids!: string[];
}
