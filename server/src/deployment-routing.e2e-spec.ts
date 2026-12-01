import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "./config/env.js";
import { PASSWORD, startTestApp, type TestApp, uniqueEmail } from "./test/http.js";

/**
 * Local stand-in for the production topology: browser → Vercel (same-origin `/api/*` rewrite) → Render API.
 * The proxy forwards every request, replaces Host with the upstream host (as an external rewrite does) and
 * appends the client IP to X-Forwarded-For. No real provider is contacted.
 */
function startRewriteProxy(upstream: string, clientIp = "203.0.113.9"): Promise<{ url: string; close: () => Promise<void> }> {
  const target = new URL(upstream);
  const server: Server = createServer((incoming, outgoing) => {
    const headers = { ...incoming.headers, host: target.host, "x-forwarded-for": clientIp };
    const forwarded = httpRequest(
      { hostname: target.hostname, port: target.port, path: incoming.url, method: incoming.method, headers },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
      },
    );
    incoming.pipe(forwarded);
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}`, close: () => new Promise((done) => server.close(() => done())) });
    }),
  );
}

/** The frontend origin the browser is on; the test config lists it in CORS_ALLOWED_ORIGINS (trusted). */
const FRONTEND = "http://localhost:8443";

describe("deployment routing: same-origin rewrite proxy in front of the API", () => {
  let t: TestApp;
  let proxy: Awaited<ReturnType<typeof startRewriteProxy>>;

  const viaProxy = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    fetch(`${proxy.url}/api/v1${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  const browser = { origin: FRONTEND, "sec-fetch-site": "same-origin" };

  beforeAll(async () => {
    t = await startTestApp();
    proxy = await startRewriteProxy(t.baseUrl);
  });
  afterAll(async () => {
    await proxy.close();
    await t.close();
  });

  it("keeps cookie sessions working end to end: register, me, logout", async () => {
    const register = await viaProxy("/auth/register", {
      body: { email: uniqueEmail("proxy"), password: PASSWORD, name: "Proxy User" },
      headers: browser,
    });
    expect(register.status).toBe(201);
    const setCookie = register.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/^leaf_root_session=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    // Host-only cookie: with no Domain attribute the browser scopes it to the frontend's own host.
    expect(setCookie).not.toMatch(/Domain=/i);
    const cookie = setCookie.split(";", 1)[0]!;

    expect((await viaProxy("/auth/me", { headers: { ...browser, cookie } })).status).toBe(200);
    const logout = await viaProxy("/auth/logout", { method: "POST", headers: { ...browser, cookie } });
    expect(logout.status).toBe(204);
    expect(logout.headers.get("set-cookie")).toMatch(/leaf_root_session=;/);
    expect((await viaProxy("/auth/me", { headers: { ...browser, cookie } })).status).toBe(401);
  });

  it("accepts a configured frontend origin even when Sec-Fetch-Site is missing and Host differs", async () => {
    const response = await viaProxy("/auth/register", {
      body: { email: uniqueEmail("old-browser"), password: PASSWORD, name: "Old Browser" },
      headers: { origin: FRONTEND },
    });
    expect(response.status).toBe(201);
  });

  it("still blocks cross-site and unconfigured origins through the proxy (CSRF)", async () => {
    const crossSite = await viaProxy("/auth/logout", {
      method: "POST",
      headers: { origin: "https://evil.example.com", "sec-fetch-site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);
    const unconfigured = await viaProxy("/auth/logout", { method: "POST", headers: { origin: "https://other.vercel.app" } });
    expect(unconfigured.status).toBe(403);
  });
});

describe("TRUST_PROXY and client IPs for rate limiting", () => {
  async function startWith(env: Record<string, string>) {
    const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
    Object.assign(process.env, env);
    resetEnvCache();
    const t = await startTestApp();
    return {
      t,
      restore: async () => {
        await t.close();
        for (const [key, value] of Object.entries(previous)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
        resetEnvCache();
      },
    };
  }
  const login = (t: TestApp, forwardedFor: string) =>
    fetch(`${t.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": forwardedFor },
      body: JSON.stringify({ email: uniqueEmail("ip"), password: PASSWORD }),
    });

  it("ignores spoofed X-Forwarded-For by default (TRUST_PROXY=0)", async () => {
    const { t, restore } = await startWith({ AUTH_RATE_LIMIT_IP: "2", TRUST_PROXY: "0" });
    try {
      const statuses = [];
      for (const ip of ["198.51.100.1", "198.51.100.2", "198.51.100.3"]) statuses.push((await login(t, ip)).status);
      expect(statuses).toEqual([401, 401, 429]);
    } finally {
      await restore();
    }
  });

  it("uses the forwarded client IP only when one proxy hop is configured (TRUST_PROXY=1)", async () => {
    const { t, restore } = await startWith({ AUTH_RATE_LIMIT_IP: "2", TRUST_PROXY: "1" });
    try {
      const statuses = [];
      for (const ip of ["198.51.100.1", "198.51.100.2", "198.51.100.3"]) statuses.push((await login(t, ip)).status);
      expect(statuses).toEqual([401, 401, 401]);
      const same = [];
      for (let i = 0; i < 3; i += 1) same.push((await login(t, "198.51.100.9")).status);
      expect(same).toEqual([401, 401, 429]);
    } finally {
      await restore();
    }
  });
});
