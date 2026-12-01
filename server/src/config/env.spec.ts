import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const base = { DATABASE_URL: "postgresql://user:pw@localhost:5432/db" };

describe("loadEnv", () => {
  it("applies safe defaults", () => {
    const env = loadEnv(base);
    expect(env).toMatchObject({
      NODE_ENV: "development",
      API_PORT: 3001,
      SESSION_TTL_DAYS: 30,
      CORS_ALLOWED_ORIGINS: [],
      SWAGGER_ENABLED: true,
    });
  });

  it("disables Swagger by default in production but allows opting in", () => {
    expect(loadEnv({ ...base, NODE_ENV: "production" }).SWAGGER_ENABLED).toBe(false);
    expect(
      loadEnv({ ...base, NODE_ENV: "production", SWAGGER_ENABLED: "true" }).SWAGGER_ENABLED,
    ).toBe(true);
  });

  it("parses the CORS allowlist", () => {
    const env = loadEnv({
      ...base,
      CORS_ALLOWED_ORIGINS: "http://localhost:8443, https://app.example.com",
    });
    expect(env.CORS_ALLOWED_ORIGINS).toEqual(["http://localhost:8443", "https://app.example.com"]);
  });

  it("rejects wildcard and path-bearing origins", () => {
    expect(() => loadEnv({ ...base, CORS_ALLOWED_ORIGINS: "*" })).toThrow(/CORS_ALLOWED_ORIGINS/);
    expect(() => loadEnv({ ...base, CORS_ALLOWED_ORIGINS: "https://a.example.com/" })).toThrow();
  });

  it("requires a PostgreSQL DATABASE_URL and never echoes its value", () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
    try {
      loadEnv({ DATABASE_URL: "mysql://secret-user:secret-pass@host/db" });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain("secret-pass");
    }
  });
});

describe("loadEnv: hosting configuration", () => {
  const remote = "postgresql://user:pw@ep-example-pooler.region.aws.neon.tech/db";

  it("prefers PORT from the host platform and defaults TRUST_PROXY to 0", () => {
    expect(loadEnv({ ...base, PORT: "10000" })).toMatchObject({ PORT: 10000, API_PORT: 3001, TRUST_PROXY: 0 });
    expect(loadEnv(base).PORT).toBeUndefined();
    expect(() => loadEnv({ ...base, TRUST_PROXY: "-1" })).toThrow(/TRUST_PROXY/);
    expect(() => loadEnv({ ...base, TRUST_PROXY: "true" })).toThrow(/TRUST_PROXY/);
  });

  it("requires TLS for a remote production database, but not locally or outside production", () => {
    expect(() => loadEnv({ DATABASE_URL: remote, NODE_ENV: "production" })).toThrow(/sslmode=require/);
    expect(() => loadEnv({ DATABASE_URL: `${remote}?sslmode=disable`, NODE_ENV: "production" })).toThrow(/DATABASE_URL/);
    expect(loadEnv({ DATABASE_URL: `${remote}?sslmode=require`, NODE_ENV: "production" }).NODE_ENV).toBe("production");
    expect(loadEnv({ ...base, NODE_ENV: "production" }).NODE_ENV).toBe("production");
    expect(loadEnv({ DATABASE_URL: remote }).NODE_ENV).toBe("development");
  });

  it("bounds the database pool size", () => {
    expect(loadEnv(base).DATABASE_POOL_MAX).toBe(10);
    expect(loadEnv({ ...base, DATABASE_POOL_MAX: "5" }).DATABASE_POOL_MAX).toBe(5);
    expect(() => loadEnv({ ...base, DATABASE_POOL_MAX: "0" })).toThrow(/DATABASE_POOL_MAX/);
  });

  it("never echoes the database password in validation errors", () => {
    expect(() => loadEnv({ DATABASE_URL: "postgresql://u:supersecret@db.example.com/x", NODE_ENV: "production" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("supersecret") }),
    );
  });
});
