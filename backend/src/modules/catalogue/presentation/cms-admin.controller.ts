import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { CatalogueAdminService } from '../application/catalogue-admin.service';
import { CatalogueReadService } from '../application/catalogue-read.service';
import { BLOCK_TYPES } from '../domain/page-blocks';

class SeoDto {
  @IsOptional() @IsString() @MaxLength(70) title?: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsOptional() @IsUUID() image?: string;
}

/** Blocks are checked in depth by the block schema (with paths in the error), not by the DTO. */
class SavePageBlocksDto {
  @IsArray() blocks!: unknown[];
  @IsOptional() @IsString() @MaxLength(160) title?: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/) @MaxLength(80) slug?: string;
  @IsOptional() @ValidateNested() @Type(() => SeoDto) seo?: SeoDto;
}

class PreviewDto {
  @IsArray() blocks!: unknown[];
}

/**
 * The CMS page editor's API (K15). Pages are ordinary catalogue content: saving writes a draft, publishing goes through
 * POST /admin/content/pages/:id/publish like everything else, and the storefront is refreshed on publish.
 */
@ApiTags('admin-cms')
@ApiBearerAuth()
@Roles('ADMIN', 'CONTENT_EDITOR')
@Controller('admin/cms')
export class CmsAdminController {
  constructor(
    private readonly admin: CatalogueAdminService,
    private readonly read: CatalogueReadService,
  ) {}

  /** The block types the editor can add. */
  @Get('block-types')
  blockTypes() {
    return BLOCK_TYPES;
  }

  /** The page as it will publish (the open draft over the live row), with the media and collections its blocks use. */
  @Get('pages/:id/blocks')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return this.view(id);
  }

  /** Saves the blocks (and optionally title, slug, SEO) as a draft. Rich text is cleaned before it is stored. */
  @Put('pages/:id/blocks')
  async save(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SavePageBlocksDto) {
    // Block errors first, with their path (for example "2.button.href"), then the rest of the page.
    const patch: Record<string, unknown> = { blocks: this.admin.assertBlocks(dto.blocks) };
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.slug !== undefined) patch.slug = dto.slug;
    if (dto.seo !== undefined) patch.seo = Object.fromEntries(Object.entries(dto.seo).filter(([, v]) => v !== undefined && v !== ''));
    await this.admin.saveDraft(user, 'page', id, patch);
    return this.view(id);
  }

  /** Validates and cleans blocks without saving, and returns what they need to render: the live preview. */
  @Post('preview')
  @HttpCode(200)
  async preview(@Body() dto: PreviewDto) {
    const blocks = this.admin.assertBlocks(dto.blocks);
    return { blocks, ...(await this.read.pageAssets(blocks)) };
  }

  private async view(id: string) {
    const { entity, draft } = await this.admin.get('page', id);
    const merged = { ...entity, ...((draft?.data as Record<string, unknown> | undefined) ?? {}) };
    return {
      id,
      slug: merged.slug,
      title: merged.title,
      status: entity.status,
      publishedAt: entity.publishedAt ?? null,
      hasDraft: !!draft,
      blocks: merged.blocks ?? [],
      seo: merged.seo ?? null,
      ...(await this.read.pageAssets(merged.blocks, merged.seo)),
    };
  }
}
