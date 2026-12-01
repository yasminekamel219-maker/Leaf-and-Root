import { describe, expect, it } from "vitest";
import { canTransition, createOrderSchema, ORDER_STATUSES, ORDER_TRANSITIONS } from "./order-status.js";

describe("provisional order lifecycle", () => {
  it("allows only the documented forward transitions", () => {
    const allowed = ORDER_STATUSES.flatMap((from) => ORDER_STATUSES.filter((to) => canTransition(from, to)).map((to) => `${from}>${to}`));
    expect(allowed.sort()).toEqual(
      ["PLACED>PROCESSING", "PLACED>CANCELLED", "PROCESSING>SHIPPED", "PROCESSING>CANCELLED", "SHIPPED>DELIVERED"].sort(),
    );
  });

  it("has final states and never returns to an earlier state", () => {
    expect(ORDER_TRANSITIONS.DELIVERED).toEqual([]);
    expect(ORDER_TRANSITIONS.CANCELLED).toEqual([]);
    for (const from of ORDER_STATUSES) expect(canTransition(from, from)).toBe(false);
    expect(canTransition("SHIPPED", "PLACED")).toBe(false);
    expect(canTransition("SHIPPED", "CANCELLED")).toBe(false);
  });

  it("accepts no client input at checkout", () => {
    expect(createOrderSchema.safeParse({}).success).toBe(true);
    expect(createOrderSchema.safeParse({ totalCents: 1 }).success).toBe(false);
  });
});
