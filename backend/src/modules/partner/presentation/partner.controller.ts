import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { clientIp } from '../../../common/context/correlation-id.middleware';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { PartnerConfirmations } from '../../partner-lite';
import { PartnerAccountService } from '../application/partner-account.service';
import { PartnerBulkRatesService } from '../application/partner-bulk-rates.service';
import { PartnerContentService } from '../application/partner-content.service';
import { PartnerNotificationsService } from '../application/partner-notifications.service';
import { PartnerTeamService } from '../application/partner-team.service';
import { DOC_KINDS, PartnerDocsService } from '../application/partner-docs.service';
import { PartnerPhotosService } from '../application/partner-photos.service';
import { PartnerPortalService } from '../application/partner-portal.service';
import { PHOTO_PRODUCT_TYPES, PRODUCT_TYPE_FOR_LISTING } from '../domain/photos';
import { LISTING_TYPES, PARTNER_TYPES } from '../domain/rules';
import { INVITABLE_ROLES } from '../domain/team';

class RegisterDto {
  @IsString() @MinLength(2) @MaxLength(150) legalName!: string;
  @IsString() @MinLength(2) @MaxLength(150) displayName!: string;
  @IsIn(PARTNER_TYPES as unknown as string[]) type!: string;
  @IsString() @MinLength(2) @MaxLength(120) ownerName!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsString() @MinLength(10) @MaxLength(100) password!: string;
}

class ProfileDto {
  @IsOptional() @IsString() @MaxLength(150) displayName?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsString() @MaxLength(20) contactPhone?: string;
  @IsOptional() @IsString() @MaxLength(20) whatsapp?: string;
  @IsOptional() @IsUUID() destinationId?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @IsString() @MaxLength(12) pan?: string;
}

class BankDto {
  @IsString() @MaxLength(120) holder!: string;
  @IsString() @MaxLength(80) bankName!: string;
  @IsString() @Length(11, 11) ifsc!: string;
  @IsString() @MaxLength(24) accountNumber!: string;
}

class KycDto {
  @IsIn(DOC_KINDS as unknown as string[]) kind!: string;
  @IsUUID() assetId!: string;
}

class InviteDto {
  @IsEmail() email!: string;
  @IsIn(INVITABLE_ROLES as unknown as string[]) role!: string;
}

class RoleDto {
  @IsIn(INVITABLE_ROLES as unknown as string[]) role!: string;
}

class AcceptInviteDto {
  @IsString() @MinLength(16) @MaxLength(80) token!: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MinLength(10) @MaxLength(100) password!: string;
}

class NotificationsQueryDto {
  @IsOptional() @Type(() => Boolean) @IsBoolean() unreadOnly?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

class AgreementDto {
  @IsString() @MaxLength(150) name!: string;
}

class DocumentDto {
  @IsIn(DOC_KINDS as unknown as string[]) kind!: string;
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(40) mime!: string;
  @IsString() @MaxLength(4_400_000) contentBase64!: string;
}

class ListingDto {
  @IsIn(LISTING_TYPES as unknown as string[]) entityType!: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsObject() data!: Record<string, unknown>;
}

class PhotoItemDto {
  @IsUUID() mediaId!: string;
  @IsOptional() @IsString() @MaxLength(200) caption?: string;
}

class PhotoSetDto {
  @IsIn(PHOTO_PRODUCT_TYPES as unknown as string[]) productType!: string;
  @IsUUID() productId!: string;
  @IsOptional() @IsUUID() heroMediaId?: string;
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => PhotoItemDto) items!: PhotoItemDto[];
}

class BulkRatesDto {
  @IsIn(['ROOM_TYPE', 'PACKAGE', 'EXPERIENCE', 'CRUISE']) productType!: string;
  @IsUUID() productId!: string;
  @IsISO8601({ strict: true }) from!: string;
  @IsISO8601({ strict: true }) to!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) weekdays?: number[];
  @IsOptional() @IsInt() @Min(0) @Max(2_000_000_000) ratePaise?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) inventory?: number;
  @IsOptional() @IsBoolean() closed?: boolean;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(1) @Max(60) minNights?: number | null;
  @IsOptional() @IsBoolean() preview?: boolean;
}

class RateDto {
  @IsIn(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'ROOM_TYPE']) productType!: string;
  @IsUUID() productId!: string;
  @IsISO8601({ strict: true }) fromDate!: string;
  @IsISO8601({ strict: true }) toDate!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(2_000_000_000) costPaise!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) minStay?: number;
}

class BlockDto {
  @IsOptional() @IsIn(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'ROOM_TYPE']) productType?: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsISO8601({ strict: true }) fromDate!: string;
  @IsISO8601({ strict: true }) toDate!: string;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

