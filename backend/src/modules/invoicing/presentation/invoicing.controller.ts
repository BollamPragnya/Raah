import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser, isStaff } from '../../../common/auth/auth.types';
import { BookingDeliveryService, UPLOAD_KINDS, UploadKind } from '../application/booking-delivery.service';
import { InvoiceService } from '../application/invoice.service';
import { gstr1Csv } from '../domain/gstr1';

class BillingProfileDto {
  @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @IsOptional() @IsString() @Matches(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i) gstin?: string;
  @IsString() @Matches(/^(0[1-9]|1\d|2[0-4]|26|27|29|3[0-8])$/) stateCode!: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
}

class AttachDocumentDto {
  /** A file uploaded through media/presign with purpose BOOKING_DOCUMENT. */
  @IsUUID() assetId!: string;
  @IsIn(UPLOAD_KINDS) kind!: UploadKind;
  @IsOptional() @IsString() @MaxLength(120) title?: string;
}

class MonthQueryDto {
  @Matches(/^\d{4}-\d{2}$/) month!: string;
  @IsOptional() @IsString() section?: 'b2b' | 'b2cs' | 'cdnr';
}

@ApiTags('invoicing')
@ApiBearerAuth()
@Controller()
export class InvoicingController {
  constructor(
    private readonly invoices: InvoiceService,
    private readonly delivery: BookingDeliveryService,
  ) {}

  // -- booking documents: staff -------------------------------------------------------------------

  /** Documents, upload checklist and every message sent (delivery log) for a booking. */
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'FINANCE', 'SUPPORT_AGENT')
  @Get('ops/bookings/:ref/documents')
  staffDocuments(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.delivery.staffView(user, ref);
  }

  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT')
  @Post('ops/bookings/:ref/documents')
  attachDocument(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Body() dto: AttachDocumentDto) {
    return this.delivery.attach(user, ref, dto);
  }

  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT')
  @Delete('ops/bookings/:ref/documents/:id')
  @HttpCode(204)
  async removeDocument(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.delivery.remove(user, ref, id);
  }

  /** "Send documents to customer": itinerary + uploaded vouchers by email and WhatsApp. Fully paid, checklist complete. */
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT')
  @Post('ops/bookings/:ref/documents/send')
  @HttpCode(200)
  sendDocuments(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.delivery.send(user, ref);
  }

  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'FINANCE', 'SUPPORT_AGENT')
  @Get('ops/bookings/:ref/documents/:id/download')
  staffDownload(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.staffDownload(user, ref, id);
  }

  // -- booking documents: the customer (My Bookings) -------------------------------------------------

  @Get('me/bookings/:ref/documents')
  myDocuments(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.delivery.customerDocuments(user.sub, ref);
  }

  /** A five-minute signed link to one of the customer's own documents. */
  @Get('me/bookings/:ref/documents/:id/download')
  myDownload(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.customerDownload(user.sub, ref, id);
  }

  @Get('me/invoices')
  mine(@CurrentUser() user: AuthUser) {
    return this.invoices.listForUser(user.sub);
  }

  @Get('invoices/:id/download')
  download(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.downloadUrl('invoice', id, { userId: user.sub, staff: isStaff(user) && user.roles.some((r) => ['ADMIN', 'FINANCE'].includes(r)) });
  }

  @Get('credit-notes/:id/download')
  downloadCreditNote(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.downloadUrl('credit-note', id, { userId: user.sub, staff: isStaff(user) && user.roles.some((r) => ['ADMIN', 'FINANCE'].includes(r)) });
  }

  @Get('bookings/:ref/voucher')
  voucher(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.invoices.voucherUrl(ref, { userId: user.sub, staff: isStaff(user) });
  }

  @Get('me/billing-profile')
  profile(@CurrentUser() user: AuthUser) {
    return this.invoices.getBillingProfile(user.sub);
  }

  @Put('me/billing-profile')
  saveProfile(@CurrentUser() user: AuthUser, @Body() dto: BillingProfileDto) {
    return this.invoices.saveBillingProfile(user.sub, dto);
  }

  /** Monthly GSTR-1 data for the accountants. section = b2b | b2cs | cdnr (CSV). */
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/invoices/gstr1')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async gstr1(@Query() q: MonthQueryDto): Promise<string> {
    const { rows, creditNotes } = await this.invoices.gstr1Rows(q.month);
    const csv = gstr1Csv(rows, creditNotes);
    return csv[q.section ?? 'b2b'];
  }
}
