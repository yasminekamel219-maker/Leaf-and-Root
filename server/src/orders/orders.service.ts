import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { type PaginationQuery, requireUuid, STORE_CURRENCY } from "../common/query.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { type AdminListOrdersQuery, canTransition, type OrderStatusValue } from "./order-status.js";

const itemSelect = {
  productId: true,
  productName: true,
  unitPriceCents: true,
  quantity: true,
  lineTotalCents: true,
} as const;
const summarySelect = {
  id: true,
  status: true,
  currency: true,
  totalCents: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { items: true } },
} as const;
const detailSelect = { ...summarySelect, items: { select: itemSelect, orderBy: { productName: "asc" } } } as const;
const buyer = { select: { id: true, name: true, email: true } } as const;

type Summary = Prisma.OrderGetPayload<{ select: typeof summarySelect }>;
const toOrder = <T extends Summary>({ _count, ...order }: T) => ({ ...order, lineCount: _count.items });

/** Int column ceiling. Larger orders are refused rather than silently overflowing. */
const MAX_ORDER_TOTAL_CENTS = 2_000_000_000;
const NOT_FOUND = "Order not found";

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Creates an order from the caller's cart in one transaction. `DELETE … RETURNING` claims the cart
   * rows under row locks, so a concurrent checkout of the same cart finds it empty (409) instead of
   * creating a duplicate order. Any failure rolls the cart back unchanged.
   */
  async checkout(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const lines = await tx.$queryRaw<{ productId: string; quantity: number }[]>`
        DELETE FROM "CartItem" WHERE "userId" = ${userId}::uuid RETURNING "productId", "quantity"`;
      if (lines.length === 0) throw new ConflictException({ code: "CART_EMPTY", message: "Your cart is empty" });

      // FOR SHARE: an admin deactivation or price change waits for this checkout (or wins before it),
      // so an order never snapshots a product state that was already replaced.
      const products = await tx.$queryRaw<{ id: string; name: string; priceCents: number; isActive: boolean }[]>`
        SELECT "id", "name", "priceCents", "isActive" FROM "Product"
        WHERE "id" = ANY(${lines.map((line) => line.productId)}::uuid[]) FOR SHARE`;
      const byId = new Map(products.map((product) => [product.id, product]));
      const unavailable = lines.filter((line) => !byId.get(line.productId)?.isActive).map((line) => line.productId);
      if (unavailable.length > 0) {
        throw new ConflictException({
          code: "PRODUCT_UNAVAILABLE",
          message: "Some products in your cart are no longer available; remove them and try again",
          details: { productIds: unavailable },
        });
      }

      const items = lines.map(({ productId, quantity }) => {
        const product = byId.get(productId)!;
        return {
          productId,
          productName: product.name,
          unitPriceCents: product.priceCents,
          quantity,
          lineTotalCents: product.priceCents * quantity,
        };
      });
      const totalCents = items.reduce((sum, item) => sum + item.lineTotalCents, 0);
      if (totalCents > MAX_ORDER_TOTAL_CENTS) {
        throw new UnprocessableEntityException({ code: "ORDER_TOO_LARGE", message: "Order total exceeds the supported maximum" });
      }

      const order = await tx.order.create({
        data: { userId, currency: STORE_CURRENCY, totalCents, items: { create: items } },
        select: detailSelect,
      });
      await this.notifications.orderPlaced(tx, { id: order.id, userId });
      return toOrder(order);
    });
  }

  async listOwn(userId: string, { limit, offset }: PaginationQuery) {
    return this.list({ userId }, limit, offset, false);
  }

  async getOwn(userId: string, id: string) {
    const order = await this.prisma.order.findFirst({ where: { id: requireUuid(id, NOT_FOUND), userId }, select: detailSelect });
    if (!order) throw new NotFoundException(NOT_FOUND);
    return toOrder(order);
  }

  async listAll({ limit, offset, status, userId }: AdminListOrdersQuery) {
    return this.list({ status, userId }, limit, offset, true);
  }

  async getAny(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: requireUuid(id, NOT_FOUND) },
      select: { ...detailSelect, user: buyer },
    });
    if (!order) throw new NotFoundException(NOT_FOUND);
    return toOrder(order);
  }

  /**
   * Admin status change under the provisional transition table. The update is conditional on the
   * status the decision was based on, so two concurrent changes cannot both apply.
   */
  async updateStatus(actorId: string, id: string, to: OrderStatusValue) {
    const current = await this.getAny(id);
    if (!canTransition(current.status, to)) {
      throw new ConflictException({
        code: "INVALID_STATUS_TRANSITION",
        message: `Cannot change an order from ${current.status} to ${to}`,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({ where: { id: current.id, status: current.status }, data: { status: to } });
      if (count === 0) {
        throw new ConflictException({ code: "STATUS_CHANGED", message: "The order changed meanwhile; reload and retry" });
      }
      await this.notifications.orderStatusChanged(tx, { id: current.id, userId: current.user.id, status: to });
      await this.audit.record(tx, {
        actorId,
        action: "order.status_change",
        entityType: "Order",
        entityId: current.id,
        metadata: { from: current.status, to },
      });
    });
    return this.getAny(id);
  }

  private async list(where: Prisma.OrderWhereInput, limit: number, offset: number, withBuyer: boolean) {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: withBuyer ? { ...summarySelect, user: buyer } : summarySelect,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { orders: rows.map(toOrder), meta: { total, limit, offset } };
  }
}
