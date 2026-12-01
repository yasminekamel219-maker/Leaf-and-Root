import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "./test/http.js";

describe("application foundation", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it("reports health including database connectivity under /api/v1", async () => {
    const response = await fetch(`${t.baseUrl}/api/v1/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { status: "ok", database: "up" } });
  });

  it.each(["/api/auth/me", "/api/v1/does-not-exist", "/nothing"])(
    "answers unknown route %s with a 404 in the shared error shape",
    async (path) => {
      const response = await fetch(`${t.baseUrl}${path}`);
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    },
  );

  it("sets security headers and hides the framework", async () => {
    const response = await fetch(`${t.baseUrl}/api/v1/health`);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-powered-by")).toBeNull();
    expect(response.headers.get("content-security-policy")).toBeTruthy();
  });

  describe("OpenAPI / Swagger", () => {
    it("serves the interactive docs", async () => {
      const response = await fetch(`${t.baseUrl}/api/docs`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
    });

    it("documents every implemented endpoint under /api/v1", async () => {
      const response = await fetch(`${t.baseUrl}/api/docs-json`);
      expect(response.status).toBe(200);
      const document = (await response.json()) as {
        openapi: string;
        paths: Record<string, Record<string, unknown>>;
      };

      expect(document.openapi).toMatch(/^3\./);
      expect(Object.keys(document.paths).sort()).toEqual(
        [
          "/api/v1/auth/login",
          "/api/v1/auth/logout",
          "/api/v1/auth/me",
          "/api/v1/auth/register",
          "/api/v1/auth/session",
          "/api/v1/health",
          "/api/v1/plants",
          "/api/v1/plants/{id}",
          "/api/v1/users/me",
          "/api/v1/admin/users",
          "/api/v1/categories",
          "/api/v1/categories/{id}",
          "/api/v1/products",
          "/api/v1/products/{id}",
          "/api/v1/admin/categories",
          "/api/v1/admin/categories/{id}",
          "/api/v1/admin/products",
          "/api/v1/admin/products/{id}",
          "/api/v1/blogs",
          "/api/v1/blogs/{slug}",
          "/api/v1/admin/blogs",
          "/api/v1/admin/blogs/{id}",
          "/api/v1/community/posts",
          "/api/v1/community/posts/{id}",
          "/api/v1/community/posts/{id}/comments",
          "/api/v1/community/posts/{id}/like",
          "/api/v1/cart",
          "/api/v1/cart/items",
          "/api/v1/cart/items/{productId}",
          "/api/v1/orders",
          "/api/v1/orders/{id}",
          "/api/v1/admin/orders",
          "/api/v1/admin/orders/{id}",
          "/api/v1/admin/orders/{id}/status",
          "/api/v1/notifications",
          "/api/v1/notifications/{id}/read",
          "/api/v1/notifications/read-all",
          "/api/v1/care-tasks",
          "/api/v1/auth/sessions",
          "/api/v1/auth/sessions/{id}",
          "/api/v1/auth/sessions/revoke-others",
          "/api/v1/auth/password",
          "/api/v1/admin/audit-logs",
          "/api/v1/integrations/status",
          "/api/v1/plant-analyses",
          "/api/v1/chatbot/messages",
          "/api/v1/plants/{id}/restore",
          "/api/v1/plants/{plantId}/care-tasks",
          "/api/v1/plants/{plantId}/care-tasks/{taskId}",
          "/api/v1/plants/{plantId}/care-tasks/{taskId}/complete",
        ].sort(),
      );
      expect(Object.keys(document.paths["/api/v1/users/me"]!).sort()).toEqual(["get", "patch"]);
      const registerBody = JSON.stringify(document.paths["/api/v1/auth/register"]);
      expect(registerBody).toContain("password");
    });
  });

  describe("CORS allowlist", () => {
    it("allows the configured origin with credentials", async () => {
      const response = await fetch(`${t.baseUrl}/api/v1/auth/login`, {
        method: "OPTIONS",
        headers: {
          origin: "http://localhost:8443",
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type",
        },
      });
      expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:8443");
      expect(response.headers.get("access-control-allow-credentials")).toBe("true");
    });

    it("allows every HTTP method the API uses, including PUT (community likes)", async () => {
      const response = await fetch(`${t.baseUrl}/api/v1/community/posts/x/like`, {
        method: "OPTIONS",
        headers: { origin: "http://localhost:8443", "access-control-request-method": "PUT" },
      });
      const allowed = response.headers.get("access-control-allow-methods")?.split(",") ?? [];
      expect(allowed).toEqual(expect.arrayContaining(["GET", "POST", "PUT", "PATCH", "DELETE"]));
    });

    it("does not grant CORS to an origin outside the allowlist", async () => {
      const response = await fetch(`${t.baseUrl}/api/v1/health`, {
        headers: { origin: "https://evil.example.com" },
      });
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    });
  });

  it("blocks cross-site state-changing browser requests (CSRF)", async () => {
    const response = await fetch(`${t.baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { origin: "https://evil.example.com", "sec-fetch-site": "cross-site" },
    });
    expect(response.status).toBe(403);
  });

  it.each([
    ["PUT", "/community/posts/00000000-0000-4000-8000-000000000000/like"],
    ["DELETE", "/cart/items/00000000-0000-4000-8000-000000000000"],
    ["POST", "/orders"],
    ["POST", "/admin/products"],
    ["PATCH", "/admin/orders/00000000-0000-4000-8000-000000000000/status"],
  ])("blocks a cross-site %s %s before authentication or side effects (CSRF)", async (method, path) => {
    const response = await fetch(`${t.baseUrl}/api/v1${path}`, {
      method,
      headers: { origin: "https://evil.example.com", "sec-fetch-site": "cross-site" },
    });
    expect(response.status).toBe(403);
  });
});
