import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsObject,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  IsISO8601,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { CurrentUser, OptionalAuth, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { SiteService } from '../../tenants';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { CrmBookingService } from '../application/crm-booking.service';
import { CrmQuoteService } from '../application/crm-quote.service';
import { LOSS_REASONS, LeadService } from '../application/lead.service';

const PRODUCT_TYPES = ['PACKAGE', 'EXPERIENCE', 'DESTINATION', 'SERVICE'] as const;

class CaptureLeadDto {
  @IsString() @MaxLength(20) phone!: string;
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : value))
  @IsString()
  @MaxLength(80)
  @Matches(/^\p{L}[\p{L}\p{M}]*(?: \p{L}[\p{L}\p{M}]*)*$/u, { message: 'name must contain letters and spaces only' })
  name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsIn(['WEB_FORM', 'CALLBACK', 'ZERO_RESULT', 'CUSTOMISER', 'SERVICE_ENQUIRY', 'BOOKING_ENQUIRY']) source?: 'WEB_FORM' | 'CALLBACK' | 'ZERO_RESULT' | 'CUSTOMISER' | 'SERVICE_ENQUIRY' | 'BOOKING_ENQUIRY';
  @IsOptional() @IsString() @MaxLength(100) destinationInterest?: string;
  /** The product page the customer asked from. */
  @IsOptional() @IsIn(PRODUCT_TYPES) productType?: string;
  @IsOptional() @IsString() @MaxLength(200) productId?: string;
  @IsOptional() @IsString() @MaxLength(200) productTitle?: string;
  @IsOptional() @IsString() @MaxLength(500) @Matches(/^\/[^\s]*$/, { message: 'productUrl must be a site path' }) productUrl?: string;
  /** What they had selected: room, dates, cabin, flight, price shown. */
  @IsOptional() @IsObject() selection?: Record<string, unknown>;
  @IsOptional() @IsDateString({ strict: true }) travelFrom?: string;
  @IsOptional() @IsDateString({ strict: true }) travelTo?: string;
  @IsOptional() @IsBoolean() datesFlexible?: boolean;
  @IsOptional() @IsString() @MaxLength(80) originCity?: string;
  @IsOptional() @IsIn(['FAMILY', 'HONEYMOON', 'FRIENDS', 'SOLO', 'BUSINESS', 'GROUP']) tripType?: string;
  @IsOptional() @IsString() @MaxLength(20) language?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) travellers?: number;
  @IsOptional() @IsInt() @Min(0) budgetPaise?: number;
  @IsOptional() @IsInt() @Min(0) budgetMinPaise?: number;
  @IsOptional() @IsInt() @Min(0) budgetMaxPaise?: number;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  /** The customer agreed to be contacted about this request (wording version: CONSENT_VERSION). */
  @IsOptional() @IsBoolean() consent?: boolean;
  /** One per form submission, so a double click or a retry is saved once. */
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9-]{8,64}$/) idempotencyKey?: string;
  /** Honeypot: real users never fill this hidden field, bots do. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}

class ListLeadsDto {
  /** Bus, Cab, Self-drive or Insurance requests from the storefront service pages. */
  @IsOptional() @IsIn(['Bus', 'Cab', 'Self-drive', 'Insurance']) service?: string;
  @IsOptional() @IsIn(['BOOKING_ENQUIRY', 'CALLBACK', 'WHATSAPP', 'MISSED_CALL', 'CUSTOMISER', 'ZERO_RESULT', 'SERVICE_ENQUIRY', 'MANUAL', 'WEB_FORM']) source?: string;
  @IsOptional() @IsIn(['booking-desk', 'holidays', 'services']) team?: string;
  /** Only requests waiting in a team queue (no owner). */
  @IsOptional() @Type(() => Boolean) @IsBoolean() queue?: boolean;
  @IsOptional() @IsString() @Matches(/^[A-Z_]+$/) status?: string;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Type(() => Boolean) @IsBoolean() mine?: boolean;
  /** Follow-ups due now (the call list) or parked for later. */
  @IsOptional() @IsIn(['due', 'later']) followUp?: 'due' | 'later';
  @IsOptional() @IsUUID() assigneeId?: string;
  @IsOptional() @Type(() => Boolean) @IsBoolean() slaOverdue?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

