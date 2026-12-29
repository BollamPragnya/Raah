import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { ResilientCaller } from '../../../common/resilience/resilient-caller';
import { GatewayError, GatewayName, PaymentGateway } from '../domain/gateway';
import { AccountGateway } from './account.gateway';
import { CashfreeGateway } from './cashfree.gateway';
import { MockGateway } from './mock.gateway';
import { RazorpayGateway } from './razorpay.gateway';

/** Builds the configured gateways; credentials missing => that gateway is simply not available. */
@Injectable()
export class GatewayRegistry implements OnModuleDestroy {
  private readonly gateways = new Map<GatewayName, PaymentGateway>();
  private readonly callers = new Map<GatewayName, ResilientCaller>();

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    if (cfg.RAZORPAY_KEY_ID && cfg.RAZORPAY_KEY_SECRET) {
      this.gateways.set('razorpay', new RazorpayGateway(cfg.RAZORPAY_KEY_ID.trim(), cfg.RAZORPAY_KEY_SECRET.trim(), (cfg.RAZORPAY_WEBHOOK_SECRET || cfg.RAZORPAY_KEY_SECRET).trim()));
    }
    if (cfg.CASHFREE_APP_ID && cfg.CASHFREE_SECRET_KEY) {
      this.gateways.set('cashfree', new CashfreeGateway(cfg.CASHFREE_APP_ID, cfg.CASHFREE_SECRET_KEY, cfg.CASHFREE_ENV));
    }
    // Settles bookings against a company credit line; never offered at checkout (see creationOrder).
    this.gateways.set('account', new AccountGateway());
    if (!cfg.isProduction) this.gateways.set('mock', new MockGateway(cfg.MOCK_GATEWAY_SECRET));
  }

  get(name: string): PaymentGateway {
    const g = this.gateways.get(name as GatewayName);
    if (!g) throw new AppError('NOT_FOUND', `Payment gateway "${name}" is not configured`);
    return g;
  }

  has(name: string): boolean {
    return this.gateways.has(name as GatewayName);
  }

  all(): PaymentGateway[] {
    return [...this.gateways.values()];
  }

  /** A snapshot for the finance screen: what is configured, in which mode, and which one takes new payments. */
  status(): Array<{ name: string; mode: string; primary: boolean; secondary: boolean; webhookSecret: 'own' | 'shared-with-api-secret' | 'n/a'; internationalPayments: 'unknown' | 'n/a' }> {
    const cfg = this.cfg;
    const mode = (name: GatewayName): string => {
      if (name === 'razorpay') return cfg.RAZORPAY_KEY_ID?.startsWith('rzp_live_') ? 'live' : 'test';
      if (name === 'cashfree') return cfg.CASHFREE_ENV === 'production' ? 'live' : 'test';
      return name === 'mock' ? 'mock' : 'internal';
    };
    return [...this.gateways.keys()]
      .filter((n) => n === 'razorpay' || n === 'cashfree' || n === 'mock')
      .map((name) => ({
        name,
        mode: mode(name),
        primary: cfg.PAYMENT_PRIMARY_GATEWAY === name,
        secondary: cfg.PAYMENT_SECONDARY_GATEWAY === name,
        webhookSecret: name === 'razorpay' ? (cfg.RAZORPAY_WEBHOOK_SECRET && cfg.RAZORPAY_WEBHOOK_SECRET !== cfg.RAZORPAY_KEY_SECRET ? 'own' : 'shared-with-api-secret') : name === 'cashfree' ? 'own' : 'n/a',
        internationalPayments: name === 'mock' ? 'n/a' : 'unknown',
      }));
  }

  /** Primary first, then the secondary (if configured and different): the order create-order failover tries. */
  creationOrder(): PaymentGateway[] {
    const order: GatewayName[] = [this.cfg.PAYMENT_PRIMARY_GATEWAY];
    if (this.cfg.PAYMENT_SECONDARY_GATEWAY !== 'none' && this.cfg.PAYMENT_SECONDARY_GATEWAY !== this.cfg.PAYMENT_PRIMARY_GATEWAY) {
      order.push(this.cfg.PAYMENT_SECONDARY_GATEWAY);
    }
    const available = order.filter((n) => this.gateways.has(n)).map((n) => this.gateways.get(n)!);
    if (available.length === 0) throw new AppError('SERVICE_UNAVAILABLE', 'No payment gateway is configured');
    return available;
  }

  // Keep legacy gateways registered for refunds, verification and reconciliation.
  customerGateways(): PaymentGateway[] {
    return this.creationOrder().filter(gateway => gateway.name !== 'razorpay');
  }

  /** Per-gateway timeout + retry (transient errors only) + circuit breaker. */
  call<T>(name: GatewayName, fn: (gw: PaymentGateway, signal: AbortSignal) => Promise<T>): Promise<T> {
    let caller = this.callers.get(name);
    if (!caller) {
      caller = new ResilientCaller(`payments:${name}`, { timeoutMs: 15_000, retries: 2, maxConcurrent: 50, maxQueued: 100 });
      this.callers.set(name, caller);
    }
    const gw = this.get(name);
    return caller.call((signal) => fn(gw, signal), { isRetryable: (e) => !(e instanceof GatewayError) || e.retryable });
  }

  onModuleDestroy(): void {
    for (const c of this.callers.values()) c.shutdown();
  }
}
