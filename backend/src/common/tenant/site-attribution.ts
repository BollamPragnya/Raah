import { Global, Injectable, Module } from '@nestjs/common';
import type { Tx } from '../prisma/prisma.service';

/** The business whose website a request came through, as the API itself resolved it. */
export interface SiteOwner {
  tenantId: string;
  tenantType: string;
  hostname: string;
  /** Travel services the business offers (null = all). */
  services: string[] | null;
}

/** Everything about a storefront sale that is worked out before the booking is written (so it can be refused early). */
export interface AttributionPlan {
  owner: SiteOwner;
  serviceKey: string;
  rule: { ruleId: string | null; kind: 'PERCENT' | 'FIXED'; fixedPaise: number | null; basis: 'PARTNER_PRICE' | 'CUSTOMER_PRICE' | 'MARGIN'; eligiblePaise: number; settlementDelayDays: number | null };
  basePaise: number;
  sellingPaise: number;
  commissionBps: number;
  earnings: { markupPaise: number; commissionPaise: number; markupSharePaise: number; earningPaise: number; platformPaise: number };
}

/** Implemented by the tenants module. The booking module only knows this shape, so the modules stay independent. */
export interface SiteAttributor {
  /**
   * Who owns the website this request came through. null = AnytymFly Direct (no site claimed, or the claim was not
   * vouched for by the storefront's shared secret). Throws when a vouched-for site is not live.
   */
  resolve(host: string | undefined, secret: string | undefined): Promise<SiteOwner | null>;
  /** Checks the business may take this booking and works out the commercial numbers. */
  prepare(owner: SiteOwner, sale: { productTypes: string[]; totalPaise: number; tcsPaise: number }): Promise<AttributionPlan>;
  /** Writes the attribution, the business's customer record and its commission, in the booking's own transaction. */
  record(tx: Tx, plan: AttributionPlan, booking: { id: string; userId: string }, contact: { name?: string; phone?: string; email?: string }): Promise<void>;
}

@Injectable()
export class SiteAttributionRegistry {
  private attributor?: SiteAttributor;
  register(a: SiteAttributor): void {
    this.attributor = a;
  }
  /** Absent in processes that do not serve a storefront (worker): everything is then AnytymFly Direct. */
  get(): SiteAttributor | undefined {
    return this.attributor;
  }
}

@Global()
@Module({ providers: [SiteAttributionRegistry], exports: [SiteAttributionRegistry] })
export class SiteAttributionModule {}
