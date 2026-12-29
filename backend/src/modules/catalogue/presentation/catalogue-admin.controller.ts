import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { AuditService } from '../../../common/audit/audit.service';
import { uuid7 } from '../../../common/ids/uuid7';
import { AppError } from '../../../common/errors/app-error';
import { CatalogueAdminService } from '../application/catalogue-admin.service';
import { MediaService } from '../application/media.service';
import {
  CreateBatchDto,
  ListContentQueryDto,
  MediaLinkDto,
  MediaUploadDto,
  PickupPointDto,
  PublishDto,
  RedirectDto,
  SetEventDaysDto,
  SetEventSeatsDto,
  SetPackageDaysDto,
  SlugQueryDto,
} from './dto/catalogue.dto';

const EDITORS = ['ADMIN', 'CONTENT_EDITOR'] as const;

/**
 * Admin CMS. Generic content endpoints are zod-validated per entity type:
 * /admin/content/{destinations|packages|experiences|cruises|stays|collections|pages}
 */
@ApiTags('admin-catalogue')
@ApiBearerAuth()
@Roles(...EDITORS)
@Controller('admin')
export class CatalogueAdminController {
  constructor(
    private readonly admin: CatalogueAdminService,
    private readonly media: MediaService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // -- generic content ------------------------------------------------------

  @Get('content/:type')
  list(@Param('type') type: string, @Query() q: ListContentQueryDto) {
    return this.admin.list(this.admin.parseType(type), q);
  }

  @Get('content/:type/slug-suggestion')
  slug(@Param('type') type: string, @Query() q: SlugQueryDto) {
    return this.admin.suggestSlug(this.admin.parseType(type), q.title);
  }

  @Post('content/:type')
  create(@CurrentUser() user: AuthUser, @Param('type') type: string, @Body() body: unknown) {
    return this.admin.create(user, this.admin.parseType(type), body);
  }

  @Get('content/:type/:id')
  get(@Param('type') type: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.admin.get(this.admin.parseType(type), id);
  }

  @Put('content/:type/:id/draft')
  draft(@CurrentUser() user: AuthUser, @Param('type') type: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.admin.saveDraft(user, this.admin.parseType(type), id, body);
  }

  @Post('content/:type/:id/publish')
  @HttpCode(200)
  publish(@CurrentUser() user: AuthUser, @Param('type') type: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PublishDto) {
    return this.admin.publish(user, this.admin.parseType(type), id, dto.publishAt ? new Date(dto.publishAt) : undefined);
  }

  @Post('content/:type/:id/unpublish')
  @HttpCode(204)
  async unpublish(@CurrentUser() user: AuthUser, @Param('type') type: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.admin.unpublish(user, this.admin.parseType(type), id);
  }

  @Delete('content/:type/:id')
  @HttpCode(204)
  async archive(@CurrentUser() user: AuthUser, @Param('type') type: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.admin.archive(user, this.admin.parseType(type), id);
  }

  // -- structured sub-resources --------------------------------------------

  @Put('packages/:id/days')
  @HttpCode(204)
  async days(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetPackageDaysDto): Promise<void> {
    await this.admin.setPackageDays(user, id, dto.days);
  }

  @Put('events/:id/days')
  @HttpCode(204)
  async eventDays(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetEventDaysDto): Promise<void> {
    await this.admin.setEventDays(user, id, dto.days);
  }

  @Get('events/:id/seats')
  eventSeats(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.getEventSeats(id);
  }

  @Put('events/:id/seats')
  setEventSeats(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetEventSeatsDto) {
    return this.admin.setEventSeats(user, id, dto.total);
  }

  @Get('events/:id/days')
  eventDaysList(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.getEventDays(id);
  }

  @Post('batches')
  createBatch(@CurrentUser() user: AuthUser, @Body() dto: CreateBatchDto) {
    return this.admin.createBatch(user, dto);
  }

  @Post('batches/:id/publish')
  @HttpCode(204)
  async publishBatch(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.admin.publishBatch(user, id, true);
  }

  @Post('batches/:id/unpublish')
  @HttpCode(204)
  async unpublishBatch(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.admin.publishBatch(user, id, false);
  }

  @Post('batches/:id/pickup-points')
  pickup(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PickupPointDto) {
    return this.admin.addPickupPoint(user, id, dto);
  }

  /** The stay's room types as saved, published or not, with their photo ids (K27). */
  /** Edit a room type: name, occupancy, base price, amenities and photos (K27). */
  // -- media ---------------------------------------------------------------

  /** Preview URLs for media ids the editor already holds (comma separated, max 60). */
  @Get('media/resolve')
  async resolveMedia(@Query('ids') ids = '') {
    const list = ids.split(',').map((i) => i.trim()).filter((i) => /^[0-9a-f-]{36}$/i.test(i)).slice(0, 60);
    return [...(await this.media.resolve(list)).values()];
  }

  /** Returns a presigned POST; the browser uploads straight to S3. */
  @Post('media/uploads')
  requestUpload(@CurrentUser() user: AuthUser, @Body() dto: MediaUploadDto) {
    return this.media.requestUpload(user, dto);
  }

  @Post('media/link')
  @HttpCode(200)
  addMediaLink(@CurrentUser() user: AuthUser, @Body() dto: MediaLinkDto) {
    return this.media.addLink(user, dto);
  }

  @Post('media/:id/complete')
  @HttpCode(200)
  completeUpload(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.media.completeUpload(user, id);
  }

  // -- redirects -----------------------------------------------------------

  @Get('redirects')
  redirects() {
    return this.prisma.redirect.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
  }

  @Post('redirects')
  async addRedirect(@CurrentUser() user: AuthUser, @Body() dto: RedirectDto) {
    if (dto.fromPath === dto.toPath) throw new AppError('VALIDATION_FAILED', 'Redirect loops to itself');
    const row = await this.prisma.redirect.upsert({
      where: { fromPath: dto.fromPath },
      create: { id: uuid7(), fromPath: dto.fromPath, toPath: dto.toPath, status: dto.status ?? 301 },
      update: { toPath: dto.toPath, status: dto.status ?? 301 },
    });
    await this.audit.record({ actorId: user.sub, action: 'catalogue.redirect.upsert', entityType: 'redirect', entityId: row.id, after: row });
    return row;
  }

  @Delete('redirects/:id')
  @HttpCode(204)
  async removeRedirect(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const before = await this.prisma.redirect.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Redirect not found');
    await this.prisma.redirect.delete({ where: { id } });
    await this.audit.record({ actorId: user.sub, action: 'catalogue.redirect.delete', entityType: 'redirect', entityId: id, before });
  }
}
