import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { IsIn, IsISO8601, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators';
import { AuthUser } from '../../common/auth/auth.types';
import { DomainEvent } from '../../common/events/event-catalog';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { BookingModule } from '../booking';
import { PartnerDirectory, PartnerModule } from '../partner';
import { WalletModule } from '../wallet';
import { PayoutService } from './application/payout.service';
import { StatementsService } from './application/statements.service';

class CreateBatchDto {
  @IsOptional() @IsISO8601({ strict: true }) periodEnd?: string;
}
class PaidDto {
  /** settlementId (or partnerId) -> bank reference. */
  @IsOptional() @IsObject() utrs?: Record<string, string>;
}
class StatusQuery {}
class MonthQuery {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must look like 2026-10' }) month!: string;
}
class StatementReviewDto {
  @IsIn(['APPROVED', 'QUERIED']) decision!: 'APPROVED' | 'QUERIED';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

const pdfResponse = (res: Response, filename: string, body: Buffer): StreamableFile => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  return new StreamableFile(body);
};

@Injectable()
class PayoutEventsHandler {
  constructor(private readonly payouts: PayoutService) {}

  /** The trip ended: what we owe each partner behind it is now fixed. */
  @OnDomainEvent('booking.completed')
  async onCompleted(e: DomainEvent<'booking.completed'>): Promise<void> {
    await this.payouts.accrueForBooking(e.payload.bookingId);
  }
}

/** A partner's money: what they have earned, what is owed and their statements. */
@ApiTags('payouts')
@ApiBearerAuth()
@Roles('PARTNER')
@Controller('partner')
class PartnerEarningsController {
  constructor(
    private readonly payouts: PayoutService,
    private readonly statements: StatementsService,
    private readonly partners: PartnerDirectory,
  ) {}

  private async me(user: AuthUser): Promise<string> {
    const id = await this.partners.partnerIdOf(user);
    if (!id) throw new BadRequestException('No partner account is linked to this login');
    return id;
  }

  @Get('earnings')
  async earnings(@CurrentUser() u: AuthUser) {
    return this.payouts.earnings(await this.me(u));
  }

  @Get('settlements')
  async settlements(@CurrentUser() u: AuthUser) {
    return this.payouts.settlementsFor(await this.me(u));
  }

  @Get('settlements/:id/statement')
  async statement(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.statementUrl(id, { partnerId: await this.me(u) });
  }

  /** K12: monthly statements, newest first. Their totals are the earnings page's, month by month. */
  @Get('statements')
  async monthly(@CurrentUser() u: AuthUser) {
    return this.statements.listForPartner(await this.me(u));
  }

  @Get('statements/:month')
  async monthlyDetail(@CurrentUser() u: AuthUser, @Param('month') month: string) {
    return this.statements.detail(await this.me(u), month);
  }

  /** K12: the statement for one month (YYYY-MM) as a PDF. Only ever the signed-in partner's own. */
  @Get('statements/:month/pdf')
  async monthlyPdf(@CurrentUser() u: AuthUser, @Param('month') month: string, @Res({ passthrough: true }) res: Response) {
    const { filename, body } = await this.statements.pdf(await this.me(u), month);
    return pdfResponse(res, filename, body);
  }
}

/** Finance side: build, approve and settle weekly batches. */
@ApiTags('payouts')
@ApiBearerAuth()
@Roles('ADMIN', 'FINANCE')
@Controller('admin/payouts')
class PayoutsAdminController {
  constructor(
    private readonly payouts: PayoutService,
    private readonly statements: StatementsService,
  ) {}

  /** Every partner's statement for a month, to review before the partners see queries about it. */
  @Get('statements')
  monthlyOverview(@Query() q: MonthQuery) {
    return this.statements.adminOverview(q.month);
  }

  @Get('statements/:partnerId/:month')
  monthlyOne(@Param('partnerId', ParseUUIDPipe) partnerId: string, @Param('month') month: string) {
    return this.statements.detail(partnerId, month);
  }

  @Get('statements/:partnerId/:month/pdf')
  async monthlyOnePdf(@Param('partnerId', ParseUUIDPipe) partnerId: string, @Param('month') month: string, @Res({ passthrough: true }) res: Response) {
    const { filename, body } = await this.statements.pdf(partnerId, month);
    return pdfResponse(res, filename, body);
  }

  /** Approve a statement, or query it with a note. Recorded in the audit log. */
  @Post('statements/:partnerId/:month/review')
  @HttpCode(200)
  reviewStatement(@CurrentUser() a: AuthUser, @Param('partnerId', ParseUUIDPipe) partnerId: string, @Param('month') month: string, @Body() dto: StatementReviewDto) {
    return this.statements.review(a, partnerId, month, dto);
  }

  @Get('liabilities')
  liabilities() {
    return this.payouts.liabilities();
  }

  @Get('batches')
  batches(@Query() _q: StatusQuery) {
    return this.payouts.listBatches();
  }

  @Post('batches')
  async create(@CurrentUser() a: AuthUser, @Body() dto: CreateBatchDto) {
    return (await this.payouts.createBatch(a, dto.periodEnd)) ?? { created: false, reason: 'Nothing payable right now' };
  }

  @Get('batches/:id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.batchDetail(id);
  }

  @Post('batches/:id/approve')
  @HttpCode(200)
  approve(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.approveBatch(a, id);
  }

  @Post('batches/:id/paid')
  @HttpCode(200)
  paid(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PaidDto) {
    return this.payouts.markPaid(a, id, dto.utrs ?? {});
  }

  @Delete('batches/:id')
  @HttpCode(204)
  async discard(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.payouts.discardBatch(a, id);
  }

  @Get('settlements/:id/statement')
  statement(@Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.statementUrl(id, {});
  }
}

@Module({
  imports: [BookingModule, PartnerModule, WalletModule],
  controllers: [PartnerEarningsController, PayoutsAdminController],
  providers: [PayoutService, StatementsService, PayoutEventsHandler],
  exports: [PayoutService],
})
export class PayoutsModule {}
