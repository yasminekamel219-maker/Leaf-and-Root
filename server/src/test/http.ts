import type { INestApplication } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { createApp } from "../create-app.js";
import { PrismaService } from "../prisma/prisma.service.js";

export const PASSWORD = "correct horse battery staple";

export type TestApp = {
  app: INestApplication;
  baseUrl: string;
  prisma: PrismaService;
  close: () => Promise<void>;
};

export async function startTestApp(): Promise<TestApp> {
  const app = await createApp();
  // Rate-limit counters live in PostgreSQL; each test app starts with empty windows, as a fresh
  // process would with in-memory counters. Test database only (enforced by resolveTestDatabaseUrl).
  await app.get(PrismaService).$executeRaw`DELETE FROM "RateLimitBucket"`;
  await app.listen(0, "127.0.0.1");
  return {
    app,
    baseUrl: await app.getUrl(),
    prisma: app.get(PrismaService),
    close: () => app.close(),
  };
}

export function uniqueEmail(prefix = "user"): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

export function jsonRequest(
  baseUrl: string,
  path: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers: {
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

export function sessionCookie(response: Response): string {
  const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
  if (!cookie?.startsWith("leaf_root_session=")) throw new Error("No session cookie in response");
  return cookie;
}

/** Registers a fresh user through the real API and returns its credentials and session cookie. */
export async function registerUser(baseUrl: string, name = "Test Grower") {
  const email = uniqueEmail();
  const response = await jsonRequest(baseUrl, "/api/v1/auth/register", {
    body: { email, password: PASSWORD, name },
  });
  if (response.status !== 201) throw new Error(`register failed: ${response.status}`);
  const body = (await response.json()) as { data: { user: { id: string } } };
  return { email, name, id: body.data.user.id, cookie: sessionCookie(response) };
}

/**
 * Registers a user through the API, then promotes it in the test database. This mirrors the only
 * supported way to obtain an admin (an operator-run database update); there is no API for it.
 */
export async function registerAdmin(t: TestApp, name = "Test Admin") {
  const user = await registerUser(t.baseUrl, name);
  await t.prisma.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
  return user;
}

/** Small client bound to one test app: `api(path, { as: user, method, body })`. */
export function apiClient(t: TestApp) {
  return (path: string, options: { as?: { cookie: string }; method?: string; body?: unknown } = {}) =>
    jsonRequest(t.baseUrl, `/api/v1${path}`, {
      method: options.method,
      body: options.body,
      headers: options.as ? { cookie: options.as.cookie } : {},
    });
}
