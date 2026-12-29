import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { clientIp } from '../../../common/context/correlation-id.middleware';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { Idempotent } from '../../../common/idempotency/idempotency.interceptor';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { BookingQueryService } from '../application/booking-query.service';
import { CancelBookingUseCase } from '../application/cancel-booking.use-case';
import { CartService } from '../application/cart.service';
import { CreateBookingUseCase } from '../application/create-booking.use-case';
import { ModifyBookingUseCase } from '../application/modify-booking.use-case';
import {
  AddCartItemDto,
  AdminBookingQueryDto,
  CancelBookingDto,
  CancelTravellerDto,
  CancelQuoteQueryDto,
  CreateBookingDto,
  ModifyBookingDto,
  ModifyQuoteDto,
  TripsQueryDto,
} from './dto/booking.dto';

@ApiTags('booking')
@ApiBearerAuth()
@Controller()
export class BookingController {
  constructor(
    private readonly carts: CartService,
    private readonly create: CreateBookingUseCase,
    private readonly cancel: CancelBookingUseCase,
    private readonly modify: ModifyBookingUseCase,
    private readonly queries: BookingQueryService,
  ) {}

  // -- cart ---------------------------------------------------------------------

  @Get('cart')
  cart(@CurrentUser() user: AuthUser) {
    return this.carts.view(user.sub);
  }

  @Post('cart/items')
  addItem(@CurrentUser() user: AuthUser, @Body() dto: AddCartItemDto) {
    return this.carts.addItem(user.sub, dto);
  }

  @Delete('cart/items/:id')
  removeItem(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.carts.removeItem(user.sub, id);
  }

  @Delete('cart')
  clearCart(@CurrentUser() user: AuthUser) {
    return this.carts.clear(user.sub);
  }

  // -- bookings -----------------------------------------------------------------

  /** Creates a HELD booking from the cart and a signed quote. Requires an Idempotency-Key. */
  @Post('bookings')
  @Idempotent()
  @RateLimit({ name: 'create-booking', limit: 10, windowSeconds: 60, by: ['user'] })
  createBooking(@CurrentUser() user: AuthUser, @Body() dto: CreateBookingDto, @Req() req: Request) {
    return this.create.execute(user.sub, {
      ...dto,
      // Set by the storefront server, never by the browser (the BFF replaces them); the API checks the secret itself.
      site: { host: req.header('x-site-host') ?? undefined, secret: req.header('x-site-secret') ?? undefined },
      ip: clientIp(req),
      deviceFingerprint: dto.deviceFingerprint ?? req.header('x-device-id') ?? undefined,
    });
  }

  @Get('bookings/pending')
  pending(@CurrentUser() user: AuthUser) {
    return this.queries.pendingForUser(user.sub);
  }

  @Get('bookings/:ref')
  get(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.queries.getByRef(user, ref);
  }

  /** What would cancelling refund? No side effects. */
  @Get('bookings/:ref/cancellation-quote')
  cancellationQuote(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Query() q: CancelQuoteQueryDto) {
    return this.cancel.quote(user, ref, q);
  }

  /** Cancels the whole booking, one item, or one traveller. Requires an Idempotency-Key. */
  @Post('bookings/:ref/cancel')
  @HttpCode(200)
  @Idempotent()
  cancelBooking(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Body() dto: CancelBookingDto) {
    return this.cancel.execute(user, ref, dto);
  }

  /** K5: cancel one traveller. With dryRun it only shows the refund (the same plan the real cancel uses). */
  @Post('bookings/:ref/travellers/:travellerId/cancel')
  @HttpCode(200)
  cancelTraveller(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Param('travellerId', ParseUUIDPipe) travellerId: string, @Body() dto: CancelTravellerDto) {
    return this.cancel.cancelTraveller(user, ref, travellerId, dto);
  }

  /** K3: what can this booking change, and what would a date change cost today? */
  @Get('bookings/:ref/modify/options')
  modifyOptions(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.modify.options(user, ref);
  }

  /** Price a change (date and/or party size) without committing. The hash it returns is what POST modify must repeat. */
  @Post('bookings/:ref/modify/quote')
  @HttpCode(200)
  modifyQuote(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Body() dto: ModifyQuoteDto) {
    return this.modify.quote(user, ref, dto);
  }

  /** K4: apply a change priced as a delta. Returns PAY (with payUrl) or applies immediately. A price that moved since the quote is refused with 409 and the new quote. */
  @Post('bookings/:ref/modify')
  @HttpCode(200)
  @Idempotent()
  modifyBooking(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Body() dto: ModifyBookingDto) {
    return this.modify.request(user, ref, dto);
  }

  @Delete('bookings/:ref/modifications/:id')
  @HttpCode(204)
  async discardModification(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.modify.discard(user, ref, id);
  }

  @Get('me/trips')
  trips(@CurrentUser() user: AuthUser, @Query() q: TripsQueryDto) {
    return this.queries.myTrips(user.sub, q.bucket, q.page);
  }

  // -- staff --------------------------------------------------------------------

  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE')
  @Get('admin/bookings')
  adminList(@CurrentUser() user: AuthUser, @Query() q: AdminBookingQueryDto) {
    return this.queries.adminList(q, user);
  }

  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE')
  @Get('admin/bookings/:ref/timeline')
  timeline(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.queries.timeline(ref, user);
  }
}
