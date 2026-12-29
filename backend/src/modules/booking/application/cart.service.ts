import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { canPayOnline } from '../../../config/commerce';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { HashableItem } from '../../pricing';

export interface CartItemInput {
  productType: string;
  productId: string;
  departureId?: string;
  adults: number;
  children?: number;
  rooms?: number;
  checkIn?: string;
  checkOut?: string;
  offerRef?: string;
  options?: Record<string, unknown>;
}

const MAX_ITEMS = 20;

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** One active cart per customer, created on first use. */
  async getOrCreate(userId: string) {
    const existing = await this.prisma.cart.findFirst({ where: { userId, status: 'ACTIVE' }, include: { items: { orderBy: { createdAt: 'asc' } } } });
    if (existing) return existing;
    return this.prisma.cart.create({ data: { id: uuid7(), userId }, include: { items: true } });
  }

  async addItem(userId: string, input: CartItemInput) {
    // Enquiry-only categories (PAYMENT_ENABLED_CATEGORIES) are booked through a consultant, never paid online.
    if (!canPayOnline(this.cfg, input.productType)) throw new AppError('VALIDATION_FAILED', 'This is booked through our travel consultants: please request a call back');
    const cart = await this.getOrCreate(userId);
    if (cart.items.length >= MAX_ITEMS) throw new AppError('VALIDATION_FAILED', `A cart holds at most ${MAX_ITEMS} items`);
    // Same product on the same date/offer is a quantity change, not a second line.
    const dup = cart.items.find((i) => toHashable(i).offerRef === (input.offerRef ?? null) && i.productType === input.productType && i.productId === input.productId && i.departureId === (input.departureId ?? null) && cabinOf(toHashable(i).options) === cabinOf(input.options));
    await this.prisma.$transaction([
      dup
        ? this.prisma.cartItem.update({ where: { id: dup.id }, data: itemData(input) })
        : this.prisma.cartItem.create({ data: { id: uuid7(), cartId: cart.id, ...itemData(input) } }),
      this.prisma.cart.update({ where: { id: cart.id }, data: { lastActivityAt: new Date(), abandonedAt: null } }),
    ]);
    return this.view(userId);
  }

  async removeItem(userId: string, itemId: string) {
    const cart = await this.getOrCreate(userId);
    const item = cart.items.find((i) => i.id === itemId);
    if (!item) throw new AppError('NOT_FOUND', 'Cart item not found');
    await this.prisma.$transaction([
      this.prisma.cartItem.delete({ where: { id: itemId } }),
      this.prisma.cart.update({ where: { id: cart.id }, data: { lastActivityAt: new Date() } }),
    ]);
    return this.view(userId);
  }

  async clear(userId: string) {
    const cart = await this.getOrCreate(userId);
    await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    return this.view(userId);
  }

  async view(userId: string) {
    const cart = await this.getOrCreate(userId);
    const fresh = await this.prisma.cart.findUniqueOrThrow({ where: { id: cart.id }, include: { items: { orderBy: { createdAt: 'asc' } } } });
    return {
      id: fresh.id,
      status: fresh.status,
      items: fresh.items.map((i) => ({
        id: i.id,
        productType: i.productType,
        productId: i.productId,
        departureId: i.departureId,
        adults: i.adults,
        children: i.children,
        ...((i.config as Record<string, unknown> | null) ?? {}),
      })),
    };
  }

  /** The cart's items in the shape the quote hash was computed from. */
  async hashableItems(cartId: string): Promise<HashableItem[]> {
    const items = await this.prisma.cartItem.findMany({ where: { cartId } });
    return items.map(toHashable);
  }

  /** After checkout the cart is spent. */
  async markConverted(cartId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.cart.update({ where: { id: cartId }, data: { status: 'CONVERTED' } });
  }

  /**
   * Carts idle for an hour with something in them are "abandoned"; the event
   * drives recovery journeys (email / WhatsApp / push).
   */
  async markAbandoned(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - 3600_000);
    const carts = await this.prisma.cart.findMany({
      where: { status: 'ACTIVE', lastActivityAt: { lt: cutoff }, items: { some: {} } },
      take: 200,
    });
    for (const cart of carts) {
      await this.prisma.inTransaction(async (tx) => {
        const { count } = await tx.cart.updateMany({ where: { id: cart.id, status: 'ACTIVE' }, data: { status: 'ABANDONED', abandonedAt: now } });
        if (count === 1) {
          await this.outbox.publish(tx, {
            name: 'cart.abandoned',
            payload: { cartId: cart.id, userId: cart.userId },
            aggregateType: 'cart',
            aggregateId: cart.id,
          });
        }
      });
    }
    return carts.length;
  }
}

function itemData(input: CartItemInput) {
  const { adults, children, departureId, productType, productId, ...rest } = input;
  return {
    productType,
    productId,
    departureId: departureId ?? null,
    adults,
    children: children ?? 0,
    config: rest as Prisma.InputJsonValue,
  };
}

function toHashable(i: { productType: string; productId: string; departureId: string | null; adults: number; children: number; config: Prisma.JsonValue }): HashableItem {
  const c = (i.config ?? {}) as { checkIn?: string; checkOut?: string; rooms?: number; offerRef?: string; options?: Record<string, unknown> };
  return {
    productType: i.productType,
    productId: i.productId,
    departureId: i.departureId,
    checkIn: c.checkIn ?? null,
    checkOut: c.checkOut ?? null,
    adults: i.adults,
    children: i.children,
    rooms: c.rooms ?? null,
    offerRef: c.offerRef ?? null,
    options: c.options ?? null,
  };
}

/** The cabin on a cruise line; a different cabin is a different line, not a quantity change. */
const cabinOf = (o?: Record<string, unknown> | null): string | null => (typeof o?.cabinId === 'string' ? o.cabinId : null);
