import { z } from "zod";
import { paginationShape } from "../common/query.js";

export const ORDER_STATUSES = ["PLACED", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"] as const;
export type OrderStatusValue = (typeof ORDER_STATUSES)[number];

/**
 * PROVISIONAL transition table (decision OR-1 is open). Forward-only, so each status is reached at
 * most once per order; DELIVERED and CANCELLED are final. No status implies payment.
 */
export const ORDER_TRANSITIONS: Record<OrderStatusValue, readonly OrderStatusValue[]> = {
  PLACED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const canTransition = (from: OrderStatusValue, to: OrderStatusValue) => ORDER_TRANSITIONS[from].includes(to);

/** Checkout accepts no client input at all: items, prices and totals come from the cart and catalogue. */
export const createOrderSchema = z.object({}).strict();
export const updateOrderStatusSchema = z.object({ status: z.enum(ORDER_STATUSES) }).strict();
export const listOrdersQuerySchema = z.object(paginationShape).strict();
export const adminListOrdersQuerySchema = z
  .object({ ...paginationShape, status: z.enum(ORDER_STATUSES).optional(), userId: z.uuid().optional() })
  .strict();

export type AdminListOrdersQuery = z.infer<typeof adminListOrdersQuerySchema>;
