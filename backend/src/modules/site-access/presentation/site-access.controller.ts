import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { SiteAccessService } from '../application/site-access.service';
import { CONFIGURABLE_ROLES } from '../domain/services';

class ServiceDto {
  @IsBoolean() enabled!: boolean;
}

class TabAccessDto {
  @IsString() @MaxLength(40) role!: string;
  @IsString() @Matches(/^\/[a-z0-9/_-]{1,80}$/) tab!: string;
  /** null (or missing) clears the override. */
  @IsOptional() @IsBoolean() enabled?: boolean | null;
}

@ApiTags('site-access')
@Controller()
export class SiteAccessController {
  constructor(private readonly site: SiteAccessService) {}

  /** Which services are on. The storefront and the admin portal read this to decide what to show. */
  @Public()
  @Get('site/services')
  async services() {
    return { services: await this.site.enabledMap() };
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('admin/services')
  list() {
    return this.site.list();
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Put('admin/services/:key')
  set(@CurrentUser() user: AuthUser, @Param('key') key: string, @Body() dto: ServiceDto) {
    return this.site.setService(user, key, dto.enabled);
  }

  /** Every override, for the access grid. */
  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('admin/access/tabs')
  async tabs() {
    return { roles: CONFIGURABLE_ROLES, overrides: await this.site.overrides() };
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Put('admin/access/tabs')
  setTab(@CurrentUser() user: AuthUser, @Body() dto: TabAccessDto) {
    return this.site.setTab(user, { role: dto.role, tab: dto.tab, enabled: dto.enabled ?? null });
  }

  /** The signed-in staff member's own overrides, so the sidebar can apply them. */
  @ApiBearerAuth()
  @Get('me/access/tabs')
  async mine(@CurrentUser() user: AuthUser) {
    return { overrides: user.kind === 'staff' ? await this.site.overrides(user.roles) : [] };
  }
}
