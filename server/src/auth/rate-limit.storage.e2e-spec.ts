import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "../config/env.js";
import { jsonRequest, PASSWORD, startTestApp, type TestApp, uniqueEmail } from "../test/http.js";
import { PostgresThrottlerStorage } from "./rate-limit.storage.js";

describe("PostgresThrottlerStorage", () => {
  let t: TestApp;
  let storage: PostgresThrottlerStorage;

  beforeAll(async () => {
    t = await startTestApp();
    storage = new PostgresThrottlerStorage(t.prisma);
  });
  afterAll(() => t.close());

  it("counts hits in one window and blocks once the limit is exceeded", async () => {
    const key = `test-${uniqueEmail()}`;
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await storage.increment(key, 60_000, 3, 60_000, "authIp"));
    expect(results.map((r) => r.totalHits)).toEqual([1, 2, 3, 4]);
    expect(results.map((r) => r.isBlocked)).toEqual([false, false, false, true]);
    expect(results[3]!.timeToBlockExpire).toBeGreaterThan(0);
    expect(results[3]!.timeToBlockExpire).toBeLessThanOrEqual(60);
  });

  it("starts a fresh window after the previous one expires", async () => {
    const key = `test-${uniqueEmail()}`;
    await storage.increment(key, 60_000, 1, 60_000, "authIp");
    await t.prisma.rateLimitBucket.update({ where: { key }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const next = await storage.increment(key, 60_000, 1, 60_000, "authIp");
    expect(next).toMatchObject({ totalHits: 1, isBlocked: false });
  });

  it("does not lose hits under concurrent requests", async () => {
    const key = `test-${uniqueEmail()}`;
    const results = await Promise.all(
      Array.from({ length: 20 }, () => storage.increment(key, 60_000, 100, 60_000, "authPair")),
    );
    expect(results.map((r) => r.totalHits).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("keeps the general per-minute throttler out of the database", async () => {
    await storage.increment(`default-${uniqueEmail()}`, 60_000, 100, 60_000, "default");
    expect(await t.prisma.rateLimitBucket.count({ where: { key: { startsWith: "default-" } } })).toBe(0);
  });
});

describe("credential limits shared across API instances", () => {
  let first: TestApp;
  let second: TestApp;
  const previous = process.env.AUTH_RATE_LIMIT_IP;

  beforeAll(async () => {
    process.env.AUTH_RATE_LIMIT_IP = "3";
    resetEnvCache();
    first = await startTestApp();
    second = await startTestApp(); // shares the database, like a second serverless instance
  });
  afterAll(async () => {
    await first.close();
    await second.close();
    process.env.AUTH_RATE_LIMIT_IP = previous;
    resetEnvCache();
  });

  it("a client cannot reset its login window by landing on another instance", async () => {
    const login = (t: TestApp) =>
      jsonRequest(t.baseUrl, "/api/v1/auth/login", { body: { email: uniqueEmail("spread"), password: PASSWORD } });
    const statuses = [
      (await login(first)).status,
      (await login(second)).status,
      (await login(first)).status,
      (await login(second)).status,
    ];
    expect(statuses).toEqual([401, 401, 401, 429]);
  });
});
