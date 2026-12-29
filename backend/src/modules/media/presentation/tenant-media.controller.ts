import { Controller, HttpCode, Param, ParseUUIDPipe, Post, Body } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CurrentUser } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { MediaPipelineService } from '../application/media-pipeline.service';

class BrandingUploadDto {
  @IsOptional() @IsString() @MaxLength(255) fileName?: string;
  @IsString() @MaxLength(100) contentType!: string;
  @IsInt() @Min(1) @Max(10 * 1024 * 1024) sizeBytes!: number;
}

/**
 * A business uploads its own logo or favicon through the same checked pipeline as everything else (real file type, size,
 * virus scan). The file belongs to the business; the page then saves the returned address with the rest of its branding.
 */
@ApiTags('tenant-media')
@ApiBearerAuth()
@Controller('tenant/branding/upload')
export class TenantMediaController {
  constructor(private readonly media: MediaPipelineService) {}

  @TenantScoped('branding:write')
  @Post('presign')
  @HttpCode(200)
  presign(@CurrentUser() user: AuthUser, @CurrentTenant() t: TenantContext, @Body() dto: BrandingUploadDto) {
    return this.media.presign(user, { purpose: 'TENANT_BRANDING', ...dto }, t.tenantId);
  }

  @TenantScoped('branding:write')
  @Post(':assetId/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: AuthUser, @CurrentTenant() t: TenantContext, @Param('assetId', ParseUUIDPipe) id: string) {
    return this.media.confirm(user, id, t.tenantId);
  }
}
