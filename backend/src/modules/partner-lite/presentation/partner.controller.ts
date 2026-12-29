import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { PartnerService } from '../application/partner.service';

class RespondDto {
  @IsIn(['CONFIRM', 'DECLINE', 'BLOCK_DATES']) action!: 'CONFIRM' | 'DECLINE' | 'BLOCK_DATES';
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsISO8601() blockFrom?: string;
  @IsOptional() @IsISO8601() blockTo?: string;
}

class ContactDto {
  @IsString() @MaxLength(150) name!: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(20) whatsapp?: string;
  @IsOptional() @IsIn(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'ROOM_TYPE']) productType?: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @IsUUID() destinationId?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

class ContactQueryDto {
  @IsOptional() @IsString() productType?: string;
  @IsOptional() @IsUUID() productId?: string;
}

@ApiTags('partner-lite')
@Controller()
export class PartnerController {
  constructor(private readonly partners: PartnerService) {}

  // The signed link IS the credential; these routes carry no bearer token.

  @Public()
  @Get('partner-links/:token')
  @RateLimit({ name: 'partner-link', limit: 30, windowSeconds: 60, by: ['ip'] })
  view(@Param('token') token: string) {
    return this.partners.view(token);
  }

  @Public()
  @Post('partner-links/:token/respond')
  @HttpCode(200)
  @RateLimit({ name: 'partner-respond', limit: 10, windowSeconds: 60, by: ['ip'] })
  respond(@Param('token') token: string, @Body() dto: RespondDto) {
    return this.partners.respond(token, dto);
  }

  // -- ops -----------------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('admin/partners')
  list(@Query() q: ContactQueryDto) {
    return this.partners.listContacts(q);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('admin/partners')
  create(@CurrentUser() user: AuthUser, @Body() dto: ContactDto) {
    return this.partners.upsertContact(user, undefined, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Put('admin/partners/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ContactDto) {
    return this.partners.upsertContact(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT')
  @Get('admin/partner-requests')
  requests(@Query('bookingId', ParseUUIDPipe) bookingId: string) {
    return this.partners.requestsForBooking(bookingId);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('admin/partner-requests/:id/resend')
  @HttpCode(204)
  async resend(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.partners.resend(user, id);
  }
}