class EditLeadDto {
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(100) destinationInterest?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) travellers?: number;
  @IsOptional() @IsInt() @Min(0) budgetPaise?: number;
  @IsOptional() @IsDateString() travelFrom?: string;
  @IsOptional() @IsDateString() travelTo?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

class BulkReassignDto {
  @IsArray() @ArrayMinSize(1) @IsUUID(undefined, { each: true }) leadIds!: string[];
  @IsOptional() @IsUUID() toUserId?: string;
}

class ActivityDto {
  @IsIn(['NOTE', 'CALL', 'WHATSAPP', 'NO_ANSWER']) type!: 'NOTE' | 'CALL' | 'WHATSAPP' | 'NO_ANSWER';
  @IsString() @MaxLength(2000) note!: string;
  @IsOptional() @IsBoolean() firstResponse?: boolean;
}

class ConfirmBookingDto {
  @IsIn(['PACKAGE', 'EXPERIENCE', 'CUSTOM_PACKAGE']) productType!: 'PACKAGE' | 'EXPERIENCE' | 'CUSTOM_PACKAGE';
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsBoolean() international?: boolean;
  @IsISO8601() travelFrom!: string;
  @IsOptional() @IsISO8601() travelTo?: string;
  @IsInt() @Min(1) @Max(50) adults!: number;
  @IsOptional() @IsInt() @Min(0) @Max(49) children?: number;
  /** Final trip price in paise, GST included (whole rupees). */
  @IsInt() @Min(100) pricePaise!: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) advancePercent?: number;
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/) pan?: string;
  @IsOptional() @IsBoolean() sendAdvanceLink?: boolean;
}

class FollowUpDto {
  /** When to call the customer again (ISO date-time), at most 14 days ahead. */
  @IsISO8601() at!: string;
  @IsString() @MinLength(2) @MaxLength(500) note!: string;
  /** CALL (default): we call again then. CUSTOMER: they get back to us, or the request closes then. */
  @IsOptional() @IsIn(['CALL', 'CUSTOMER']) kind?: 'CALL' | 'CUSTOMER';
}

class StatusDto {
  @IsIn(['CONTACTED', 'QUOTED', 'WON', 'LOST']) status!: 'CONTACTED' | 'QUOTED' | 'WON' | 'LOST';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Required when the status is LOST. */
  @IsOptional() @IsIn([...LOSS_REASONS]) lossReason?: string;
}

class MergeDto {
  @IsString() @Matches(/^EQ-\d{2}-[A-Z0-9]{6,8}$/i) reference!: string;
}

class NewRequestDto {
  @IsOptional() @IsString() @MaxLength(100) destinationInterest?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsDateString({ strict: true }) travelFrom?: string;
  @IsOptional() @IsDateString({ strict: true }) travelTo?: string;
  @IsOptional() @IsInt() @Min(0) budgetMaxPaise?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) travellers?: number;
}

class AttachBookingDto {
  @IsString() @MaxLength(40) ref!: string;
}

class TeamDto {
  @IsOptional() @IsString() @MaxLength(60) name?: string;
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) workDays?: number[];
  @IsOptional() @IsInt() @Min(0) @Max(1440) startMin?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1440) endMin?: number;
  @IsOptional() @IsBoolean() allHours?: boolean;
  @IsOptional() @IsArray() @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true }) holidays?: string[];
}

class TaskListDto {
  @IsOptional() @IsIn(['OPEN', 'DONE']) status?: string;
}

class TaskDoneDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class CreateTaskDto {
  @IsString() @MaxLength(50) kind!: string;
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsString() @MaxLength(50) bookingRef?: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsDateString() dueAt?: string;
}

class AssignDto {
  @IsOptional() @IsUUID() userId?: string;
}

class QuoteItemDto {
  @IsIn(['PACKAGE', 'EXPERIENCE']) productType!: string;
  @IsString() @MaxLength(200) productId!: string;
  @IsOptional() @IsUUID() departureId?: string;
  @IsInt() @Min(1) @Max(20) adults!: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) rooms?: number;
  @IsOptional() @IsString() checkIn?: string;
  @IsOptional() @IsString() checkOut?: string;
  /** A cruise's cabin choice: { cabinId }. */
  @IsOptional() @IsObject() options?: Record<string, unknown>;
  /** A feed sailing's cabin: cruise:<sailingId>:<cabin>. */
  @IsOptional() @IsString() @MaxLength(200) offerRef?: string;
}

