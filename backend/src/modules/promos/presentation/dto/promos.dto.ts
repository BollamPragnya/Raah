import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { PERK_ICONS } from '../../domain/slide';

export class PerkDto {
  @IsIn(PERK_ICONS) icon!: (typeof PERK_ICONS)[number];
  @IsString() @MinLength(1) @MaxLength(24) title!: string;
  @IsString() @MinLength(1) @MaxLength(24) value!: string;
}

/** The whole slide; saving replaces it. The limits keep the words inside the popup's layout. */
export class PromoSlideDto {
  @IsString() @MinLength(1) @MaxLength(80) title!: string;
  @IsString() @MinLength(1) @MaxLength(30) badge!: string;
  @IsString() @MinLength(1) @MaxLength(30) headline!: string;
  @IsOptional() @IsString() @MaxLength(60) subline?: string;
  @IsOptional() @IsString() @MaxLength(10) highlightPrefix?: string;
  @IsString() @MinLength(1) @MaxLength(12) highlightText!: string;
  @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => PerkDto) perks!: PerkDto[];
  @IsString() @MinLength(1) @MaxLength(20) ctaLabel!: string;
  /** A path on the site, or an https address. */
  @IsString() @MaxLength(300) @Matches(/^(\/(?!\/)\S*|https:\/\/\S+)$/, { message: 'ctaUrl must be a path on this site (like /offers) or an https link' }) ctaUrl!: string;
  @IsUUID() photoMediaId!: string;
  @IsOptional() @IsISO8601() startsAt?: string;
  @IsOptional() @IsISO8601() endsAt?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class ReorderPromosDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID(undefined, { each: true }) ids!: string[];
}

export class PromoActiveDto {
  @IsBoolean() active!: boolean;
}

export class PromoEventDto {
  @IsIn(['view', 'click']) type!: 'view' | 'click';
}
