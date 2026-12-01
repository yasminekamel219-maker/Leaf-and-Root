import { afterEach, describe, expect, it } from "vitest";
import { resetEnvCache } from "../config/env.js";
import { clientIp } from "./client-ip.js";

const BASE = { DATABASE_URL: "postgresql://u:p@localhost:5432/db" };

function withEnv(extra: Record<string, string>) {
  for (const [key, value] of Object.entries({ ...BASE, ...extra })) process.env[key] = value;
  resetEnvCache();
}

afterEach(() => {
  delete process.env.CLIENT_IP_HEADER;
  resetEnvCache();
});

describe("clientIp", () => {
  it("uses req.ip and ignores forwarding headers when no header is configured", () => {
    withEnv({});
    expect(clientIp({ ip: "10.0.0.1", headers: { "x-vercel-forwarded-for": "1.2.3.4" } })).toBe("10.0.0.1");
  });

  it("uses the first entry of the configured platform header", () => {
    withEnv({ CLIENT_IP_HEADER: "X-Vercel-Forwarded-For" });
    expect(clientIp({ ip: "10.0.0.1", headers: { "x-vercel-forwarded-for": "1.2.3.4, 5.6.7.8" } })).toBe("1.2.3.4");
  });

  it("falls back to req.ip when the configured header is missing", () => {
    withEnv({ CLIENT_IP_HEADER: "x-vercel-forwarded-for" });
    expect(clientIp({ ip: "10.0.0.1", headers: {} })).toBe("10.0.0.1");
  });
});