class CreateQuoteDto {
  @IsUUID() leadId!: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => QuoteItemDto) items!: QuoteItemDto[];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

class NewVersionDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => QuoteItemDto) items!: QuoteItemDto[];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

class PublishDto {
  @IsOptional() @IsInt() @Min(1) @Max(30) validDays?: number;
}

class ProfileDto {
  @IsOptional() @IsArray() @IsString({ each: true }) destinations?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) languages?: string[];
  @IsOptional() @IsArray() @IsInt({ each: true }) workDays?: number[];
  @IsOptional() @IsInt() @Min(0) @Max(1440) workStartMin?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1440) workEndMin?: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() @IsIn(['booking-desk', 'holidays', 'services'], { each: true }) teams?: string[];
  @IsOptional() @IsInt() @Min(1) @Max(500) maxOpen?: number;
}

const STAFF = ['ADMIN', 'OPS_MANAGER', 'CONSULTANT'] as const;

@ApiTags('crm')
@Controller()
export class CrmController {
  constructor(
    private readonly leads: LeadService,
    private readonly quotes: CrmQuoteService,
    private readonly crmBookings: CrmBookingService,
    private readonly sites: SiteService,
  ) {}

  /**
   * Public request capture (every "talk to us" and "request booking" on the site). Signed-in customers are linked to
   * their account. Real customers are never refused for asking about several trips: true repeats are merged instead.
   * Bots are held back by the honeypot and IP and per-number ceilings only scripts reach.
   */
  @ApiBearerAuth()
  @OptionalAuth()
  @Post('leads')
  @HttpCode(202)
  @RateLimit({ name: 'lead-ip', limit: 60, windowSeconds: 3600, by: ['ip'] }, { name: 'lead-phone', limit: 20, windowSeconds: 3600, by: ['phone'] })
  async capture(@Body() dto: CaptureLeadDto, @CurrentUser() user: AuthUser | undefined, @Headers('x-site-host') siteHost?: string, @Headers('x-site-secret') siteSecret?: string) {
    // Bots fill the honeypot: pretend it worked so they don't adapt, but store nothing.
    if (dto.website) return { received: true };
    // A white-label website forwards its own hostname: the enquiry belongs to that business and must never reach AnytymFly's CRM.
    if (siteHost) return this.sites.capture(siteHost, siteSecret, { name: dto.name, phone: dto.phone, email: dto.email, destinationInterest: dto.destinationInterest, productTitle: dto.productTitle, notes: dto.notes, travellers: dto.travellers, travelFrom: dto.travelFrom });
    const { website: _ignored, source, ...rest } = dto;
    const customer = user && user.kind === 'customer' ? user.sub : undefined;
    const r = await this.leads.capture({ ...rest, source: source ?? 'WEB_FORM', userId: customer });
    return { received: true, reference: r.reference, promiseMinutes: r.promiseMinutes };
  }

  // -- customer: my requests ----------------------------------------------------

  @ApiBearerAuth()
  @Get('me/requests')
  myRequests(@CurrentUser() user: AuthUser) {
    return this.leads.myRequests(user);
  }

  @ApiBearerAuth()
  @Post('me/requests/:reference/cancel')
  @HttpCode(204)
  async cancelMine(@CurrentUser() user: AuthUser, @Param('reference') reference: string): Promise<void> {
    await this.leads.cancelMine(user, reference);
  }

