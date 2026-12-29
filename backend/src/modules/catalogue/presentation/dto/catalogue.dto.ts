import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsISO8601, IsIn, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class ListContentQueryDto {
  @IsOptional() @IsIn(['DRAFT', 'PUBLISHED', 'ARCHIVED']) status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class PublishDto {
  /** Omit to publish immediately; a future time schedules the publish. */
  @IsOptional() @IsISO8601() publishAt?: string;
}

export class PackageDayDto {
  @IsInt() @Min(1) dayNumber!: number;
  @IsString() @MaxLength(160) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsUUID() propertyId?: string;
  @IsOptional() activities?: unknown;
}

export class SetPackageDaysDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => PackageDayDto) days!: PackageDayDto[];
}

/** One day of an event's itinerary. Events have no stay or activity references, only the plan for the day. */
export class EventDayDto {
  @IsInt() @Min(1) dayNumber!: number;
  @IsString() @MaxLength(160) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
}

export class SetEventSeatsDto {
  @IsInt() @Min(0) @Max(100_000) total!: number;
}

export class SetEventDaysDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => EventDayDto) days!: EventDayDto[];
}

export class CreateBatchDto {
  @IsOptional() @IsUUID() packageId?: string;
  @IsOptional() @IsUUID() experienceId?: string;
  @IsOptional() @IsString() @MaxLength(120) label?: string;
  @IsISO8601() startDate!: string;
  @IsOptional() @IsISO8601() endDate?: string;
}

export class PickupPointDto {
  @IsString() @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsNumber() lat?: number;
  @IsOptional() @IsNumber() lng?: number;
  @IsOptional() @IsString() @MaxLength(5) pickupTime?: string;
}

export class RoomTypeDto {
  @IsString() @MaxLength(120) name!: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) maxOccupancy?: number;
  @IsInt() @Min(0) basePricePaise!: number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) amenities?: string[];
}

export class GalleryItemDto {
  @IsUUID() mediaId!: string;
  @IsOptional() @IsString() @MaxLength(200) caption?: string;
}

export class UpdateRoomTypeDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) maxOccupancy?: number;
  @IsOptional() @IsInt() @Min(0) basePricePaise?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) amenities?: string[];
  /** The room's cover photo; null removes it. */
  @IsOptional() @IsUUID() heroMediaId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => GalleryItemDto) gallery?: GalleryItemDto[];
}

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class CruiseStopDto {
  @IsInt() @Min(1) dayNumber!: number;
  @IsString() @MaxLength(120) port!: string;
  @IsOptional() @IsBoolean() isSeaDay?: boolean;
  @IsOptional() @Matches(HH_MM, { message: 'use HH:mm' }) arrival?: string;
  @IsOptional() @Matches(HH_MM, { message: 'use HH:mm' }) departure?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
}

export class SetCruiseStopsDto {
  @IsArray() @ArrayMaxSize(120) @ValidateNested({ each: true }) @Type(() => CruiseStopDto) stops!: CruiseStopDto[];
}

export class CruiseCabinDto {
  @IsOptional() @IsUUID() id?: string;
  @IsString() @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() @Min(1) @Max(8) maxOccupancy?: number;
  @IsInt() @Min(0) @Max(2_000_000_000) pricePaise!: number;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) amenities?: string[];
}

export class SetCruiseCabinsDto {
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => CruiseCabinDto) cabins!: CruiseCabinDto[];
}

export class MediaUploadDto {
  @IsIn(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm', 'video/quicktime']) contentType!: string;
  @IsInt() @Min(1) sizeBytes!: number;
  @IsOptional() @IsString() @MaxLength(200) alt?: string;
}

export class MediaLinkDto {
  @IsString() @MaxLength(1000) url!: string;
  @IsIn(['image', 'video']) kind!: 'image' | 'video';
  @IsOptional() @IsString() @MaxLength(200) alt?: string;
}

export class RedirectDto {
  @IsString() @MaxLength(300) fromPath!: string;
  @IsString() @MaxLength(300) toPath!: string;
  @IsOptional() @IsIn([301, 302]) status?: number;
}

export class RedirectQueryDto {
  @IsString() @MaxLength(300) path!: string;
}

export class SlugQueryDto {
  @IsString() @MaxLength(200) title!: string;
}
