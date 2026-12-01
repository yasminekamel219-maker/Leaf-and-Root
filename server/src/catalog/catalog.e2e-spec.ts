import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerAdmin, registerUser, type TestApp, startTestApp } from "../test/http.js";

type User = Awaited<ReturnType<typeof registerUser>>;
type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;
const unique = (prefix: string) => `${prefix} ${randomUUID().slice(0, 8)}`;

describe("catalog: admin authorization, categories, products", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let admin: User;
  let alice: User;

  const createCategory = async (name = unique("Cat")) => {
    const response = await api("/admin/categories", { as: admin, body: { name } });
    expect(response.status).toBe(201);
    return (await body(response)).data.category as { id: string; name: string };
  };
  const createProduct = async (data: Json) => {
    const response = await api("/admin/products", { as: admin, body: { name: unique("Pot"), priceCents: 1999, ...data } });
    expect(response.status).toBe(201);
    return (await body(response)).data.product as Json;
  };

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
    admin = await registerAdmin(t);
    alice = await registerUser(t.baseUrl, "Alice Shopper");
  });
  afterAll(() => t.close());

  describe("admin authorization", () => {
    const adminCalls: [string, string, unknown?][] = [
      ["POST", "/admin/categories", { name: "Nope" }],
      ["PATCH", `/admin/categories/${randomUUID()}`, { name: "Nope" }],
      ["DELETE", `/admin/categories/${randomUUID()}`],
      ["GET", "/admin/products"],
      ["GET", `/admin/products/${randomUUID()}`],
      ["POST", "/admin/products", { name: "Nope", priceCents: 100 }],
      ["PATCH", `/admin/products/${randomUUID()}`, { name: "Nope" }],
      ["DELETE", `/admin/products/${randomUUID()}`],
      ["GET", "/admin/users"],
    ];

    it.each(adminCalls)("%s %s → 401 without a session", async (method, path, payload) => {
      expect((await api(path, { method, body: payload })).status).toBe(401);
    });

    it.each(adminCalls)("%s %s → 403 for an ordinary user, nothing written", async (method, path, payload) => {
      const before = await t.prisma.category.count();
      const response = await api(path, { as: alice, method, body: payload });
      expect(response.status).toBe(403);
      expect(await body(response)).toEqual({ error: { code: "FORBIDDEN", message: "Administrator access required" } });
      expect(await t.prisma.category.count()).toBe(before);
    });

    it("re-reads the role on every request: a demoted admin is refused immediately", async () => {
      const temp = await registerAdmin(t, "Temporary Admin");
      expect((await api("/admin/products", { as: temp })).status).toBe(200);
      await t.prisma.user.update({ where: { id: temp.id }, data: { role: "USER" } });
      expect((await api("/admin/products", { as: temp })).status).toBe(403);
    });

    it("never lets a user grant themselves ADMIN through the profile or registration", async () => {
      expect((await api("/users/me", { as: alice, method: "PATCH", body: { role: "ADMIN" } })).status).toBe(422);
      const register = await api("/auth/register", {
        body: { email: `x-${randomUUID()}@example.com`, password: "correct horse battery staple", name: "Sneaky", role: "ADMIN" },
      });
      expect(register.status).toBe(422);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: alice.id } })).role).toBe("USER");
    });

    it("lists users for admins without password hashes or sessions", async () => {
      const response = await api("/admin/users?limit=100", { as: admin });
      expect(response.status).toBe(200);
      const { data, meta } = await body(response);
      expect(meta.total).toBeGreaterThanOrEqual(2);
      const me = data.users.find((u: Json) => u.id === alice.id);
      expect(Object.keys(me).sort()).toEqual(["createdAt", "email", "id", "name", "role", "updatedAt"]);
      expect(JSON.stringify(data)).not.toMatch(/passwordHash|tokenHash|scrypt/);
    });
  });

  describe("categories", () => {
    it("creates, reads publicly, edits and persists a category", async () => {
      const category = await createCategory();
      const update = await api(`/admin/categories/${category.id}`, {
        as: admin,
        method: "PATCH",
        body: { description: "  Clay and ceramic pots  " },
      });
      expect(update.status).toBe(200);

      const publicDetail = await api(`/categories/${category.id}`);
      expect(publicDetail.status).toBe(200);
      expect((await body(publicDetail)).data.category).toMatchObject({
        id: category.id,
        name: category.name,
        description: "Clay and ceramic pots",
      });
      expect((await t.prisma.category.findUniqueOrThrow({ where: { id: category.id } })).description).toBe(
        "Clay and ceramic pots",
      );
    });

    it("rejects a duplicate name with 409 on create and on rename", async () => {
      const first = await createCategory();
      const second = await createCategory();
      const duplicate = await api("/admin/categories", { as: admin, body: { name: first.name } });
      expect(duplicate.status).toBe(409);
      expect((await body(duplicate)).error.code).toBe("CATEGORY_NAME_TAKEN");
      const rename = await api(`/admin/categories/${second.id}`, { as: admin, method: "PATCH", body: { name: first.name } });
      expect(rename.status).toBe(409);
    });

    it.each([
      ["empty body", {}],
      ["blank name", { name: "  " }],
      ["long name", { name: "x".repeat(81) }],
      ["unknown field", { name: "Ok", id: randomUUID() }],
    ])("rejects %s with 422", async (_label, payload) => {
      expect((await api("/admin/categories", { as: admin, body: payload })).status).toBe(422);
    });

    it("refuses to delete a category that still has products, and deletes an empty one", async () => {
      const used = await createCategory();
      const product = await createProduct({ categoryId: used.id });

      const refused = await api(`/admin/categories/${used.id}`, { as: admin, method: "DELETE" });
      expect(refused.status).toBe(409);
      expect((await body(refused)).error.code).toBe("CATEGORY_IN_USE");
      expect(await t.prisma.category.findUnique({ where: { id: used.id } })).not.toBeNull();
      expect(await t.prisma.product.findUnique({ where: { id: product.id } })).not.toBeNull();

      const empty = await createCategory();
      expect((await api(`/admin/categories/${empty.id}`, { as: admin, method: "DELETE" })).status).toBe(204);
      expect(await t.prisma.category.findUnique({ where: { id: empty.id } })).toBeNull();
      expect((await api(`/admin/categories/${empty.id}`, { as: admin, method: "DELETE" })).status).toBe(404);
    });

    it("answers 404 for a missing or malformed category id", async () => {
      expect((await api(`/categories/${randomUUID()}`)).status).toBe(404);
      expect((await api("/categories/not-a-uuid")).status).toBe(404);
    });
  });

  describe("products", () => {
    it("creates a product and exposes it publicly with integer price and store currency", async () => {
      const category = await createCategory();
      const product = await createProduct({ name: "  Terracotta Pot  ", priceCents: 2800, categoryId: category.id });
      expect(product).toMatchObject({
        name: "Terracotta Pot",
        priceCents: 2800,
        currency: "USD",
        isActive: true,
        category: { id: category.id, name: category.name },
      });

      const publicDetail = await body(await api(`/products/${product.id}`));
      expect(publicDetail.data.product).toMatchObject({ id: product.id, priceCents: 2800, currency: "USD" });
      expect(publicDetail.data.product).not.toHaveProperty("isActive");
    });

    it.each([
      ["a float price", { priceCents: 19.99 }],
      ["a zero price", { priceCents: 0 }],
      ["a negative price", { priceCents: -5 }],
      ["a string price", { priceCents: "1999" }],
      ["a huge price", { priceCents: 10_000_001 }],
      ["a missing name", { name: undefined }],
      ["an unknown field", { stock: 5 }],
      ["a client-set id", { id: randomUUID() }],
    ])("rejects %s with 422", async (_label, override) => {
      const response = await api("/admin/products", { as: admin, body: { name: "Valid", priceCents: 100, ...override } });
      expect(response.status).toBe(422);
    });

    it("rejects an unknown categoryId with 422 UNKNOWN_CATEGORY", async () => {
      const response = await api("/admin/products", {
        as: admin,
        body: { name: "Orphan", priceCents: 100, categoryId: randomUUID() },
      });
      expect(response.status).toBe(422);
      expect((await body(response)).error.code).toBe("UNKNOWN_CATEGORY");
    });

    it("hides inactive products from the public but not from admins", async () => {
      const category = await createCategory();
      const product = await createProduct({ categoryId: category.id });
      const deactivate = await api(`/admin/products/${product.id}`, { as: admin, method: "PATCH", body: { isActive: false } });
      expect(deactivate.status).toBe(200);

      expect((await api(`/products/${product.id}`)).status).toBe(404);
      expect((await body(await api(`/products?categoryId=${category.id}`))).meta.total).toBe(0);
      expect((await api(`/admin/products/${product.id}`, { as: admin })).status).toBe(200);
      const adminList = await body(await api(`/admin/products?categoryId=${category.id}&isActive=false`, { as: admin }));
      expect(adminList.data.products.map((p: Json) => p.id)).toEqual([product.id]);
    });

    it("paginates public browsing newest first with stable totals and supports name search", async () => {
      const category = await createCategory();
      const created = [];
      for (const name of ["Alpha Fern Food", "Beta Mister", "Gamma Fern Mist"]) {
        created.push(await createProduct({ name, categoryId: category.id }));
      }
      const page1 = await body(await api(`/products?categoryId=${category.id}&limit=2`));
      const page2 = await body(await api(`/products?categoryId=${category.id}&limit=2&offset=2`));
      expect(page1.meta).toEqual({ total: 3, limit: 2, offset: 0 });
      expect([...page1.data.products, ...page2.data.products].map((p: Json) => p.id)).toEqual(
        created.map((p) => p.id).reverse(),
      );

      const search = await body(await api(`/products?categoryId=${category.id}&q=FERN`));
      expect(search.data.products.map((p: Json) => p.name).sort()).toEqual(["Alpha Fern Food", "Gamma Fern Mist"]);
    });

    it.each(["limit=0", "limit=101", "offset=-1", "isActive=true", "categoryId=nope"])(
      "rejects the public query %s with 422",
      async (query) => {
        expect((await api(`/products?${query}`)).status).toBe(422);
      },
    );

    it("updates price and category and moves the product between categories", async () => {
      const from = await createCategory();
      const to = await createCategory();
      const product = await createProduct({ categoryId: from.id });
      const response = await api(`/admin/products/${product.id}`, {
        as: admin,
        method: "PATCH",
        body: { priceCents: 4500, categoryId: to.id },
      });
      expect(response.status).toBe(200);
      const row = await t.prisma.product.findUniqueOrThrow({ where: { id: product.id } });
      expect(row).toMatchObject({ priceCents: 4500, categoryId: to.id });

      const clear = await api(`/admin/products/${product.id}`, { as: admin, method: "PATCH", body: { categoryId: null } });
      expect((await body(clear)).data.product.category).toBeNull();
    });

    it("deletes a never-ordered product, then 404s", async () => {
      const product = await createProduct({});
      expect((await api(`/admin/products/${product.id}`, { as: admin, method: "DELETE" })).status).toBe(204);
      expect(await t.prisma.product.findUnique({ where: { id: product.id } })).toBeNull();
      expect((await api(`/admin/products/${product.id}`, { as: admin, method: "DELETE" })).status).toBe(404);
    });

    it("enforces a positive price in the database itself", async () => {
      await expect(t.prisma.product.create({ data: { name: "Bypass", priceCents: 0 } })).rejects.toThrow();
    });
  });

  it("documents the catalogue and admin routes in OpenAPI with 401/403 on admin operations", async () => {
    const document = (await (await fetch(`${t.baseUrl}/api/docs-json`)).json()) as {
      paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
    };
    expect(Object.keys(document.paths["/api/v1/products"]!)).toEqual(["get"]);
    expect(Object.keys(document.paths["/api/v1/admin/products/{id}"]!).sort()).toEqual(["delete", "get", "patch"]);
    expect(Object.keys(document.paths["/api/v1/admin/categories/{id}"]!).sort()).toEqual(["delete", "patch"]);
    expect(Object.keys(document.paths["/api/v1/admin/products"]!.post!.responses)).toEqual(
      expect.arrayContaining(["201", "401", "403", "422"]),
    );
    expect(document.paths["/api/v1/admin/users"]!.get).toBeDefined();
  });
});