  // -- ops: leads --------------------------------------------------------------

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Get('ops/leads')
  list(@CurrentUser() user: AuthUser, @Query() q: ListLeadsDto) {
    return this.leads.list(user, q);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Get('ops/leads/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.leads.get(user, id);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Post('ops/leads/:id/activities')
  @HttpCode(200)
  activity(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ActivityDto) {
    return this.leads.addActivity(user, id, dto);
  }

  /** The consultant agreed the trip and price on the call: create the booking (and optionally send the advance link). */
  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT')
  @Post('ops/leads/:id/confirm-booking')
  @HttpCode(200)
  confirmBooking(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmBookingDto) {
    return this.crmBookings.confirm(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('ops/bookings/:ref/approve-price')
  @HttpCode(200)
  approvePrice(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.crmBookings.approvePrice(user, ref);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Post('ops/leads/:id/follow-up')
  @HttpCode(200)
  followUp(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FollowUpDto) {
    return this.leads.scheduleFollowUp(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Put('ops/leads/:id/status')
  @HttpCode(204)
  async status(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto): Promise<void> {
    await this.leads.setStatus(user, id, dto.status, dto.note, dto.lossReason);
  }

  /** Answers who it went to, or that it is waiting in the team queue. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('ops/leads/:id/assign')
  @HttpCode(200)
  assign(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    return this.leads.reassign(user, id, dto.userId);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Put('ops/leads/:id/edit')
  @HttpCode(200)
  editLead(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditLeadDto) {
    return this.leads.editLead(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('ops/leads/bulk-reassign')
  @HttpCode(200)
  bulkReassign(@CurrentUser() user: AuthUser, @Body() dto: BulkReassignDto) {
    return this.leads.bulkReassign(user, dto.leadIds, dto.toUserId);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('ops/leads/:id/merge')
  @HttpCode(204)
  async merge(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MergeDto): Promise<void> {
    await this.leads.merge(user, id, dto.reference);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Post('ops/leads/:id/requests')
  @HttpCode(201)
  newRequest(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NewRequestDto) {
    return this.leads.newRequest(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Post('ops/leads/:id/booking')
  @HttpCode(204)
  async attachBooking(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AttachBookingDto): Promise<void> {
    await this.leads.attachBooking(user, id, dto.ref);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Get('ops/crm/loss-reasons')
  lossReasons() {
    return LOSS_REASONS;
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('ops/crm/teams')
  teams() {
    return this.leads.listTeams();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Put('ops/crm/teams/:key')
  updateTeam(@CurrentUser() user: AuthUser, @Param('key') key: string, @Body() dto: TeamDto) {
    return this.leads.updateTeam(user, key, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('ops/tasks')
  tasks(@Query() q: TaskListDto) {
    return this.leads.listTasks(q.status);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT')
  @Post('ops/tasks')
  createTask(@Body() dto: CreateTaskDto) {
    return this.leads.createTask({
      kind: dto.kind,
      title: dto.title,
      notes: dto.notes,
      bookingRef: dto.bookingRef,
      phone: dto.phone,
      dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
    });
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('ops/tasks/:id/done')
  @HttpCode(200)
  taskDone(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TaskDoneDto) {
    return this.leads.completeTask(user, id, dto.note);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Get('ops/consultants')
  profiles() {
    return this.leads.listProfiles();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Put('ops/consultants/:userId')
  profile(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: ProfileDto) {
    return this.leads.upsertProfile(user, userId, dto);
  }

  // -- ops: quotes -----------------------------------------------------------------

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Post('ops/quotes')
  createQuote(@CurrentUser() user: AuthUser, @Body() dto: CreateQuoteDto) {
    return this.quotes.create(user, dto);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Get('ops/quotes/:id')
  getQuote(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.quotes.get(user, id);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Post('ops/quotes/:id/versions')
  newVersion(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NewVersionDto) {
    return this.quotes.newVersion(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles(...STAFF)
  @Post('ops/quotes/:id/publish')
  @HttpCode(200)
  publish(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PublishDto) {
    return this.quotes.publish(user, id, dto.validDays);
  }

  // -- customer: pay link -----------------------------------------------------------

  @Public()
  @Get('q/:token')
  @RateLimit({ name: 'quote-link', limit: 30, windowSeconds: 60, by: ['ip'] })
  view(@Param('token') token: string) {
    return this.quotes.publicView(token);
  }

  @ApiBearerAuth()
  @OptionalAuth()
  @Post('q/:token/accept')
  @HttpCode(200)
  @RateLimit({ name: 'quote-accept', limit: 10, windowSeconds: 60, by: ['ip'] })
  accept(@Param('token') token: string, @CurrentUser() user: AuthUser | undefined) {
    if (!user) throw new AppError('UNAUTHENTICATED', 'Sign in with the mobile number this quote was sent to');
    return this.quotes.accept(token, user);
  }
}
