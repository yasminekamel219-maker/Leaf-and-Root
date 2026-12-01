import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerAdmin, registerUser, type TestApp, startTestApp } from "../test/http.js";

type User = Awaited<ReturnType<typeof registerUser>>;
type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;

describe("admin audit trail", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let admin: User;
  let alice: User;

  const logsFor = async (entityId: string) =>
    (await body(await api(`/admin/audit-logs?entityId=${entityId}`, { as: admin }))).data.logs as Json[];

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
    admin = await registerAdmin(t, "Audit Admin");
    alice = await registerUser(t.baseUrl, "Alice Audited");
  });
  afterAll(() => t.close());

  it("is admin-only and read-only", async () => {
    expect((await api("/admin/audit-logs")).status).toBe(401);
    expect((await api("/admin/audit-logs", { as: alice })).status).toBe(403);
    expect((await api("/admin/audit-logs", { as: admin })).status).toBe(200);
    expect((await api(`/admin/audit-logs/${randomUUID()}`, { as: admin, method: "DELETE" })).status).toBe(404);
    expect((await api(`/admin/audit-logs/${randomUUID()}`, { as: admin, method: "PATCH", body: {} })).status).toBe(404);
    expect((await api("/admin/audit-logs?limit=500", { as: admin })).status).toBe(422);
  });

  it("records product create, update and delete with actor, target and the changed fields", async () => {
    const created = (await body(await api("/admin/products", { as: admin, body: { name: "Audit Pot", priceCents: 1500 } })))
      .data.product;
    await api(`/admin/products/${created.id}`, { as: admin, method: "PATCH", body: { priceCents: 1800 } });
    await api(`/admin/products/${created.id}`, { as: admin, method: "DELETE" });

    const logs = await logsFor(created.id);
    expect(logs.map((l) => l.action)).toEqual(["product.delete", "product.update", "product.create"]);
    expect(logs[1]).toMatchObject({
      entityType: "Product",
      entityId: created.id,
      actor: { id: admin.id, name: "Audit Admin" },
      metadata: { changes: { priceCents: 1800 } },
    });
    expect(logs[0]!.metadata).toEqual({ name: "Audit Pot" });
    expect(logs[0]!.actor).not.toHaveProperty("email");
  });

  it("records nothing when the change itself fails", async () => {
    const category = (await body(await api("/admin/categories", { as: admin, body: { name: `Used ${randomUUID()}` } }))).data.category;
    await api("/admin/products", { as: admin, body: { name: "Keeps category busy", priceCents: 100, categoryId: category.id } });
    expect((await api(`/admin/categories/${category.id}`, { as: admin, method: "DELETE" })).status).toBe(409);
    expect((await logsFor(category.id)).map((l) => l.action)).toEqual(["category.create"]);

    // A rejected (403) attempt by a non-admin is never written either.
    expect((await api(`/admin/categories/${category.id}`, { as: alice, method: "PATCH", body: { name: "x" } })).status).toBe(403);
    expect(await t.prisma.auditLog.count({ where: { actorId: alice.id } })).toBe(0);
  });

  it("records order status changes with from/to, and blog updates by field name only", async () => {
    const product = await t.prisma.product.create({ data: { name: "Audited Fern", priceCents: 900 } });
    await api("/cart/items", { as: alice, body: { productId: product.id } });
    const order = (await body(await api("/orders", { as: alice, method: "POST" }))).data.order;
    await api(`/admin/orders/${order.id}/status`, { as: admin, method: "PATCH", body: { status: "PROCESSING" } });
    expect((await logsFor(order.id))[0]).toMatchObject({
      action: "order.status_change",
      metadata: { from: "PLACED", to: "PROCESSING" },
    });

    const post = (await body(
      await api("/admin/blogs", { as: admin, body: { slug: `audit-${randomUUID().slice(0, 8)}`, title: "T", content: "secret draft body" } }),
    )).data.post;
    await api(`/admin/blogs/${post.id}`, { as: admin, method: "PATCH", body: { content: "new body text", status: "PUBLISHED" } });
    const blogLogs = await logsFor(post.id);
    expect(blogLogs[0]).toMatchObject({
      action: "blog.update",
      metadata: { fields: ["content", "status"], statusFrom: "DRAFT", statusTo: "PUBLISHED" },
    });
    expect(JSON.stringify(blogLogs)).not.toContain("body text");
  });

  it("filters by action and actor and never stores credentials", async () => {
    const filtered = await body(await api(`/admin/audit-logs?action=product.create&actorId=${admin.id}`, { as: admin }));
    expect(filtered.data.logs.every((l: Json) => l.action === "product.create" && l.actor.id === admin.id)).toBe(true);
    const all = await t.prisma.auditLog.findMany();
    expect(JSON.stringify(all)).not.toMatch(/password|scrypt\$|token/i);
  });

  it("is append-only in the database itself", async () => {
    const row = await t.prisma.auditLog.findFirstOrThrow();
    await expect(t.prisma.auditLog.update({ where: { id: row.id }, data: { action: "tampered" } })).rejects.toThrow();
    await expect(t.prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
    expect((await t.prisma.auditLog.findUniqueOrThrow({ where: { id: row.id } })).action).toBe(row.action);
  });

  it("rejects TRUNCATE of the audit trail", async () => {
    const before = await t.prisma.auditLog.count();
    await expect(t.prisma.$executeRawUnsafe('TRUNCATE "AuditLog"')).rejects.toThrow(/append-only|permission denied/);
    expect(await t.prisma.auditLog.count()).toBe(before);
  });
});