class RespondDto {
  @IsIn(['CONFIRM', 'DECLINE', 'BLOCK_DATES']) action!: 'CONFIRM' | 'DECLINE' | 'BLOCK_DATES';
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsISO8601() blockFrom?: string;
  @IsOptional() @IsISO8601() blockTo?: string;
}

class RequestsQuery {
  @IsOptional() @IsIn(['PENDING', 'CONFIRMED', 'DECLINED', 'DATES_BLOCKED', 'ESCALATED']) status?: string;
}

const day = (s?: string) => s?.slice(0, 10);

/** Everything a partner does once signed in. The partner is always taken from the login. */
@ApiTags('partner')
@Controller('partner')
export class PartnerController {
  constructor(
    private readonly accounts: PartnerAccountService,
    private readonly content: PartnerContentService,
    private readonly docs: PartnerDocsService,
    private readonly portal: PartnerPortalService,
    private readonly confirmations: PartnerConfirmations,
    private readonly photos: PartnerPhotosService,
    private readonly bulkRates: PartnerBulkRatesService,
    private readonly team: PartnerTeamService,
    private readonly bell: PartnerNotificationsService,
  ) {}

  @Public()
  @Post('register')
  @RateLimit({ name: 'partner-register', limit: 5, windowSeconds: 3600, by: ['ip'], failClosed: true })
  register(@Body() dto: RegisterDto) {
    return this.accounts.register(dto);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('me')
  async me(@CurrentUser() u: AuthUser) {
    const { partnerId, role } = await this.accounts.ctx(u);
    return { ...(await this.accounts.profile(partnerId)), role };
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Put('me')
  async update(@CurrentUser() u: AuthUser, @Body() dto: ProfileDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true });
    return this.accounts.updateProfile(partnerId, dto);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Put('me/bank')
  async bank(@CurrentUser() u: AuthUser, @Body() dto: BankDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, owner: true });
    return this.accounts.saveBank(partnerId, dto);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('me/agreement')
  @HttpCode(200)
  async agree(@CurrentUser() u: AuthUser, @Body() dto: AgreementDto, @Req() req: Request) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, owner: true });
    return this.accounts.acceptAgreement(partnerId, dto.name, clientIp(req));
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('dashboard')
  async dashboard(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.portal.dashboard(partnerId);
  }

  // -- KYC (K22) -----------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('kyc')
  async kyc(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.docs.kycStatus(partnerId);
  }

  /** Submits a file uploaded through media/presign (purpose KYC_DOCUMENT). Allowed again after a rejection. */
  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('kyc')
  @RateLimit({ name: 'partner-kyc-submit', limit: 20, windowSeconds: 3600, by: ['user'] })
  async submitKyc(@CurrentUser() u: AuthUser, @Body() dto: KycDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true });
    return this.docs.submitKyc(partnerId, dto, u.sub);
  }

  // -- team (K23) ----------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('team')
  async teamList(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.team.list(partnerId);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('team')
  @RateLimit({ name: 'partner-team-invite', limit: 20, windowSeconds: 3600, by: ['user'] })
  async teamInvite(@CurrentUser() u: AuthUser, @Body() dto: InviteDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, owner: true });
    return this.team.invite(partnerId, u.sub, dto);
  }

  @Public()
  @Post('team/accept')
  @HttpCode(200)
  @RateLimit({ name: 'partner-team-accept', limit: 10, windowSeconds: 3600, by: ['ip'], failClosed: true })
  teamAccept(@Body() dto: AcceptInviteDto) {
    return this.team.accept(dto.token, dto);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Put('team/:userId')
  async teamRole(@CurrentUser() u: AuthUser, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: RoleDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, owner: true });
    return this.team.setRole(partnerId, u.sub, userId, dto.role);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Delete('team/invites/:id')
  @HttpCode(204)
  async teamRevokeInvite(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const { partnerId } = await this.accounts.ctx(u, { write: true, owner: true });
    await this.team.revokeInvite(partnerId, u.sub, id);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Delete('team/:userId')
  @HttpCode(204)
  async teamRemove(@CurrentUser() u: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    const { partnerId } = await this.accounts.ctx(u, { write: true, owner: true });
    await this.team.remove(partnerId, u.sub, userId);
  }

  // -- notifications (K24) -------------------------------------------------------

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('notifications')
  async notifications(@CurrentUser() u: AuthUser, @Query() q: NotificationsQueryDto) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.bell.list(partnerId, u.sub, q);
  }

  /** Reading is not editing: viewers can clear their own bell. */
  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('notifications/read-all')
  @HttpCode(200)
  async readAll(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.bell.markAllRead(partnerId, u.sub);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('notifications/:id/read')
  @HttpCode(204)
  async markRead(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const { partnerId } = await this.accounts.ctx(u);
    await this.bell.markRead(partnerId, u.sub, id);
  }

  // -- documents -----------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('documents')
  async documents(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.docs.list(partnerId);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('documents')
  @RateLimit({ name: 'partner-doc-upload', limit: 20, windowSeconds: 3600, by: ['user'] })
  async upload(@CurrentUser() u: AuthUser, @Body() dto: DocumentDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true });
    return this.docs.upload(partnerId, dto, u.sub);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('documents/:id/download')
  async download(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.docs.downloadUrl(id, { partnerId });
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Delete('documents/:id')
  @HttpCode(204)
  async removeDoc(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const { partnerId } = await this.accounts.ctx(u, { write: true });
    await this.docs.remove(partnerId, id);
  }

  // -- booking requests (the Phase 1 confirmations, now inside the portal) ---------------

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('requests')
  async requests(@CurrentUser() u: AuthUser, @Query() q: RequestsQuery) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.confirmations.listForPartner(partnerId, q.status);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('requests/:id/respond')
  @HttpCode(200)
  async respond(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RespondDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    const out = await this.confirmations.respondAsPartner(partnerId, id, { ...dto, blockFrom: day(dto.blockFrom), blockTo: day(dto.blockTo) });
    // Dates they said they cannot host are taken off sale, same as a calendar block.
    if (dto.action === 'BLOCK_DATES' && dto.blockFrom && dto.blockTo) await this.content.block(partnerId, { fromDate: day(dto.blockFrom)!, toDate: day(dto.blockTo)!, reason: 'Blocked while answering a booking request' });
    return out;
  }

  // -- listings, rates, calendar -----------------------------------------------------

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('products')
  async products(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.content.myProducts(partnerId);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('listings')
  async listings(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.content.listListings(partnerId);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('listings')
  async createListing(@CurrentUser() u: AuthUser, @Body() dto: ListingDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    await this.photos.assertListingPhotos(partnerId, dto.data);
    return this.content.saveListing(partnerId, undefined, dto);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Put('listings/:id')
  async updateListing(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ListingDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    await this.photos.assertListingPhotos(partnerId, dto.data, dto.productId ? PRODUCT_TYPE_FOR_LISTING[dto.entityType] : undefined, dto.productId);
    return this.content.saveListing(partnerId, id, dto);
  }

  // -- photos (K26) ------------------------------------------------------------------------

  /** Every product the partner can photograph (its hotel and each room included), with live and pending photos. */
  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('photos')
  async photoOverview(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.photos.overview(partnerId);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('photos/:productType/:productId')
  async productPhotos(@CurrentUser() u: AuthUser, @Param('productType') type: string, @Param('productId', ParseUUIDPipe) id: string) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.photos.forProduct(partnerId, type, id);
  }

  /** Sends photos for review; they replace what the storefront shows once our team approves them. */
  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('photos')
  async submitPhotos(@CurrentUser() u: AuthUser, @Body() dto: PhotoSetDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    return this.photos.submit(partnerId, dto);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Delete('photos/:id')
  @HttpCode(204)
  async withdrawPhotos(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    await this.photos.withdraw(partnerId, id);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('listings/:id/submit')
  @HttpCode(200)
  async submitListing(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    return this.content.submitListing(partnerId, id);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('listings/:id/withdraw')
  @HttpCode(200)
  async withdrawListing(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    return this.content.withdrawListing(partnerId, id);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('rates')
  async rates(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.content.listRates(partnerId);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('rates')
  async proposeRate(@CurrentUser() u: AuthUser, @Body() dto: RateDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    return this.content.proposeRate(partnerId, dto);
  }

  /** One request changes a range of dates (optionally some weekdays only); `preview: true` shows the result first (K18). */
  @ApiBearerAuth()
  @Roles('PARTNER')
  @Put('rates/bulk')
  async bulk(@CurrentUser() u: AuthUser, @Body() dto: BulkRatesDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    return this.bulkRates.bulk(partnerId, u.sub, dto);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Delete('rates/:id')
  @HttpCode(204)
  async cancelRate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    await this.content.cancelRate(partnerId, id);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Get('calendar')
  async calendar(@CurrentUser() u: AuthUser) {
    const { partnerId } = await this.accounts.ctx(u);
    return this.content.listBlocks(partnerId);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Post('calendar/blocks')
  async block(@CurrentUser() u: AuthUser, @Body() dto: BlockDto) {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    return this.content.block(partnerId, dto);
  }

  @ApiBearerAuth()
  @Roles('PARTNER')
  @Delete('calendar/blocks/:id')
  @HttpCode(204)
  async unblock(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const { partnerId } = await this.accounts.ctx(u, { write: true, active: true });
    await this.content.unblock(partnerId, id);
  }
}
