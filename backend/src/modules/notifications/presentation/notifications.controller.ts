import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { Inject, Logger } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { NotificationsService } from '../application/notifications.service';
import { TemplateAdminService } from '../application/template-admin.service';
import { readBaileysStatus } from '../infrastructure/baileys-client';
import { SnsMessage, verifySnsSignature } from '../infrastructure/sns-verifier';

class PreferencesDto {
  @IsOptional() @IsBoolean() email?: boolean;
  @IsOptional() @IsBoolean() sms?: boolean;
  @IsOptional() @IsBoolean() push?: boolean;
  @IsOptional() @IsBoolean() whatsapp?: boolean;
  @IsOptional() @IsBoolean() marketing?: boolean;
}

class DeviceDto {
  @IsString() @MaxLength(500) token!: string;
  @IsIn(['ios', 'android', 'web']) platform!: string;
}

class TemplateDto {
  @IsString() @MaxLength(100) key!: string;
  @IsIn(['EMAIL', 'SMS', 'PUSH', 'WHATSAPP']) channel!: 'EMAIL' | 'SMS' | 'PUSH' | 'WHATSAPP';
  @IsOptional() @IsString() @MaxLength(10) locale?: string;
  @IsOptional() @IsString() @MaxLength(200) subject?: string;
  @IsString() @MaxLength(5000) body!: string;
  @IsOptional() @IsString() @MaxLength(60) dltTemplateId?: string;
}

class PreviewDto {
  @IsString() @MaxLength(5000) body!: string;
  @IsOptional() @IsString() @MaxLength(200) subject?: string;
  @IsIn(['EMAIL', 'SMS', 'PUSH', 'WHATSAPP']) channel!: 'EMAIL' | 'SMS' | 'PUSH' | 'WHATSAPP';
  @IsObject() data!: Record<string, unknown>;
}

class LogQueryDto {
  @IsUUID() userId!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) limit?: number;
}

@ApiTags('notifications')
@Controller()
export class NotificationsController {
  private readonly logger = new Logger(NotificationsController.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly templates: TemplateAdminService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @ApiBearerAuth()
  @Get('me/notification-preferences')
  prefs(@CurrentUser() user: AuthUser) {
    return this.notifications.getPreferences(user.sub);
  }

  @ApiBearerAuth()
  @Put('me/notification-preferences')
  setPrefs(@CurrentUser() user: AuthUser, @Body() dto: PreferencesDto) {
    return this.notifications.setPreferences(user.sub, dto);
  }

  @ApiBearerAuth()
  @Post('me/devices')
  @HttpCode(204)
  async addDevice(@CurrentUser() user: AuthUser, @Body() dto: DeviceDto): Promise<void> {
    await this.notifications.registerDevice(user.sub, dto.token, dto.platform);
  }

  @ApiBearerAuth()
  @Delete('me/devices')
  @HttpCode(204)
  async removeDevice(@CurrentUser() user: AuthUser, @Body() dto: DeviceDto): Promise<void> {
    await this.notifications.removeDevice(user.sub, dto.token);
  }

  // -- admin ---------------------------------------------------------------

  /** Link status (and the QR to scan) for the temporary Baileys WhatsApp sender. */
  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('admin/whatsapp/status')
  async whatsappStatus() {
    if (this.cfg.WHATSAPP_PROVIDER !== 'baileys') return { provider: this.cfg.WHATSAPP_PROVIDER };
    return readBaileysStatus(this.cfg.WHATSAPP_AUTH_DIR);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'CONTENT_EDITOR')
  @Get('admin/notifications/templates')
  list(@Query('key') key?: string) {
    return this.templates.list(key);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/notifications/templates')
  create(@CurrentUser() user: AuthUser, @Body() dto: TemplateDto) {
    return this.templates.create(user, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/notifications/templates/:id/activate')
  @HttpCode(204)
  async activate(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.templates.activate(user, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/notifications/templates/preview')
  @HttpCode(200)
  preview(@Body() dto: PreviewDto) {
    return this.templates.preview(dto);
  }

  /** Support: what did we send this customer, and did it arrive? */
  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT')
  @Get('admin/notifications/log')
  log(@Query() q: LogQueryDto) {
    return this.notifications.logsForUser(q.userId, q.limit);
  }

  // -- SES delivery receipts via SNS ---------------------------------------------

  @Public()
  @ApiExcludeEndpoint()
  @Post('webhooks/ses')
  @HttpCode(200)
  async ses(@Body() raw: unknown): Promise<{ ok: true }> {
    // SNS posts text/plain JSON; the body parser hands us the parsed object either way.
    const m = (typeof raw === 'string' ? JSON.parse(raw) : raw) as SnsMessage;
    const allowed = this.cfg.SNS_TOPIC_ARNS.split(',').map((s) => s.trim()).filter(Boolean);
    if (!allowed.includes(m.TopicArn)) throw new AppError('FORBIDDEN', 'Unknown topic');
    if (!(await verifySnsSignature(m).catch(() => false))) throw new AppError('FORBIDDEN', 'Bad SNS signature');

    if (m.Type === 'SubscriptionConfirmation' && m.SubscribeURL) {
      await fetch(m.SubscribeURL, { signal: AbortSignal.timeout(5000) }).catch(() => undefined);
      return { ok: true };
    }
    const event = JSON.parse(m.Message) as { notificationType?: string; eventType?: string; mail?: { messageId: string }; bounce?: { bounceType?: string }; complaint?: unknown };
    const kind = event.notificationType ?? event.eventType;
    if (!event.mail?.messageId) return { ok: true };
    if (kind === 'Delivery') await this.notifications.applyReceipt(event.mail.messageId, 'DELIVERED', event as Record<string, unknown>);
    else if (kind === 'Bounce' || kind === 'Complaint') await this.notifications.applyReceipt(event.mail.messageId, 'FAILED', { ...(event as Record<string, unknown>), reason: kind });
    return { ok: true };
  }
}
