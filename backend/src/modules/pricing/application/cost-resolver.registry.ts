import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';

/** One line of a quote request, as sent by the client. */
export interface QuoteItemRequest {
  productType: string; // PACKAGE | EXPERIENCE | ROOM_TYPE | FLIGHT | HOTEL
  productId: string;
  departureId?: string;
  /** Stay dates (ROOM_TYPE / HOTEL). */
  checkIn?: string;
  checkOut?: string;
  adults: number;
  children?: number;
  rooms?: number;
  /** Supplier offer reference (FLIGHT / HOTEL) returned by search. */
  offerRef?: string;
  options?: Record<string, unknown>;
}

export interface ResolveContext {
  /** Passport of the request: who is asking and for how long the trip is (add-ons price off it). */
  userId?: string;
  tripDays?: number;
  travellers?: number;
  /** Total base cost of the non-add-on items in the quote (insurance is priced off it). */
  tripValuePaise?: number;
  /** True when any priced item leaves India. */
  international?: boolean;
}

export interface ResolvedCost {
  productType: string;
  productId: string;
  title: string;
  costPaise: number;
  currency: string;
  destinationId?: string;
  isInternational: boolean;
  perNightPaise?: number;
  departureId?: string;
  /** Product type whose markup/tax rules apply, when it differs from productType (e.g. CUSTOM_PACKAGE prices as PACKAGE). */
  pricingType?: string;
  /** Anything the booking needs later (supplier offer, room plan ...). */
  meta?: Record<string, unknown>;
}

export interface CostResolver {
  readonly productTypes: readonly string[];
  resolve(item: QuoteItemRequest, ctx: ResolveContext): Promise<ResolvedCost>;
}

/**
 * Pricing knows nothing about suppliers or add-ons: those modules register a
 * resolver for their product types when they boot. Keeps the dependency
 * direction free of cycles.
 */
@Injectable()
export class CostResolverRegistry {
  private readonly byType = new Map<string, CostResolver>();

  register(resolver: CostResolver): void {
    for (const t of resolver.productTypes) {
      if (this.byType.has(t)) throw new Error(`A cost resolver for ${t} is already registered`);
      this.byType.set(t, resolver);
    }
  }

  resolverFor(productType: string): CostResolver {
    const r = this.byType.get(productType);
    if (!r) throw new AppError('VALIDATION_FAILED', `Unsupported product type ${productType}`);
    return r;
  }

  supportedTypes(): string[] {
    return [...this.byType.keys()];
  }
}
