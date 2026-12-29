import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, RawBodyRequest, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { Idempotent } from '../../../common/idempotency/idempotency.interceptor';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { commerceSettings } from '../../../config/commerce';
import { PaymentService } from '../application/payment.service';
import { PaymentsJobsService } from '../application/payments-jobs.service';
import { ReconciliationService } from '../application/reconciliation.service';
import { RefundService } from '../application/refund.service';
import { WebhookService } from '../application/webhook.service';
import { GatewayRegistry } from '../infrastructure/gateway-registry';
import { MockGateway } from '../infrastructure/mock.gateway';
import { AdminRefundDto, ApplyWalletDto, FlyPointsDto, CashfreeSessionDto, CreateOrderDto, InternalRefundDto, PayMockLinkDto, ReconcileDto, RejectRefundDto, SendPaymentLinkDto, SimulatePaymentDto, VerifyPaymentDto } from './dto/payments.dto';
import { PaymentLinkService } from '../application/payment-link.service';

@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(
    private readonly payments: PaymentService,
    private readonly webhooks: WebhookService,
    private readonly refunds: RefundService,
    private readonly jobs: PaymentsJobsService,
    private readonly reconciliation: ReconciliationService,
    private readonly prisma: PrismaService,
    private readonly registry: GatewayRegistry,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly links: PaymentLinkService,
  ) {}

  // -- consultant bookings: Razorpay Payment Links ------------------------------------------

  /** The booking's stage, amounts, links and payments for the staff portal. Consultants see only their own bookings. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'FINANCE', 'SUPPORT_AGENT')
  @Get('ops/bookings/:ref/payments')
  bookingPayments(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.links.overview(user, ref);
  }

  /** Sends the advance, balance or full-payment link (cancelling any open one). The consultant who booked it or a manager. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT')
  @Post('ops/bookings/:ref/payment-links')
  @HttpCode(200)
  @RateLimit({ name: 'payment-link', limit: 20, windowSeconds: 3600, by: ['user'] })
  sendLink(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Body() dto: SendPaymentLinkDto) {
    return this.links.send(user, ref, dto.kind);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'CONSULTANT')
  @Post('ops/bookings/:ref/payment-links/:orderId/cancel')
  @HttpCode(204)
  async cancelLink(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Param('orderId', ParseUUIDPipe) orderId: string): Promise<void> {
    await this.links.cancel(user, ref, orderId);
  }

  /** My Bookings: what is paid and due, the open payment link and payment history (owner only). */
  @ApiBearerAuth()
  @Get('me/bookings/:ref/payments')
  myPayments(@CurrentUser() user: AuthUser, @Param('ref') ref: string) {
    return this.links.customerView(user.sub, ref);
  }

  /** A second finance/admin approves a refund held above REFUND_APPROVAL_LIMIT_PAISE. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/payments/refunds/:id/approve')
  @HttpCode(200)
  approveRefund(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.approve(user, id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/payments/refunds/:id/reject')
  @HttpCode(204)
  async rejectRefund(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectRefundDto): Promise<void> {
    await this.refunds.reject(user, id, dto.reason);
  }

  /**
   * Development only (mock gateway): plays the customer paying a payment link, delivered as a signed webhook through the
   * same inbox as a real gateway, so the whole link flow can be exercised without Razorpay keys.
   */
  @Public()
  @Post('payments/dev/pay-link')
  @HttpCode(200)
  async payMockLink(@Body() dto: PayMockLinkDto) {
    if (!this.registry.has('mock') || this.cfg.NODE_ENV === 'production') throw new AppError('NOT_FOUND', 'Not available');
    const order = await this.prisma.paymentOrder.findUnique({ where: { id: dto.orderId } });
    if (!order || order.gateway !== 'mock' || !(order.meta as { link?: unknown } | null)?.link) throw new AppError('NOT_FOUND', 'Not available');
    const mock = this.registry.get('mock') as MockGateway;
    const applied = (order.meta as { wallet?: { appliedPaise?: number } }).wallet?.appliedPaise ?? 0;
    mock.remember(order.gatewayOrderId, order.amountPaise - applied, order.id);
    const { payment } = mock.simulatePayment(order.gatewayOrderId, dto.outcome ?? 'success');
    const delivery = mock.buildWebhook(payment.status === 'CAPTURED' ? 'payment.captured' : 'payment.failed', { payment });
    await this.webhooks.receive('mock', delivery.body, delivery.headers);
    return { gatewayPaymentId: payment.gatewayPaymentId, status: payment.status };
  }

  /** Public: which categories can be paid online, which are enquiry-only, and the advance/balance schedule. No secrets. */
  @Public()
  @Get('config/commerce')
  async commerce() {
    return commerceSettings(this.cfg);
  }

  /** Creates the gateway order for a booking. The amount is derived server-side. Requires an Idempotency-Key. */
  @ApiBearerAuth()
  @Post('payments/orders')
  @Idempotent()
  @RateLimit({ name: 'pay-order', limit: 15, windowSeconds: 60, by: ['user'] })
  createOrder(@CurrentUser() user: AuthUser, @Body() dto: CreateOrderDto) {
    return this.payments.createOrder(user.sub, dto);
  }

  /** K7: the session the Cashfree payment window needs for one of the customer's open orders. */
  @ApiBearerAuth()
  @Post('payments/cashfree/session')
  @HttpCode(200)
  @RateLimit({ name: 'pay-cashfree-session', limit: 30, windowSeconds: 60, by: ['user'] })
  cashfreeSession(@CurrentUser() user: AuthUser, @Body() dto: CashfreeSessionDto) {
    return this.payments.cashfreeSession(user.sub, dto.orderId);
  }

  /** K6: pay part or all of an open order from the wallet. Idempotent: applying twice debits once. */
  @ApiBearerAuth()
  @Post('checkout/:orderId/wallet')
  @HttpCode(200)
  @Idempotent({ required: false })
  @RateLimit({ name: 'pay-wallet', limit: 20, windowSeconds: 60, by: ['user'] })
  applyWallet(@CurrentUser() user: AuthUser, @Param('orderId', ParseUUIDPipe) orderId: string, @Body() dto: ApplyWalletDto) {
    return this.payments.applyWallet(user.sub, orderId, dto.amountPaise ?? 0);
  }

  /** Changes their mind: the wallet balance returns and the card is asked for the full amount. */
  @ApiBearerAuth()
  @Delete('checkout/:orderId/wallet')
  removeWallet(@CurrentUser() user: AuthUser, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.payments.removeWallet(user.sub, orderId);
  }

  /** How many Fly Points can go on this payment and what they are worth; `points` asks the value of that many. */
  @ApiBearerAuth()
  @Get('checkout/:orderId/fly-points')
  flyPointsRoom(@CurrentUser() user: AuthUser, @Param('orderId', ParseUUIDPipe) orderId: string, @Query('points') points?: string) {
    const n = points === undefined ? undefined : Number(points);
    return this.payments.flyPointsRoom(user.sub, orderId, n !== undefined && Number.isInteger(n) && n > 0 ? n : undefined);
  }

  /** Fly Points pay part of the customer's own open payment (up to the share set in settings). Taken off with DELETE .../wallet. */
  @ApiBearerAuth()
  @Post('checkout/:orderId/fly-points')
  @HttpCode(200)
  @RateLimit({ name: 'pay-points', limit: 20, windowSeconds: 60, by: ['user'] })
  applyFlyPoints(@CurrentUser() user: AuthUser, @Param('orderId', ParseUUIDPipe) orderId: string, @Body() dto: FlyPointsDto) {
    return this.payments.applyFlyPoints(user.sub, orderId, dto.points);
  }

  /** A consultant booking: Fly Points go on the payment link waiting for the customer, which is reissued for the rest. */
  @ApiBearerAuth()
  @Post('me/bookings/:ref/fly-points')
  @HttpCode(200)
  @RateLimit({ name: 'pay-points', limit: 20, windowSeconds: 60, by: ['user'] })
  linkFlyPoints(@CurrentUser() user: AuthUser, @Param('ref') ref: string, @Body() dto: FlyPointsDto) {
    return this.links.applyPoints(user.sub, ref, dto.points);
  }

  /** Checkout callback. Re-verified against the gateway; safe to call repeatedly. */
  @ApiBearerAuth()
  @Post('payments/verify')
  @HttpCode(200)
  @RateLimit({ name: 'pay-verify', limit: 30, windowSeconds: 60, by: ['user'] })
  verify(@CurrentUser() user: AuthUser, @Body() dto: VerifyPaymentDto) {
    return this.payments.verify(user.sub, dto);
  }

  @ApiBearerAuth()
  @Get('payments/orders/:id')
  order(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.getForUser(user.sub, id);
  }

  /** Development only: plays the customer paying at the mock gateway, so the browser flow can be exercised end to end. */
  @ApiBearerAuth()
  @Post('payments/dev/simulate')
  @HttpCode(200)
  async simulate(@CurrentUser() user: AuthUser, @Body() dto: SimulatePaymentDto) {
    if (!this.registry.has('mock')) throw new AppError('NOT_FOUND', 'Not available');
    const order = await this.prisma.paymentOrder.findFirst({ where: { id: dto.orderId, userId: user.sub } });
    if (!order || order.gateway !== 'mock') throw new AppError('NOT_FOUND', 'Not available');
    const { payment, signature } = (this.registry.get('mock') as MockGateway).simulatePayment(order.gatewayOrderId, dto.outcome ?? 'success');
    return { gatewayPaymentId: payment.gatewayPaymentId, signature, status: payment.status };
  }

  // -- gateway webhooks (signature-authenticated, not token-authenticated) -------------

  @Public()
  @ApiExcludeEndpoint()
  @Post('webhooks/razorpay')
  @HttpCode(200)
  razorpay(@Req() req: RawBodyRequest<Request>, @Headers() headers: Record<string, string>) {
    return this.webhooks.receive('razorpay', this.raw(req), headers);
  }

  @Public()
  @ApiExcludeEndpoint()
  @Post('webhooks/cashfree')
  @HttpCode(200)
  cashfree(@Req() req: RawBodyRequest<Request>, @Headers() headers: Record<string, string>) {
    return this.webhooks.receive('cashfree', this.raw(req), headers);
  }

  /** Development-only gateway. Disabled in production by the registry. */
  @Public()
  @ApiExcludeEndpoint()
  @Post('webhooks/mock')
  @HttpCode(200)
  mock(@Req() req: RawBodyRequest<Request>, @Headers() headers: Record<string, string>) {
    return this.webhooks.receive('mock', this.raw(req), headers);
  }

  // -- finance -----------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/payments/refunds')
  @Idempotent()
  adminRefund(@CurrentUser() user: AuthUser, @Body() dto: AdminRefundDto, @Headers('idempotency-key') key: string) {
    return this.refunds.adminRefund(user, { ...dto, idempotencyKey: key });
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE', 'OPS_MANAGER')
  @Get('admin/payments/orders')
  async orders(@Query('bookingId') bookingId?: string) {
    return this.prisma.paymentOrder.findMany({
      where: bookingId ? { bookingId } : undefined,
      include: { attempts: true, refunds: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/payments/settlements')
  settlements() {
    return this.prisma.settlement.findMany({ orderBy: { periodStart: 'desc' }, take: 60 });
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('admin/payments/reconcile')
  @HttpCode(200)
  reconcile(@CurrentUser() user: AuthUser, @Body() dto: ReconcileDto) {
    if (dto.csv !== undefined) return this.reconciliation.reconcileCsv(dto.gateway, dto.csv, user);
    if (!dto.day) throw new AppError('VALIDATION_FAILED', 'Give a day, or upload the settlement report');
    return this.reconciliation.reconcileDay(dto.gateway, dto.day, user);
  }

  /** K9: refund by booking reference. Needs an Idempotency-Key; the same key returns the refund already made. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Post('internal/refunds')
  @HttpCode(200)
  @Idempotent()
  internalRefund(@CurrentUser() user: AuthUser, @Body() dto: InternalRefundDto, @Headers('idempotency-key') key: string) {
    return this.refunds.requestForBookingRef({ ...dto, idempotencyKey: key, requestedBy: user.sub });
  }

  /** Which gateways are configured, live or test, and which takes new payments. For the finance checklist before going live. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/payments/gateways')
  gatewayStatus() {
    return this.registry.status();
  }

  /** K8: earlier reconciliation runs, newest first. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/payments/reconcile')
  reconciliations(@Query('gateway') gateway?: string) {
    return this.reconciliation.list(gateway);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/payments/reconcile/:id')
  reconciliation_(@Param('id', ParseUUIDPipe) id: string) {
    return this.reconciliation.detail(id);
  }

  /** The unmatched lines (and what is missing from the report) as a CSV file. */
  @ApiBearerAuth()
  @Roles('ADMIN', 'FINANCE')
  @Get('admin/payments/reconcile/:id/export')
  async exportReconciliation(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<string> {
    const { filename, body } = await this.reconciliation.exportCsv(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return body;
  }

  private raw(req: RawBodyRequest<Request>): Buffer {
    if (!req.rawBody) throw new BadRequestException('Raw body unavailable');
    return req.rawBody;
  }
}
