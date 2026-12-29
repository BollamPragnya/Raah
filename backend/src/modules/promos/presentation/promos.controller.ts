import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { PromosService } from '../application/promos.service';
import { PromoActiveDto, PromoEventDto, PromoSlideDto, ReorderPromosDto } from './dto/promos.dto';

@ApiTags('promos')
@Controller()
export class PromosController {
  constructor(private readonly promos: PromosService) {}

  /** The popup slides the storefront home page shows right now. */
  @Public()
  @Get('promos/active')
  async active() {
    return { slides: await this.promos.listLive() };
  }

  @Public()
  @Post('promos/:id/event')
  @HttpCode(200)
  @RateLimit({ name: 'promo-event', limit: 60, windowSeconds: 60, by: ['ip'] })
  event(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PromoEventDto) {
    return this.promos.recordEvent(id, dto.type);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Get('admin/promos')
  list() {
    return this.promos.list();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/promos')
  create(@CurrentUser() user: AuthUser, @Body() dto: PromoSlideDto) {
    return this.promos.create(user, dto);
  }

  // Fixed paths before ':id' so they are not read as an id.
  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Put('admin/promos/order')
  reorder(@CurrentUser() user: AuthUser, @Body() dto: ReorderPromosDto) {
    return this.promos.reorder(user, dto.ids);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Put('admin/promos/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PromoSlideDto) {
    return this.promos.update(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Put('admin/promos/:id/active')
  setActive(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PromoActiveDto) {
    return this.promos.setActive(user, id, dto.active);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Delete('admin/promos/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.promos.remove(user, id);
  }
}
