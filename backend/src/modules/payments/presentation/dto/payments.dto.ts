import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateOrderDto {
  @IsUUID() bookingId!: string;
  @IsOptional() @IsIn(['FULL', 'TOKEN']) plan?: 'FULL' | 'TOKEN';
  /** Currency to charge in; defaults to the booking's (INR). Must be enabled and have a fresh FX rate. */
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{3}$/) currency?: string;
}

export class VerifyPaymentDto {
  @IsUUID() orderId!: string;
  /** Required for Razorpay; Cashfree is verified by looking the order's payments up on the server. */
  @IsOptional() @IsString() @MaxLength(200) gatewayPaymentId?: string;
  /** Razorpay checkout signature; other gateways are verified server-side. */
  @IsOptional() @IsString() @MaxLength(500) signature?: string;
}

export class CashfreeSessionDto {
  @IsUUID() orderId!: string;
}

export class FlyPointsDto {
  @IsInt() @Min(1) @Max(10_000_000) points!: number;
}

export class ApplyWalletDto {
  /** How much wallet balance to use, in paise. 0 or missing = as much as possible. */
  @IsOptional() @IsInt() @Min(0) amountPaise?: number;
}

export class AdminRefundDto {
  @IsUUID() bookingId!: string;
  @IsInt() @Min(1) amountPaise!: number;
  @IsString() @MaxLength(500) reason!: string;
}

export class InternalRefundDto {
  @IsString() @Matches(/^AF-[A-Z0-9-]+$/) bookingRef!: string;
  @IsInt() @Min(1) amountPaise!: number;
  @IsString() @MaxLength(500) reason!: string;
}

export class ReconcileDto {
  @IsString() @MaxLength(20) gateway!: string;
  /** Ask the gateway for this day's report (YYYY-MM-DD)... */
  @IsOptional() @IsString() @MaxLength(10) day?: string;
  /** ...or send the settlement report CSV downloaded from its dashboard. */
  @IsOptional() @IsString() @MaxLength(4_500_000) csv?: string;
}

export class SimulatePaymentDto {
  @IsUUID() orderId!: string;
  @IsOptional() @IsIn(['success', 'failure']) outcome?: 'success' | 'failure';
}

export class SendPaymentLinkDto {
  /** ADVANCE to confirm, BALANCE before travel, FULL when the trip is close or paid at once. */
  @IsIn(['ADVANCE', 'BALANCE', 'FULL']) kind!: 'ADVANCE' | 'BALANCE' | 'FULL';
}

export class RejectRefundDto {
  @IsString() @MaxLength(500) reason!: string;
}

export class PayMockLinkDto {
  @IsUUID() orderId!: string;
  @IsOptional() @IsIn(['success', 'failure']) outcome?: 'success' | 'failure';
}
