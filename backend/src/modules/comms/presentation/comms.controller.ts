import { All, BadRequestException, Body, Controller, Get, HttpCode, Inject, Logger, Param, ParseUUIDPipe, Post, Put, Query, RawBodyRequest, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { CHAT_TOPICS, ChatTopic, ExotelCallback, InboxService } from '../application/inbox.service';
import { parseWebhook, verifyHubSignature } from '../domain/whatsapp';

class ListDto {
  @IsOptional() @IsIn(['OPEN', 'CLOSED']) status?: 'OPEN' | 'CLOSED';
  @IsOptional() @Type(() => Boolean) mine?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

class BeforeDto {
  @IsOptional() @IsString() before?: string;
}

class ReplyDto {
  @IsString() @MaxLength(4000) body!: string;
}

class TemplateDto {
  @IsString() @MaxLength(100) template!: string;
  @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) params!: string[];
}

class StartChatDto {
  @IsString() @MinLength(2) @MaxLength(80) @Matches(/^[\p{L}][\p{L}\p{M} .'-]*$/u, { message: "name can only have letters, spaces, . ' and -" }) name!: string;
  @IsString() @MaxLength(20) phone!: string;
  @IsIn(Object.keys(CHAT_TOPICS)) topic!: ChatTopic;
  @IsOptional() @IsString() @MaxLength(1000) message?: string;
  /** The visitor agreed to be contacted about this request. */
  @IsBoolean() consent!: boolean;
}

class AssignDto {
  @IsOptional() @IsUUID() assigneeId?: string;
}

class LinkDto {
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() bookingId?: string;
}

const safeEq = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const INBOX_STAFF = ['ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT'] as const;

@ApiTags('comms')
@Controller()
export class CommsController {
  private readonly logger = new Logger(CommsController.name);

  constructor(
    private readonly inbox: InboxService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // -- WhatsApp Cloud API webhooks --------------------------------------------------

  /** Meta's one-time endpoint verification handshake. */
  @Public()
  @ApiExcludeEndpoint()
  @Get('webhooks/whatsapp')
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string, @Res() res: Response): void {
    if (mode === 'subscribe' && token && safeEq(token, this.cfg.WHATSAPP_VERIFY_TOKEN)) {
      res.status(200).type('text/plain').send(challenge);
      return;
    }
    res.status(403).send();
  }

  @Public()
  @ApiExcludeEndpoint()
  @Post('webhooks/whatsapp')
  @HttpCode(200)
  async whatsapp(@Req() req: RawBodyRequest<Request>, @Body() body: unknown) {
    const secret = this.cfg.WHATSAPP_APP_SECRET;
    if (secret) {
      if (!req.rawBody || !verifyHubSignature(secret, req.rawBody, req.header('x-hub-signature-256'))) throw new AppError('FORBIDDEN', 'Bad signature');
    } else if (this.cfg.isProduction) {
      throw new AppError('FORBIDDEN', 'WHATSAPP_APP_SECRET is not configured'); // never accept unsigned webhooks in production
    } else {
      this.logger.warn('WHATSAPP_APP_SECRET not set: accepting unsigned webhook (development only)');
    }
    return this.inbox.ingestWhatsApp(parseWebhook(body));
  }

  // -- Exotel telephony callbacks ----------------------------------------------------

  /** Exotel does not sign callbacks, so the URL itself carries a secret token. */
  @Public()
  @ApiExcludeEndpoint()
  @All('webhooks/exotel/:token')
  @HttpCode(200)
  @RateLimit({ name: 'exotel', limit: 600, windowSeconds: 60, by: ['ip'] })
  async exotel(@Param('token') token: string, @Query() query: Record<string, string>, @Body() body: Record<string, string> | undefined) {
    if (!safeEq(token, this.cfg.EXOTEL_WEBHOOK_TOKEN)) throw new AppError('FORBIDDEN', 'Unknown webhook token');
    const data = { ...query, ...(body ?? {}) } as unknown as ExotelCallback;
    if (!data.CallSid || !data.From || !data.To) throw new BadRequestException('Missing call fields');
    return this.inbox.recordCall(data);
  }

  // -- customer live chat (the realtime socket carries the live push; HTTP is the source of truth) -----

  @ApiBearerAuth()
  @Get('me/chat')
  chat(@CurrentUser() user: AuthUser) {
    return this.inbox.openChat(user.sub);
  }

  @ApiBearerAuth()
  @Post('me/chat/messages')
  @RateLimit({ name: 'chat', limit: 30, windowSeconds: 60, by: ['user'] })
  send(@CurrentUser() user: AuthUser, @Body() dto: ReplyDto) {
    return this.inbox.customerMessage(user.sub, dto.body);
  }

  // -- live chat without an account: name + topic first, then the token is the visitor's key to the chat ---------

  @Public()
  @Post('public/chat')
  @RateLimit({ name: 'guest-chat-start', limit: 5, windowSeconds: 600, by: ['ip'] })
  startGuest(@Body() dto: StartChatDto) {
    return this.inbox.startGuestChat(dto);
  }

  @Public()
  @Get('public/chat/:token')
  @RateLimit({ name: 'guest-chat-read', limit: 120, windowSeconds: 60, by: ['ip'] })
  guest(@Param('token') token: string) {
    return this.inbox.guestChat(token);
  }

  @Public()
  @Post('public/chat/:token/messages')
  @RateLimit({ name: 'guest-chat-send', limit: 30, windowSeconds: 60, by: ['ip'] })
  guestSend(@Param('token') token: string, @Body() dto: ReplyDto) {
    return this.inbox.guestMessage(token, dto.body);
  }

  // -- staff inbox ------------------------------------------------------------------------

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Get('ops/inbox/conversations')
  list(@CurrentUser() user: AuthUser, @Query() q: ListDto) {
    return this.inbox.list(q, user);
  }

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Get('ops/inbox/conversations/:id/related')
  related(@Param('id', ParseUUIDPipe) id: string) {
    return this.inbox.related(id);
  }

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Get('ops/inbox/conversations/:id/messages')
  messages(@Param('id', ParseUUIDPipe) id: string, @Query() q: BeforeDto) {
    return this.inbox.messages(id, q.before);
  }

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Post('ops/inbox/conversations/:id/messages')
  reply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyDto) {
    return this.inbox.reply(user, id, dto.body);
  }

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Post('ops/inbox/conversations/:id/template')
  template(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TemplateDto) {
    return this.inbox.sendTemplate(user, id, dto.template, dto.params);
  }

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Put('ops/inbox/conversations/:id/assignee')
  @HttpCode(204)
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto): Promise<void> {
    await this.inbox.assign(id, dto.assigneeId ?? null);
  }

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Put('ops/inbox/conversations/:id/links')
  @HttpCode(204)
  async link(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LinkDto): Promise<void> {
    await this.inbox.link(id, dto);
  }

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Post('ops/inbox/conversations/:id/close')
  @HttpCode(204)
  async close(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.inbox.close(id);
  }

  @ApiBearerAuth()
  @Roles(...INBOX_STAFF)
  @Get('ops/calls')
  calls(@Query('phone') phone: string) {
    return this.inbox.callsFor(phone);
  }
}
