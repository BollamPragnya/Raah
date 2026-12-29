import { Body, Controller, Delete, Get, Headers, HttpCode, Inject, Injectable, Logger, Module, Param, ParseIntPipe, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { CurrentUser, OptionalAuth, Roles } from '../../common/auth/auth.decorators';
import { AuthUser } from '../../common/auth/auth.types';
import { clientIp } from '../../common/context/correlation-id.middleware';
import { AppError } from '../../common/errors/app-error';
import { DomainEvent } from '../../common/events/event-catalog';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard';
import { BookingFacade, BookingModule } from '../booking';
import { AnalyticsService } from './application/analytics.service';
import { FeatureFlags } from './application/flags.service';
import { PurchaseConversion } from './domain/conversions';
import { CONVERSION_SINKS, ConversionSink, EVENT_SINK, FirehoseEventSink, GoogleAdsSink, LogEventSink, MetaCapiSink } from './infrastructure/sinks';

class EventDto {
  @IsString() @Matches(/^[a-z][a-z0-9_]{1,50}$/) name!: string;
  @IsOptional() @IsInt() @Min(1) version?: number;
  @IsOptional() @IsISO8601() ts?: string;
  @IsOptional() @IsString() @MaxLength(64) sessionId?: string;
  @IsOptional() @IsObject() props?: Record<string, unknown>;
}

class ConsentDto {
  @IsBoolean() analytics!: boolean;
  @IsOptional() @IsBoolean() ads?: boolean;
}

class IngestDto {
  @IsString() @MaxLength(64) anonId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => EventDto) events!: EventDto[];
  @ValidateNested() @Type(() => ConsentDto) consent!: ConsentDto;
  @IsOptional() @IsObject() attribution?: Record<string, string>;
}

class SetConsentDto {
  @IsBoolean() analytics!: boolean;
  @IsBoolean() ads!: boolean;
}

class SubjectQueryDto {
  @IsOptional() @IsString() @MaxLength(64) anonId?: string;
}

class FlagDto {
  @IsString() @MaxLength(61) key!: string;
  @IsBoolean() enabled!: boolean;
  @IsInt() @Min(0) @Max(100) rolloutPct!: number;
  @IsOptional() @IsObject() rules?: { userIds?: string[]; roles?: string[] };
  @IsOptional() @IsString() @MaxLength(300) description?: string;
}

class VariantDto {
  @IsString() @MaxLength(40) key!: string;
  @Min(0.0001) weight!: number;
}

class ExperimentDto {
  @IsString() @MaxLength(61) key!: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => VariantDto) variants!: VariantDto[];
  @IsInt() @Min(0) @Max(100) trafficPct!: number;
  @IsIn(['DRAFT', 'RUNNING', 'STOPPED']) status!: 'DRAFT' | 'RUNNING' | 'STOPPED';
}

type PropDefs = Record<string, { type: 'string' | 'number' | 'boolean'; required?: boolean; maxLength?: number }>;

/** `properties` is the K25 name; `props` is what the first version of this endpoint called it. Send either. */
class EventSpecDto {
  @IsString() @Matches(/^[a-z][a-z0-9_]{1,50}$/) name!: string;
  @IsOptional() @IsInt() @Min(1) version?: number;
  @IsOptional() @IsObject() properties?: PropDefs;
  @IsOptional() @IsObject() props?: PropDefs;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

class EventPatchDto {
  @IsOptional() @IsObject() properties?: PropDefs;
  @IsOptional() @IsObject() props?: PropDefs;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

@ApiTags('analytics')
@Controller()
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly flags: FeatureFlags,
  ) {}

  /** Batched, typed event ingestion for web and app. Nothing is stored without analytics consent. */
  @OptionalAuth()
  @Post('analytics/events')
  @HttpCode(202)
  @RateLimit({ name: 'analytics', limit: 120, windowSeconds: 60, by: ['ip'] })
  ingest(@Body() dto: IngestDto, @Req() req: Request, @CurrentUser() user?: AuthUser) {
    return this.analytics.ingest(dto.events, {
      anonId: dto.anonId,
      userId: user?.sub,
      ip: clientIp(req),
      userAgent: req.header('user-agent') ?? undefined,
      consent: dto.consent,
      attribution: dto.attribution,
    });
  }

  @ApiBearerAuth()
  @Get('me/consent')
  consent(@CurrentUser() user: AuthUser) {
    return this.analytics.getConsent(user.sub);
  }

  @ApiBearerAuth()
  @Put('me/consent')
  setConsent(@CurrentUser() user: AuthUser, @Body() dto: SetConsentDto) {
    return this.analytics.setConsent(user.sub, dto);
  }

