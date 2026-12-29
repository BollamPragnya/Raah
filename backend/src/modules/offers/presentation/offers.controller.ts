import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, OptionalAuth, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { OffersAdminService, OfferProductType } from '../application/offers-admin.service';
import { OffersService } from '../application/offers.service';
import { ServiceOffersService } from '../application/service-offers.service';
import { BulkProductOffersDto, BulkRemoveProductOffersDto, CreateBankOfferDto, CreateCouponDto, CreateFlashDealDto, OffersSeenDto, PackageOfferDto, PreviewOffersDto, ServiceOfferDto, ToggleDto } from './dto/offers.dto';

enum OfferTypeParam {
  package = 'package',
  experience = 'experience',
  cruise = 'cruise',
}

@ApiTags('offers')
@Controller()
export class OffersController {
  constructor(
    private readonly offers: OffersService,
    private readonly admin: OffersAdminService,
    private readonly cards: ServiceOffersService,
  ) {}

  @Public()
  @Get('offers')
  list() {
    return this.offers.listPublic();
  }

  /** Cart preview: what would these offers save? The binding calculation happens in /pricing/quote. */
  @OptionalAuth()
  @Post('offers/preview')
  @HttpCode(200)
  @RateLimit({ name: 'offers-preview', limit: 30, windowSeconds: 60, by: ['ip'] })
  preview(@CurrentUser() user: { sub?: string } | undefined, @Body() dto: PreviewOffersDto) {
    return this.offers.evaluate({
      userId: user?.sub,
      orderAmountPaise: dto.items.reduce((s, i) => s + i.amountPaise, 0),
      items: dto.items,
      couponCode: dto.couponCode,
      cardBin: dto.cardBin,
    });
  }

  // -- admin ---------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/offers/coupons')
  coupons() {
    return this.admin.listCoupons();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/offers/coupons')
  createCoupon(@CurrentUser() user: AuthUser, @Body() dto: CreateCouponDto) {
    return this.admin.createCoupon(user, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Put('admin/offers/coupons/:id/active')
  toggleCoupon(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ToggleDto) {
    return this.admin.setCouponActive(user, id, dto.active);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/offers/bank')
  bank() {
    return this.admin.listBankOffers();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/offers/bank')
  createBank(@CurrentUser() user: AuthUser, @Body() dto: CreateBankOfferDto) {
    return this.admin.createBankOffer(user, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/offers/flash')
  flash() {
    return this.admin.listFlashDeals();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/offers/flash')
  createFlash(@CurrentUser() user: AuthUser, @Body() dto: CreateFlashDealDto) {
    return this.admin.createFlashDeal(user, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Get('admin/offers/products')
  productOffers() {
    return this.admin.listProductOffers();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/offers/products/bulk')
  @HttpCode(200)
  setProductOffers(@CurrentUser() user: AuthUser, @Body() dto: BulkProductOffersDto) {
    return this.admin.setProductOffers(user, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/offers/products/bulk-remove')
  @HttpCode(200)
  removeProductOffers(@CurrentUser() user: AuthUser, @Body() dto: BulkRemoveProductOffersDto) {
    return this.admin.removeProductOffers(user, dto.items);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Put('admin/offers/products/:type/:id')
  setProductOffer(@CurrentUser() user: AuthUser, @Param('type', new ParseEnumPipe(OfferTypeParam)) type: OfferProductType, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PackageOfferDto) {
    return this.admin.setProductOffer(user, type, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Delete('admin/offers/products/:type/:id')
  removeProductOffer(@CurrentUser() user: AuthUser, @Param('type', new ParseEnumPipe(OfferTypeParam)) type: OfferProductType, @Param('id', ParseUUIDPipe) id: string) {
    return this.admin.removeProductOffer(user, type, id);
  }

  // -- service offer cards -------------------------------------------------
  // Written and published by the admin, shown on one service's page and in the home strip.

  /** Every live card, for the home page strip. An empty list means the storefront shows no offers section at all. */
  @Public()
  @Get('offers/cards')
  @Header('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=300')
  cards_() {
    return this.cards.live();
  }

  /** The live cards for one service page, e.g. /flights. */
  @Public()
  @Get('offers/cards/:service')
  @Header('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=300')
  cardsFor(@Param('service') service: string) {
    return this.cards.forService(service);
  }

  @Public()
  @Post('offers/cards/seen')
  @HttpCode(204)
  @RateLimit({ name: 'offer-card-seen', limit: 60, windowSeconds: 60, by: ['ip'] })
  async cardsSeen(@Body() dto: OffersSeenDto) {
    await this.cards.seen(dto.ids);
  }

  @Public()
  @Post('offers/cards/:id/click')
  @HttpCode(204)
  @RateLimit({ name: 'offer-card-click', limit: 60, windowSeconds: 60, by: ['ip'] })
  async cardClicked(@Param('id', ParseUUIDPipe) id: string) {
    await this.cards.clicked(id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR', 'OPS_MANAGER')
  @Get('admin/offers/cards')
  listCards(@Query('service') service?: string, @Query('includeDeleted') includeDeleted?: string) {
    return this.cards.list({ service, includeDeleted: includeDeleted === 'true' });
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR', 'OPS_MANAGER')
  @Get('admin/offers/cards/:id')
  getCard(@Param('id', ParseUUIDPipe) id: string) {
    return this.cards.get(id);
  }

  /** Who changed what and when, newest first. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR', 'OPS_MANAGER')
  @Get('admin/offers/cards/:id/history')
  cardHistory(@Param('id', ParseUUIDPipe) id: string) {
    return this.cards.history(id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/offers/cards')
  createCard(@CurrentUser() user: AuthUser, @Body() dto: ServiceOfferDto) {
    return this.cards.create(user, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Put('admin/offers/cards/:id')
  updateCard(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ServiceOfferDto) {
    return this.cards.update(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/offers/cards/:id/publish')
  publishCard(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.cards.publish(user, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/offers/cards/:id/unpublish')
  unpublishCard(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.cards.unpublish(user, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Delete('admin/offers/cards/:id')
  deleteCard(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.cards.remove(user, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'CONTENT_EDITOR')
  @Post('admin/offers/cards/:id/restore')
  restoreCard(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.cards.restore(user, id);
  }
}
