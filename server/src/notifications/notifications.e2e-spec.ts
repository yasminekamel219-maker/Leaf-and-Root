import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerAdmin, registerUser, type TestApp, startTestApp } from "../test/http.js";
import { NotificationsService } from "./notifications.service.js";

type User = Awaited<ReturnType<typeof registerUser>>;
type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;

describe("notifications", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let admin: User;

  const list = async (as: User, query = "") => body(await api(`/notifications${query}`, { as }));
  const placeOrder = async (as: User) => {
    const product = await t.prisma.product.create({ data: { name: "Fern", priceCents: 900 } });
    await api("/cart/items", { as, body: { productId: product.id } });
    const response = await api("/orders", { as, method: "POST" });
    return { response, product, order: response.status === 201 ? ((await body(response)).data.order as Json) : undefined };
  };

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
    admin = await registerAdmin(t, "Notify Admin");
  });
  afterAll(() => t.close());

  it.each([
    ["GET", "/notifications"],
    ["PATCH", `/notifications/${randomUUID()}/read`],
    ["POST", "/notifications/read-all"],
  ])("%s %s → 401 without a session", async (method, path) => {
    expect((await api(path, { method })).status).toBe(401);
  });

  it("starts empty: no fabricated or historical notifications", async () => {
    const user = await registerUser(t.baseUrl);
    expect(await list(user)).toEqual({ data: { notifications: [] }, meta: { total: 0, limit: 20, offset: 0, unreadCount: 0 } });
  });

  it("notifies the buyer when an order is placed and on each status change, newest first", async () => {
    const user = await registerUser(t.baseUrl);
    const { order } = await placeOrder(user);
    await api(`/admin/orders/${order!.id}/status`, { as: admin, method: "PATCH", body: { status: "PROCESSING" } });
    await api(`/admin/orders/${order!.id}/status`, { as: admin, method: "PATCH", body: { status: "SHIPPED" } });

    const { data, meta } = await list(user);
    expect(meta).toMatchObject({ total: 3, unreadCount: 3 });
    expect(data.notifications.map((n: Json) => [n.type, n.body])).toEqual([
      ["ORDER_STATUS_CHANGED", "Your order is now SHIPPED."],
      ["ORDER_STATUS_CHANGED", "Your order is now PROCESSING."],
      ["ORDER_PLACED", "We received your order. No payment has been taken."],
    ]);
    expect(data.notifications.every((n: Json) => n.orderId === order!.id && n.readAt === null)).toBe(true);
    expect(JSON.stringify(data)).not.toContain("userId");
  });

  it("creates no notification when the event itself fails (same transaction)", async () => {
    const user = await registerUser(t.baseUrl);
    const product = await t.prisma.product.create({ data: { name: "Gone", priceCents: 100 } });
    await api("/cart/items", { as: user, body: { productId: product.id } });
    await t.prisma.product.update({ where: { id: product.id }, data: { isActive: false } });
    expect((await api("/orders", { as: user, method: "POST" })).status).toBe(409);
    expect((await api("/orders", { as: await registerUser(t.baseUrl), method: "POST" })).status).toBe(409);
    expect(await t.prisma.notification.count({ where: { userId: user.id } })).toBe(0);

    // The failed checkout rolled back, so the unavailable line is still in the cart: remove it first.
    expect((await api(`/cart/items/${product.id}`, { as: user, method: "DELETE" })).status).toBe(200);
    const { order } = await placeOrder(user);
    expect((await api(`/admin/orders/${order!.id}/status`, { as: admin, method: "PATCH", body: { status: "DELIVERED" } })).status).toBe(409);
    expect(await t.prisma.notification.count({ where: { userId: user.id } })).toBe(1);
  });

  it("notifies a post author about other users' comments only", async () => {
    const author = await registerUser(t.baseUrl, "Post Author");
    const commenter = await registerUser(t.baseUrl, "Kind Commenter");
    const post = (await body(await api("/community/posts", { as: author, body: { content: "Help my fern" } }))).data.post;

    await api(`/community/posts/${post.id}/comments`, { as: author, body: { content: "Context: north window" } });
    await api(`/community/posts/${post.id}/comments`, { as: commenter, body: { content: "Mist it daily" } });

    const { data } = await list(author);
    expect(data.notifications).toHaveLength(1);
    expect(data.notifications[0]).toMatchObject({
      type: "POST_COMMENTED",
      body: "Kind Commenter commented on your post.",
      postId: post.id,
      orderId: null,
    });
    expect(JSON.stringify(data)).not.toContain(commenter.email);
    expect((await list(commenter)).meta.total).toBe(0);
  });

  it("keeps notifications private, marks read idempotently and filters unread", async () => {
    const alice = await registerUser(t.baseUrl);
    const bob = await registerUser(t.baseUrl);
    await placeOrder(alice);
    await placeOrder(alice);
    const [first, second] = (await list(alice)).data.notifications;

    expect((await api(`/notifications/${first.id}/read`, { as: bob, method: "PATCH" })).status).toBe(404);
    expect((await api("/notifications/not-a-uuid/read", { as: bob, method: "PATCH" })).status).toBe(404);
    expect((await list(bob)).meta.total).toBe(0);
    expect((await t.prisma.notification.findUniqueOrThrow({ where: { id: first.id } })).readAt).toBeNull();

    const read = await body(await api(`/notifications/${first.id}/read`, { as: alice, method: "PATCH" }));
    expect(read.data.notification.readAt).not.toBeNull();
    const again = await body(await api(`/notifications/${first.id}/read`, { as: alice, method: "PATCH" }));
    expect(again.data.notification.readAt).toBe(read.data.notification.readAt);

    const unread = await list(alice, "?unread=true");
    expect(unread.data.notifications.map((n: Json) => n.id)).toEqual([second.id]);
    expect(unread.meta).toMatchObject({ total: 1, unreadCount: 1 });

    // read-all only touches the caller's notifications.
    await placeOrder(bob);
    expect((await body(await api("/notifications/read-all", { as: alice, method: "POST" }))).data).toEqual({ updated: 1 });
    expect((await list(alice)).meta.unreadCount).toBe(0);
    expect((await list(bob)).meta.unreadCount).toBe(1);
  });

  it("rejects invalid list queries", async () => {
    const user = await registerUser(t.baseUrl);
    for (const query of ["?unread=false", "?limit=500", "?userId=x"]) {
      expect((await api(`/notifications${query}`, { as: user })).status).toBe(422);
    }
  });

  it("deduplicates a replayed event", async () => {
    const user = await registerUser(t.baseUrl);
    const { order } = await placeOrder(user);
    const service = t.app.get(NotificationsService);
    await t.prisma.$transaction((tx) => service.orderPlaced(tx, { id: order!.id, userId: user.id }));
    await t.prisma.$transaction((tx) => service.orderStatusChanged(tx, { id: order!.id, userId: user.id, status: "PROCESSING" }));
    await t.prisma.$transaction((tx) => service.orderStatusChanged(tx, { id: order!.id, userId: user.id, status: "PROCESSING" }));
    expect(await t.prisma.notification.count({ where: { orderId: order!.id } })).toBe(2);
  });
});
