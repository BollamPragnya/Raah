import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, OptionalAuth, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { PricingRulesService } from '../application/pricing-rules.service';
import { QuoteService } from '../application/quote.service';
import { CreateQuoteDto, MarkupRuleDto, TaxRuleDto } from './dto/pricing.dto';

enum RuleTypeParam {
  markup = 'markup',
  tax = 'tax',
}

@ApiTags('pricing')
@Controller()
export class PricingController {
  constructor(
    private readonly quotes: QuoteService,
    private readonly rules: PricingRulesService,
  ) {}

  /**
   * Returns a signed quoteId valid for 15 minutes. Checkout charges the stored
   * amount of this quote; any amount the client sends is ignored.
   */
  @OptionalAuth()
  @Post('pricing/quote')
  @HttpCode(200)
  @RateLimit({ name: 'quote-ip', limit: 60, windowSeconds: 60, by: ['ip'] }, { name: 'quote-user', limit: 60, windowSeconds: 60, by: ['user'] })
  quote(@CurrentUser() user: AuthUser | undefined, @Body() dto: CreateQuoteDto) {
    return this.quotes.create(dto, user?.sub);
  }

  /**
   * The service charge that will be added to a product, so the page can say so before the customer reaches
   * checkout rather than surprising them there.
   */
  @Public()
  @Get('pricing/service-charge')
  @Header('Cache-Control', 'public, max-age=300')
  async serviceCharge(@Query('productType') productType?: string, @Query('productId') productId?: string, @Query('destinationId') destinationId?: string) {
    const bps = await this.rules.markupBpsFor(productType ?? 'PACKAGE', productId ?? '', destinationId);
    return { bps, percent: bps / 100 };
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/pricing/rules')
  list() {
    return this.rules.list();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/pricing/markup-rules')
  createMarkup(@CurrentUser() user: AuthUser, @Body() dto: MarkupRuleDto) {
    return this.rules.createMarkupRule(user, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/pricing/tax-rules')
  createTax(@CurrentUser() user: AuthUser, @Body() dto: TaxRuleDto) {
    return this.rules.createTaxRule(user, dto);
  }

  // -- changing a rule that is already live --------------------------------
  // An edit opens a new dated version rather than rewriting the old one, so an invoice priced last week still
  // recomputes to what was actually charged.

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Put('admin/pricing/markup-rules/:id')
  editMarkup(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MarkupRuleDto) {
    return this.rules.supersedeMarkupRule(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Put('admin/pricing/tax-rules/:id')
  editTax(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TaxRuleDto) {
    return this.rules.supersedeTaxRule(user, id, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Delete('admin/pricing/markup-rules/:id')
  endMarkup(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('note') note?: string) {
    return this.rules.endMarkupRule(user, id, note?.slice(0, 300));
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Delete('admin/pricing/tax-rules/:id')
  endTax(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('note') note?: string) {
    return this.rules.endTaxRule(user, id, note?.slice(0, 300));
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/pricing/markup-rules/:id/restore')
  restoreMarkup(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rules.restoreMarkupRule(user, id);
  }

  /** Who changed this rule, when, and from what to what. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/pricing/:type/:id/history')
  history(@Param('type', new ParseEnumPipe(RuleTypeParam)) type: RuleTypeParam, @Param('id', ParseUUIDPipe) id: string) {
    return this.rules.history(type === RuleTypeParam.markup ? 'MARKUP' : 'TAX', id);
  }
}
