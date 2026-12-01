import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { requireUuid, STORE_CURRENCY } from "../common/query.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** Provisional limits: 1–99 units per line (also a DB CHECK), at most 50 distinct products per cart. */
export const MAX_LINE_QUANTITY = 99;
export const MAX_CART_LINES = 50;

const quantity = z.number().int().min(1).max(MAX_LINE_QUANTITY);
export const addCartItemSchema = z.object({ productId: z.uuid(), quantity: quantity.default(1) }).strict();
export const updateCartItemSchema = z.object({ quantity }).strict();
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;

const PRODUCT_NOT_FOUND = "Product not found";

/**
 * The cart is the caller's CartItem rows; every query is scoped by the session user id. Prices and
 * totals are always computed here from current Product rows — the client never supplies them.
 */
@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string) {
    const lines = await this.prisma.cartItem.findMany({
      where: { userId },
      orderBy: [{ createdAt: "asc" }, { productId: "asc" }],
      select: {
        quantity: true,
        product: { select: { id: true, name: true, priceCents: true, isActive: true } },
      },
    });
    const items = lines.map(({ quantity, product: { isActive, ...product } }) => ({
      product,
      quantity,
      available: isActive,
      lineTotalCents: product.priceCents * quantity,
    }));
    const payable = items.filter((item) => item.available);
    return {
      items,
      currency: STORE_CURRENCY,
      itemCount: payable.reduce((sum, item) => sum + item.quantity, 0),
      subtotalCents: payable.reduce((sum, item) => sum + item.lineTotalCents, 0),
      hasUnavailableItems: payable.length !== items.length,
    };
  }

  /** Adds to the existing quantity atomically; refuses (409) instead of exceeding the line limit. */
  async add(userId: string, { productId, quantity }: AddCartItemInput) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, isActive: true }, select: { id: true } });
    if (!product) throw new NotFoundException(PRODUCT_NOT_FOUND);

    const inCart = await this.prisma.cartItem.findUnique({
      where: { userId_productId: { userId, productId } },
      select: { quantity: true },
    });
    // shortcut: soft limit (two concurrent first-adds can reach 51 lines); a per-user lock would make it exact.
    if (!inCart && (await this.prisma.cartItem.count({ where: { userId } })) >= MAX_CART_LINES) {
      throw new ConflictException({ code: "CART_FULL", message: `A cart holds at most ${MAX_CART_LINES} products` });
    }

    // Single statement, so two concurrent adds can never push a line past the limit.
    const rows = await this.prisma.$queryRaw<{ quantity: number }[]>`
      INSERT INTO "CartItem" ("userId", "productId", "quantity", "createdAt", "updatedAt")
      VALUES (${userId}::uuid, ${productId}::uuid, ${quantity}, now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC')
      ON CONFLICT ("userId", "productId") DO UPDATE
        SET "quantity" = "CartItem"."quantity" + EXCLUDED."quantity", "updatedAt" = now() AT TIME ZONE 'UTC'
        WHERE "CartItem"."quantity" + EXCLUDED."quantity" <= ${MAX_LINE_QUANTITY}
      RETURNING "quantity"`;
    if (rows.length === 0) {
      throw new ConflictException({
        code: "CART_QUANTITY_LIMIT",
        message: `A cart line holds at most ${MAX_LINE_QUANTITY} units`,
      });
    }
    return this.get(userId);
  }

  async setQuantity(userId: string, productId: string, quantity: number) {
    const { count } = await this.prisma.cartItem.updateMany({
      where: { userId, productId: requireUuid(productId, "Cart item not found") },
      data: { quantity },
    });
    if (count === 0) throw new NotFoundException("Cart item not found");
    return this.get(userId);
  }

  /** Idempotent: removing a product that is not in the cart still succeeds. */
  async remove(userId: string, productId: string) {
    await this.prisma.cartItem.deleteMany({ where: { userId, productId: requireUuid(productId, "Cart item not found") } });
    return this.get(userId);
  }
}