  /** Flags and experiment arms for the current visitor, in one call at app start. */
  @OptionalAuth()
  @Get('flags')
  @RateLimit({ name: 'flags', limit: 60, windowSeconds: 60, by: ['ip'] })
  async evaluate(@CurrentUser() user: AuthUser | undefined, @Headers('x-anon-id') anonHeader?: string) {
    const anonId = anonHeader ?? 'anonymous';
    const subject = { id: user?.sub ?? anonId, userId: user?.sub, roles: user?.roles };
    return { flags: await this.flags.evaluateAll(subject), experiments: await this.flags.assignments(subject, { anonId, userId: user?.sub }) };
  }

  // -- admin ---------------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('admin/analytics/events')
  catalog() {
    return this.analytics.catalog();
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('admin/analytics/events')
  register(@Body() dto: EventSpecDto, @CurrentUser() user: AuthUser) {
    const props = dto.properties ?? dto.props;
    if (!props) throw new AppError('VALIDATION_FAILED', 'properties is required');
    return this.analytics.registerEvent({ name: dto.name, version: dto.version ?? 1, props }, user.sub, dto.enabled ?? true);
  }

  /** Edit a custom event's properties and/or switch an event on or off. */
  @ApiBearerAuth()
  @Roles('ADMIN')
  @Put('admin/analytics/events/:name/:version')
  updateEvent(@Param('name') name: string, @Param('version', ParseIntPipe) version: number, @Body() dto: EventPatchDto, @CurrentUser() user: AuthUser) {
    return this.analytics.updateEvent(name, version, { props: dto.properties ?? dto.props, enabled: dto.enabled }, user.sub);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('admin/flags')
  listFlags() {
    return this.flags.listFlags();
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Put('admin/flags')
  saveFlag(@CurrentUser() user: AuthUser, @Body() dto: FlagDto) {
    return this.flags.saveFlag(user, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Delete('admin/flags/:key')
  disable(@CurrentUser() user: AuthUser, @Param('key') key: string) {
    return this.flags.disable(user, key);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('admin/experiments')
  listExperiments() {
    return this.flags.listExperiments();
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Put('admin/experiments')
  saveExperiment(@CurrentUser() user: AuthUser, @Body() dto: ExperimentDto) {
    return this.flags.saveExperiment(user, dto);
  }
}

/** Purchases go server-to-server to the ad platforms, but ONLY for people who agreed to ad tracking. */
@Injectable()
class ConversionsHandler {
  private readonly logger = new Logger(ConversionsHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly analytics: AnalyticsService,
    @Inject(CONVERSION_SINKS) private readonly sinks: ConversionSink[],
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @OnDomainEvent('booking.confirmed')
  async onConfirmed(e: DomainEvent<'booking.confirmed'>): Promise<void> {
    const { userId, ref, totalPaise, bookingId } = e.payload;
    await this.analytics.track('purchase', { booking_ref: ref, value_paise: totalPaise, currency: 'INR' }, { anonId: `user:${userId}`, userId });

    const consent = await this.prisma.consentRecord.findUnique({ where: { userId } });
    if (!consent?.ads) return; // no consent, no ad-platform conversion
    const active = this.sinks.filter((s) => s.enabled);
    if (active.length === 0) return;

    const contact = await this.bookings.contactFor(bookingId);
    const attr = (consent.attribution ?? {}) as Record<string, string>;
    const conversion: PurchaseConversion = {
      eventId: ref, // the browser pixel uses the booking ref as its event id: the platform de-duplicates
      eventTime: Math.floor(Date.now() / 1000),
      valuePaise: totalPaise,
      currency: 'INR',
      email: contact?.email,
      phone: contact?.phone,
      fbc: attr.fbc,
      fbp: attr.fbp,
      gclid: attr.gclid,
      sourceUrl: this.cfg.PUBLIC_WEB_URL,
    };
    const results = await Promise.allSettled(active.map((s) => s.sendPurchase(conversion)));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed.length) {
      // Throwing makes the event bus retry (idempotent per platform via event_id).
      this.logger.warn(`conversion upload failed: ${failed.map((f) => f.reason?.message).join('; ')}`);
      throw new Error('conversion upload failed');
    }
  }
}

@Module({
  imports: [BookingModule],
  controllers: [AnalyticsController],
  providers: [
    AnalyticsService,
    FeatureFlags,
    ConversionsHandler,
    LogEventSink,
    FirehoseEventSink,
    MetaCapiSink,
    GoogleAdsSink,
    { provide: EVENT_SINK, inject: [APP_CONFIG, LogEventSink, FirehoseEventSink], useFactory: (cfg: AppConfig, log: LogEventSink, fh: FirehoseEventSink) => (cfg.FIREHOSE_STREAM ? fh : log) },
    { provide: CONVERSION_SINKS, useFactory: (m: MetaCapiSink, g: GoogleAdsSink): ConversionSink[] => [m, g], inject: [MetaCapiSink, GoogleAdsSink] },
  ],
  exports: [AnalyticsService, FeatureFlags],
})
export class AnalyticsModule {}
