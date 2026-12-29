import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { PartnerAccountService } from '../application/partner-account.service';
import { PartnerContentService } from '../application/partner-content.service';
import { PartnerDocsService } from '../application/partner-docs.service';
import { PartnerPhotosService } from '../application/partner-photos.service';

class ListQuery {
  @IsOptional() @IsIn(['PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED']) status?: string;
}
class ApproveDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(5000) commissionBps?: number;
}
class NoteDto {
  @IsString() @MinLength(3) @MaxLength(500) note!: string;
}
class SuspendDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
class CommissionDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(5000) commissionBps!: number;
}
class LinkDto {
  @IsIn(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'ROOM_TYPE', 'PROPERTY']) productType!: string;
  @IsUUID() productId!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(5000) commissionBps?: number;
}
class ReviewDocDto {
  @IsIn(['VERIFIED', 'REJECTED']) verdict!: 'VERIFIED' | 'REJECTED';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** Ops side of the partner portal: onboarding, KYC, and the approval queues. */
@ApiTags('partner-admin')
@ApiBearerAuth()
@Roles('ADMIN', 'OPS_MANAGER')
@Controller('admin/partner-accounts')
export class PartnerAdminController {
  constructor(
    private readonly accounts: PartnerAccountService,
    private readonly content: PartnerContentService,
    private readonly docs: PartnerDocsService,
    private readonly photos: PartnerPhotosService,
  ) {}

  @Get()
  list(@Query() q: ListQuery) {
    return this.accounts.list(q.status);
  }

  // Fixed paths first: `:id` below would otherwise swallow them.
  @Get('queue/listings')
  listings() {
    return this.content.pendingListings();
  }

  @Post('queue/listings/:id/approve')
  @HttpCode(200)
  approveListing(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.approveListing(a, id);
  }

  @Post('queue/listings/:id/reject')
  @HttpCode(200)
  rejectListing(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.content.rejectListing(a, id, dto.note);
  }

  @Get('queue/rates')
  rates() {
    return this.content.pendingRates();
  }

  @Post('queue/rates/:id/approve')
  @HttpCode(200)
  approveRate(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.content.approveRate(a, id);
  }

  @Post('queue/rates/:id/reject')
  @HttpCode(200)
  rejectRate(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.content.rejectRate(a, id, dto.note);
  }

  /** Photo sets partners sent for review, with what is live now for comparison (K26). */
  @Get('queue/photos')
  photoQueue() {
    return this.photos.pending();
  }

  @Post('queue/photos/:id/approve')
  @HttpCode(200)
  approvePhotos(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.photos.approve(a, id);
  }

  @Post('queue/photos/:id/reject')
  @HttpCode(200)
  rejectPhotos(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.photos.reject(a, id, dto.note);
  }

  @Get('queue/documents')
  documents() {
    return this.docs.pending();
  }

  @Get('documents/:id/download')
  download(@Param('id', ParseUUIDPipe) id: string) {
    return this.docs.downloadUrl(id, {});
  }

  @Post('documents/:id/review')
  @HttpCode(200)
  reviewDoc(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDocDto) {
    return this.docs.review(a, id, dto.verdict, dto.note);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.detail(id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveDto) {
    return this.accounts.approve(a, id, dto.commissionBps);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.accounts.reject(a, id, dto.note);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  suspend(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SuspendDto) {
    return this.accounts.setSuspended(a, id, true, dto.reason);
  }

  @Post(':id/reinstate')
  @HttpCode(200)
  reinstate(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.setSuspended(a, id, false);
  }

  @Put(':id/commission')
  commission(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CommissionDto) {
    return this.accounts.setCommission(a, id, dto.commissionBps);
  }

  @Post(':id/products')
  link(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LinkDto) {
    return this.accounts.linkProduct(a, id, dto);
  }

  @Post(':id/products/:productId/unlink')
  @HttpCode(200)
  unlink(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.accounts.unlinkProduct(a, id, productId);
  }
}
