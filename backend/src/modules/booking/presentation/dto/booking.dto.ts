import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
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

export class AddCartItemDto {
  @IsIn(['PACKAGE', 'EXPERIENCE', 'EVENT', 'CUSTOM_PACKAGE']) productType!: string;
  @IsString() @MaxLength(2000) productId!: string;
  @IsOptional() @IsUUID() departureId?: string;
  @IsInt() @Min(1) @Max(20) adults!: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) rooms?: number;
  @IsOptional() @IsISO8601() checkIn?: string;
  @IsOptional() @IsISO8601() checkOut?: string;
  @IsOptional() @IsString() @MaxLength(2000) offerRef?: string;
  @IsOptional() @IsObject() options?: Record<string, unknown>;
}

export class BookingTravellerDto {
  /** Use a saved traveller... */
  @IsOptional() @IsUUID() travellerId?: string;
  /** ...or provide details inline. */
  @IsOptional() @IsString() @MaxLength(60) firstName?: string;
  @IsOptional() @IsString() @MaxLength(60) lastName?: string;
  @IsOptional() @IsISO8601({ strict: true }) dob?: string;
  @IsOptional() @IsIn(['M', 'F', 'X']) gender?: string;
  @IsOptional() @IsString() @MaxLength(2) nationality?: string;
  @IsOptional() @IsString() @MaxLength(20) passportNumber?: string;
  @IsOptional() @IsISO8601({ strict: true }) passportExpiry?: string;
}

export class ContactDto {
  @IsString() @MaxLength(20) phone!: string;
  @IsOptional() @IsEmail() email?: string;
}

export class CreateBookingDto {
  /** The signed quote token from POST /pricing/quote. The charged amount is the quote's, not the client's. */
  @IsString() @MaxLength(300) quoteId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BookingTravellerDto) travellers!: BookingTravellerDto[];
  @ValidateNested() @Type(() => ContactDto) contact!: ContactDto;
  /** departureId -> holdId for seats the customer already holds (waitlist offers). */
  @IsOptional() @IsObject() existingHolds?: Record<string, string>;
  @IsOptional() @IsString() @MaxLength(200) deviceFingerprint?: string;
}

export class CancelBookingDto {
  @IsIn(['whole', 'item', 'traveller']) scope: 'whole' | 'item' | 'traveller' = 'whole';
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() travellerId?: string;
  @IsString() @MaxLength(500) reason!: string;
  /** Staff only. */
  @IsOptional() @IsBoolean() waivePolicy?: boolean;
  @IsOptional() @IsInt() @Min(0) expectedRefundPaise?: number;
}

export class CancelQuoteQueryDto {
  @IsOptional() @IsIn(['whole', 'item', 'traveller']) scope: 'whole' | 'item' | 'traveller' = 'whole';
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() travellerId?: string;
}

export class ModifyTravellersDto {
  @IsInt() @Min(1) @Max(20) adults!: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
}

export class ModifyBookingDto {
  /** Older path: a signed quote for the whole new itinerary. */
  @IsOptional() @IsString() @MaxLength(300) quoteId?: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  /** K4: the departure to move to... */
  @IsOptional() @IsUUID() departureId?: string;
  /** ...and the new party size. */
  @IsOptional() @ValidateNested() @Type(() => ModifyTravellersDto) travellers?: ModifyTravellersDto;
  /** Details for the travellers being added. */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BookingTravellerDto) newTravellers?: BookingTravellerDto[];
  /** Hash returned by POST modify/quote: the price the customer agreed to. */
  @IsOptional() @IsString() @MaxLength(100) quoteHash?: string;
}

export class ModifyQuoteDto {
  @IsOptional() @IsUUID() departureId?: string;
  @IsOptional() @ValidateNested() @Type(() => ModifyTravellersDto) travellers?: ModifyTravellersDto;
}

export class CancelTravellerDto {
  /** Show the refund without cancelling anything. */
  @IsOptional() @IsBoolean() dryRun?: boolean;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  /** The refund from the preview; a different real refund is refused with 409. */
  @IsOptional() @IsInt() @Min(0) expectedRefundPaise?: number;
  /** Staff only. */
  @IsOptional() @IsBoolean() waivePolicy?: boolean;
}

export class TripsQueryDto {
  @IsOptional() @IsIn(['upcoming', 'past', 'cancelled', 'all']) bucket?: 'upcoming' | 'past' | 'cancelled' | 'all';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

export class AdminBookingQueryDto {
  @IsOptional() @Matches(/^[A-Z_]+$/) status?: string;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  /** Only bookings sold by this business. */
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
  /** Confirmed trips that have not started yet, soonest first. */
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() upcoming?: boolean;
}
