import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { MediaPipelineService } from '../application/media-pipeline.service';
import { PURPOSES } from '../domain/upload-policy';

export class PresignDto {
  @IsIn(PURPOSES) purpose!: (typeof PURPOSES)[number];
  @IsOptional() @IsString() @MaxLength(255) fileName?: string;
  @IsString() @MaxLength(100) contentType!: string;
  @IsInt() @Min(1) @Max(200 * 1024 * 1024) sizeBytes!: number;
  @IsOptional() @IsString() @MaxLength(200) alt?: string;
}

export class AltDto {
  @IsString() @MaxLength(200) alt!: string;
}

/** Staff roles that upload (the pipeline then applies the per-purpose rules) plus partners. */
const UPLOADERS = ['ADMIN', 'CONTENT_EDITOR', 'OPS_MANAGER', 'CONSULTANT', 'PARTNER'] as const;

/** One upload service for the catalogue, CMS pages, partner photos and partner KYC (K13, K14). */
@ApiTags('media')
@ApiBearerAuth()
@Controller('media')
@Roles(...UPLOADERS)
export class MediaController {
  constructor(private readonly media: MediaPipelineService) {}

  /** An upload form for one file: post `fields` then the file (as `file`, last) to `uploadUrl`, then confirm. */
  @Post('presign')
  @HttpCode(200)
  presign(@CurrentUser() user: AuthUser, @Body() dto: PresignDto) {
    return this.media.presign(user, dto);
  }

  /** Checks the landed file (type from its bytes, size, virus scan, dimensions). 422 MEDIA_REJECTED says why not. */
  @Post(':assetId/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: AuthUser, @Param('assetId', ParseUUIDPipe) id: string) {
    return this.media.confirm(user, id);
  }

  @Get(':assetId')
  get(@CurrentUser() user: AuthUser, @Param('assetId', ParseUUIDPipe) id: string) {
    return this.media.get(user, id);
  }

  /** Alternative text read out by screen readers and used by search engines. */
  @Put(':assetId/alt')
  setAlt(@CurrentUser() user: AuthUser, @Param('assetId', ParseUUIDPipe) id: string, @Body() dto: AltDto) {
    return this.media.setAlt(user, id, dto.alt);
  }

  /** A short-lived link to a private file (KYC), for its owner or our team; audited. */
  @Get(':assetId/download')
  download(@CurrentUser() user: AuthUser, @Param('assetId', ParseUUIDPipe) id: string) {
    return this.media.downloadUrl(user, id);
  }
}
