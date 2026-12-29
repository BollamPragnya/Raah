import { IsArray, IsBoolean, IsEmail, IsIn, IsISO8601, IsNotEmpty, IsOptional, IsUUID, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

export const PERSON_NAME = /^[a-zA-Z\s.'-]+$/;

export class OtpRequestDto {
  /** Indian mobile (10 digits) or E.164 international number. */
  @IsString() @MaxLength(20) phone!: string;
}

export class OtpVerifyDto {
  @IsString() @MaxLength(20) phone!: string;
  @IsString() @Length(6, 6) code!: string;
  /** ISO 3166-1 alpha-2; stored when this verify creates the account (K20). */
  @IsOptional() @IsString() @Length(2, 2) country?: string;
}

export class GuestLoginDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsEmail() email?: string;
}

export class OAuthLoginDto {
  /** ID token issued by Google / Apple on the client. */
  @IsString() @MinLength(20) idToken!: string;
  /** The nonce the client put in the sign-in request; the token must carry it. */
  @IsOptional() @IsString() @MinLength(8) @MaxLength(256) nonce?: string;
  @IsOptional() @IsString() @Length(2, 2) country?: string;
}

export class SocialLoginDto extends OAuthLoginDto {
  @IsString() @MinLength(8) @MaxLength(256) declare nonce: string;
}

export class RefreshDto {
  @IsString() @MinLength(20) refreshToken!: string;
}

export class StaffLoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(1) password!: string;
  @IsOptional() @IsString() @Length(6, 6) totp?: string;
}

export class TwoFactorCodeDto {
  @IsString() @Length(6, 6) code!: string;
}

export class UpdateStaffProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsString() @MaxLength(10) locale?: string;
}

export class SetAvatarDto {
  @IsUUID() assetId!: string;
}

export class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(200) currentPassword!: string;
  @IsString() @MinLength(12) @MaxLength(200) newPassword!: string;
}

export class DisableTwoFactorDto {
  @IsString() @MinLength(1) @MaxLength(200) password!: string;
  @IsString() @Length(6, 6) code!: string;
}

export class CreateStaffDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(2) name!: string;
  @IsString() @MinLength(12) password!: string;
  @IsArray() @IsIn(['SUPER_ADMIN', 'ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE', 'CONTENT_EDITOR'], { each: true })
  roles!: Array<'SUPER_ADMIN' | 'ADMIN' | 'OPS_MANAGER' | 'CONSULTANT' | 'SUPPORT_AGENT' | 'FINANCE' | 'CONTENT_EDITOR'>;
  @IsOptional() @IsArray() @IsString({ each: true }) ipAllowlist?: string[];
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(/^(?:\+?91[\s-]?)?[6-9]\d{9}$|^\+(?!91)[1-9]\d{6,14}$/, {
    message: 'Phone number must be a valid 10-digit Indian mobile number (+91) or international E.164 format (max 15 digits)',
  })
  phone?: string;
}

export class UpdateStaffDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(/^(?:\+?91[\s-]?)?[6-9]\d{9}$|^\+(?!91)[1-9]\d{6,14}$/, {
    message: 'Phone number must be a valid 10-digit Indian mobile number (+91) or international E.164 format (max 15 digits)',
  })
  phone?: string;
  @IsOptional()
  @IsArray()
  @IsIn(['SUPER_ADMIN', 'ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE', 'CONTENT_EDITOR'], { each: true })
  roles?: Array<'SUPER_ADMIN' | 'ADMIN' | 'OPS_MANAGER' | 'CONSULTANT' | 'SUPPORT_AGENT' | 'FINANCE' | 'CONTENT_EDITOR'>;
  @IsOptional() @IsArray() @IsString({ each: true }) ipAllowlist?: string[];
}

export class UpdateStaffStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED']) status!: 'ACTIVE' | 'SUSPENDED';
}

export class AdminResetStaffPasswordDto {
  @IsString() @MinLength(12) @MaxLength(200) password!: string;
}

export class UpdateMeDto {
  @IsString() @IsNotEmpty() @MinLength(2) @MaxLength(100) @Matches(PERSON_NAME) name!: string;
  @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @IsString() @MaxLength(10) locale?: string;
  /** ISO 3166-1 alpha-2 (K20). */
  @IsString() @Length(2, 2) country!: string;
}

export class TravellerDto {
  @IsString() @MinLength(2) @MaxLength(100) @Matches(PERSON_NAME) firstName!: string;
  @IsString() @MinLength(2) @MaxLength(100) @Matches(PERSON_NAME) lastName!: string;
  @IsISO8601({ strict: true }) dob!: string;
  @IsOptional() @IsIn(['M', 'F', 'X']) gender?: string;
  @IsOptional() @IsString() @Length(2, 2) nationality?: string;
  @IsOptional() @IsString() @Length(6, 20) passportNumber?: string;
  @IsOptional() @IsISO8601({ strict: true }) passportExpiry?: string;
  @IsOptional() @IsBoolean() isPrimary?: boolean;
}

export class UpdateTravellerDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) @Matches(PERSON_NAME) firstName?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) @Matches(PERSON_NAME) lastName?: string;
  @IsOptional() @IsISO8601({ strict: true }) dob?: string;
  @IsOptional() @IsIn(['M', 'F', 'X']) gender?: string;
  @IsOptional() @IsString() @Length(2, 2) nationality?: string;
  @IsOptional() @IsString() @Length(6, 20) passportNumber?: string;
  @IsOptional() @IsISO8601({ strict: true }) passportExpiry?: string;
  @IsOptional() @IsBoolean() isPrimary?: boolean;
}
