import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerAdmin, registerUser, type TestApp, startTestApp } from "../test/http.js";

type User = Awaited<ReturnType<typeof registerUser>>;
type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;

describe("cart and orders", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let admin: User;

  const product = (data: Partial<{ name: string; priceCents: number; isActive: boolean }> = {}) =>
    t.prisma.product.create({ data: { name: `Item ${randomUUID().slice(0, 6)}`, priceCents: 1250, ...data } });
  const add = (as: User, productId: string, quantity?: number) =>
    api("/cart/items", { as, body: quantity === undefined ? { productId } : { productId, quantity } });
  const cart = async (as: User) => (await body(await api("/cart", { as }))).data.cart as Json;
  const checkout = (as: User, payload?: unknown) => api("/orders", { as, method: "POST", body: payload });
  const shopper = () => registerUser(t.baseUrl, "Shopper");

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
    admin = await registerAdmin(t, "Orders Admin");
  });
  afterAll(() => t.close());

  describe("cart", () => {
    it.each([
      ["GET", "/cart"],
      ["POST", "/cart/items"],
      ["PATCH", `/cart/items/${randomUUID()}`],
      ["DELETE", `/cart/items/${randomUUID()}`],
      ["POST", "/orders"],
      ["GET", "/orders"],
      ["GET", `/orders/${randomUUID()}`],
    ])("%s %s → 401 without a session", async (method, path) => {
      expect((await api(path, { method, body: method === "POST" || method === "PATCH" ? {} : undefined })).status).toBe(401);
    });

    it("adds items, accumulates quantity and computes totals from current server prices", async () => {
      const user = await shopper();
      const pot = await product({ priceCents: 1999 });
      const soil = await product({ priceCents: 550 });
      expect((await add(user, pot.id)).status).toBe(200);
      await add(user, pot.id, 2);
      await add(user, soil.id, 4);

      const c = await cart(user);
      expect(c.items.map((i: Json) => [i.product.id, i.quantity, i.lineTotalCents])).toEqual([
        [pot.id, 3, 5997],
        [soil.id, 4, 2200],
      ]);
      expect(c).toMatchObject({ currency: "USD", itemCount: 7, subtotalCents: 8197, hasUnavailableItems: false });

      await t.prisma.product.update({ where: { id: pot.id }, data: { priceCents: 2000 } });
      expect((await cart(user)).subtotalCents).toBe(8200);
    });

    it.each([
      ["a client price", { priceCents: 1 }],
      ["a client total", { totalCents: 1 }],
      ["a zero quantity", { quantity: 0 }],
      ["a fractional quantity", { quantity: 1.5 }],
      ["a quantity over 99", { quantity: 100 }],
      ["a userId", { userId: randomUUID() }],
    ])("rejects %s with 422", async (_label, extra) => {
      const user = await shopper();
      const p = await product();
      expect((await api("/cart/items", { as: user, body: { productId: p.id, ...extra } })).status).toBe(422);
      expect(await t.prisma.cartItem.count({ where: { userId: user.id } })).toBe(0);
    });

    it("refuses missing and inactive products with 404", async () => {
      const user = await shopper();
      const hidden = await product({ isActive: false });
      expect((await add(user, hidden.id)).status).toBe(404);
      expect((await add(user, randomUUID())).status).toBe(404);
    });

    it("never lets a line exceed 99 units, even under concurrent adds", async () => {
      const user = await shopper();
      const p = await product();
      await add(user, p.id, 98);
      const refused = await add(user, p.id, 2);
      expect(refused.status).toBe(409);
      expect((await body(refused)).error.code).toBe("CART_QUANTITY_LIMIT");

      const other = await product();
      const results = await Promise.all(Array.from({ length: 10 }, () => add(user, other.id, 20)));
      expect(results.filter((r) => r.status === 200)).toHaveLength(4);
      expect(results.filter((r) => r.status === 409)).toHaveLength(6);
      expect((await t.prisma.cartItem.findUniqueOrThrow({ where: { userId_productId: { userId: user.id, productId: other.id } } })).quantity).toBe(80);
    });

    it("sets and removes lines, and isolates carts between users", async () => {
      const alice = await shopper();
      const bob = await shopper();
      const p = await product();
      await add(alice, p.id, 2);

      expect((await cart(bob)).items).toEqual([]);
      expect((await api(`/cart/items/${p.id}`, { as: bob, method: "PATCH", body: { quantity: 9 } })).status).toBe(404);
      expect((await api(`/cart/items/${p.id}`, { as: bob, method: "DELETE" })).status).toBe(200);
      expect((await cart(alice)).items[0].quantity).toBe(2);

      expect((await api(`/cart/items/${p.id}`, { as: alice, method: "PATCH", body: { quantity: 5 } })).status).toBe(200);
      expect((await api(`/cart/items/${p.id}`, { as: alice, method: "PATCH", body: { quantity: 0 } })).status).toBe(422);
      expect((await cart(alice)).items[0].quantity).toBe(5);
      expect((await api(`/cart/items/${p.id}`, { as: alice, method: "DELETE" })).status).toBe(200);
      expect((await cart(alice)).items).toEqual([]);
    });

    it("flags deactivated products and excludes them from the subtotal", async () => {
      const user = await shopper();
      const keep = await product({ priceCents: 1000 });
      const gone = await product({ priceCents: 3000 });
      await add(user, keep.id);
      await add(user, gone.id);
      await t.prisma.product.update({ where: { id: gone.id }, data: { isActive: false } });

      const c = await cart(user);
      expect(c.items.find((i: Json) => i.product.id === gone.id).available).toBe(false);
      expect(c).toMatchObject({ subtotalCents: 1000, itemCount: 1, hasUnavailableItems: true });
    });
  });

  describe("orders", () => {
    it("places an order from the cart with server totals and snapshots, and empties the cart", async () => {
      const user = await shopper();
      const pot = await product({ name: "Glazed Pot", priceCents: 2800 });
      const mist = await product({ name: "Mister", priceCents: 1850 });
      await add(user, pot.id, 2);
      await add(user, mist.id, 1);

      const response = await checkout(user);
      expect(response.status).toBe(201);
      const { order } = (await body(response)).data;
      expect(order).toMatchObject({ status: "PLACED", currency: "USD", totalCents: 7450, lineCount: 2 });
      expect(order.items).toEqual([
        { productId: pot.id, productName: "Glazed Pot", unitPriceCents: 2800, quantity: 2, lineTotalCents: 5600 },
        { productId: mist.id, productName: "Mister", unitPriceCents: 1850, quantity: 1, lineTotalCents: 1850 },
      ]);
      expect(JSON.stringify(order)).not.toMatch(/paid|payment/i);
      expect(await t.prisma.cartItem.count({ where: { userId: user.id } })).toBe(0);

      // Later catalogue edits never rewrite history.
      await t.prisma.product.update({ where: { id: pot.id }, data: { name: "Renamed", priceCents: 9999 } });
      const again = (await body(await api(`/orders/${order.id}`, { as: user }))).data.order;
      expect(again.items[0]).toMatchObject({ productName: "Glazed Pot", unitPriceCents: 2800 });
      expect(again.totalCents).toBe(7450);
    });

    it.each([
      ["a client total", { totalCents: 1 }],
      ["client items", { items: [{ productId: randomUUID(), quantity: 1, unitPriceCents: 1 }] }],
      ["a status", { status: "DELIVERED" }],
    ])("rejects %s at checkout with 422 and keeps the cart", async (_label, payload) => {
      const user = await shopper();
      const p = await product();
      await add(user, p.id);
      expect((await checkout(user, payload)).status).toBe(422);
      expect(await t.prisma.cartItem.count({ where: { userId: user.id } })).toBe(1);
      expect(await t.prisma.order.count({ where: { userId: user.id } })).toBe(0);
    });

    it("refuses an empty cart with 409 CART_EMPTY", async () => {
      const response = await checkout(await shopper());
      expect(response.status).toBe(409);
      expect((await body(response)).error.code).toBe("CART_EMPTY");
    });

    it("rolls back entirely when a product became unavailable", async () => {
      const user = await shopper();
      const ok = await product();
      const gone = await product();
      await add(user, ok.id, 2);
      await add(user, gone.id, 1);
      await t.prisma.product.update({ where: { id: gone.id }, data: { isActive: false } });

      const response = await checkout(user);
      expect(response.status).toBe(409);
      expect(await body(response)).toMatchObject({ error: { code: "PRODUCT_UNAVAILABLE", details: { productIds: [gone.id] } } });
      expect(await t.prisma.order.count({ where: { userId: user.id } })).toBe(0);
      expect(await t.prisma.cartItem.count({ where: { userId: user.id } })).toBe(2);
    });

    it("creates exactly one order when the same cart is checked out concurrently", async () => {
      const user = await shopper();
      const p = await product({ priceCents: 700 });
      await add(user, p.id, 3);
      const results = await Promise.all(Array.from({ length: 6 }, () => checkout(user)));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
      const orders = await t.prisma.order.findMany({ where: { userId: user.id }, include: { items: true } });
      expect(orders).toHaveLength(1);
      expect(orders[0]!.totalCents).toBe(2100);
    });

    it("keeps orders private to their buyer", async () => {
      const alice = await shopper();
      const bob = await shopper();
      const p = await product();
      await add(alice, p.id);
      const order = (await body(await checkout(alice))).data.order;

      expect((await api(`/orders/${order.id}`, { as: bob })).status).toBe(404);
      expect((await api("/orders/not-a-uuid", { as: bob })).status).toBe(404);
      expect((await body(await api("/orders", { as: bob }))).meta.total).toBe(0);
      const mine = await body(await api("/orders", { as: alice }));
      expect(mine.data.orders.map((o: Json) => o.id)).toEqual([order.id]);
      expect(mine.data.orders[0]).not.toHaveProperty("user");
      expect((await api(`/orders/${order.id}`, { as: alice, method: "DELETE" })).status).toBe(404);
    });

    it("blocks hard deletion of an ordered product (history preserved) but clears unordered cart lines", async () => {
      const user = await shopper();
      const ordered = await product();
      await add(user, ordered.id);
      await checkout(user);
      const refused = await api(`/admin/products/${ordered.id}`, { as: admin, method: "DELETE" });
      expect(refused.status).toBe(409);
      expect((await body(refused)).error.code).toBe("PRODUCT_IN_USE");

      const carted = await product();
      await add(user, carted.id);
      expect((await api(`/admin/products/${carted.id}`, { as: admin, method: "DELETE" })).status).toBe(204);
      expect((await cart(user)).items).toEqual([]);
    });

    it("enforces money invariants in the database", async () => {
      const user = await shopper();
      const p = await product();
      await expect(
        t.prisma.order.create({
          data: {
            userId: user.id,
            currency: "USD",
            totalCents: 100,
            items: { create: [{ productId: p.id, productName: "x", unitPriceCents: 100, quantity: 2, lineTotalCents: 100 }] },
          },
        }),
      ).rejects.toThrow();
      await expect(t.prisma.cartItem.create({ data: { userId: user.id, productId: p.id, quantity: 100 } })).rejects.toThrow();
    });
  });

  describe("admin order management", () => {
    const placeOrder = async () => {
      const user = await shopper();
      const p = await product();
      await add(user, p.id);
      return { user, order: (await body(await checkout(user))).data.order as Json };
    };
    const setStatus = (id: string, status: string, as: User = admin) =>
      api(`/admin/orders/${id}/status`, { as, method: "PATCH", body: { status } });

    it("forbids ordinary users from admin order routes (including the buyer)", async () => {
      const { user, order } = await placeOrder();
      expect((await api("/admin/orders", { as: user })).status).toBe(403);
      expect((await api(`/admin/orders/${order.id}`, { as: user })).status).toBe(403);
      expect((await setStatus(order.id, "CANCELLED", user)).status).toBe(403);
      expect((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PLACED");
    });

    it("lists and views any order with buyer details for admins, filtered by status and user", async () => {
      const { user, order } = await placeOrder();
      const detail = (await body(await api(`/admin/orders/${order.id}`, { as: admin }))).data.order;
      expect(detail.user).toEqual({ id: user.id, name: "Shopper", email: user.email });
      expect(detail.items).toHaveLength(1);

      const filtered = await body(await api(`/admin/orders?userId=${user.id}&status=PLACED`, { as: admin }));
      expect(filtered.data.orders.map((o: Json) => o.id)).toEqual([order.id]);
      expect((await body(await api(`/admin/orders?userId=${user.id}&status=SHIPPED`, { as: admin }))).meta.total).toBe(0);
      expect((await api("/admin/orders?status=PAID", { as: admin })).status).toBe(422);
    });

    it("follows the provisional lifecycle and lets the buyer track it", async () => {
      const { user, order } = await placeOrder();
      for (const status of ["PROCESSING", "SHIPPED", "DELIVERED"]) {
        const response = await setStatus(order.id, status);
        expect(response.status).toBe(200);
        expect((await body(response)).data.order.status).toBe(status);
      }
      expect((await body(await api(`/orders/${order.id}`, { as: user }))).data.order.status).toBe("DELIVERED");
    });

    it.each([
      ["PLACED", "SHIPPED"],
      ["PLACED", "DELIVERED"],
      ["PLACED", "PLACED"],
    ])("rejects %s → %s with 409", async (_from, to) => {
      const { order } = await placeOrder();
      const response = await setStatus(order.id, to);
      expect(response.status).toBe(409);
      expect((await body(response)).error.code).toBe("INVALID_STATUS_TRANSITION");
    });

    it("treats CANCELLED and DELIVERED as final and validates the status value", async () => {
      const { order } = await placeOrder();
      expect((await setStatus(order.id, "CANCELLED")).status).toBe(200);
      expect((await setStatus(order.id, "PROCESSING")).status).toBe(409);
      expect((await setStatus(order.id, "PAID")).status).toBe(422);
      expect((await setStatus(randomUUID(), "CANCELLED")).status).toBe(404);
    });

    it("applies only one of two concurrent conflicting status changes", async () => {
      const { order } = await placeOrder();
      const results = await Promise.all([setStatus(order.id, "PROCESSING"), setStatus(order.id, "CANCELLED")]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const final = (await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status;
      expect(["PROCESSING", "CANCELLED"]).toContain(final);
    });
  });
});
