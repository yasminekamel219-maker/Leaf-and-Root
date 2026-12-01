import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "../config/env.js";
import { apiClient, registerUser, sessionCookie, startTestApp, type TestApp } from "../test/http.js";

describe("per-session content write limit", () => {
  let t: TestApp;
  const previous = process.env.WRITE_RATE_LIMIT_PER_MINUTE;

  beforeAll(async () => {
    process.env.WRITE_RATE_LIMIT_PER_MINUTE = "3";
    resetEnvCache();
    t = await startTestApp();
  });
  afterAll(async () => {
    await t.close();
    process.env.WRITE_RATE_LIMIT_PER_MINUTE = previous;
    resetEnvCache();
  });

  it("caps how fast one session can create content, without affecting other users or reads", async () => {
    const api = apiClient(t);
    const spammer = await registerUser(t.baseUrl, "Spammer");
    const other = await registerUser(t.baseUrl, "Neighbour");
    const post = (as: { cookie: string }, n: number) =>
      api("/community/posts", { as, body: { content: `Post number ${n}` } });

    const statuses = [];
    for (let n = 0; n < 5; n += 1) statuses.push((await post(spammer, n)).status);
    expect(statuses).toEqual([201, 201, 201, 429, 429]);
    expect((await post(other, 0)).status).toBe(201);
    expect((await api("/community/posts", { as: spammer })).status).toBe(200);
  });

  it("keeps the window when the session token is rotated (limit is per account, not per token)", async () => {
    const api = apiClient(t);
    const user = await registerUser(t.baseUrl, "Rotator");
    const post = (as: { cookie: string }) => api("/community/posts", { as, body: { content: "hello there" } });
    for (let n = 0; n < 3; n += 1) expect((await post(user)).status).toBe(201);
    const rotation = await api("/auth/sessions/revoke-others", { as: user, method: "POST" });
    const fresh = { cookie: sessionCookie(rotation) };
    expect((await api("/auth/me", { as: fresh })).status).toBe(200);
    expect((await post(fresh)).status).toBe(429);
  });
});

describe("oversized request bodies", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp();
  });
  afterAll(() => t.close());

  it("answers 413 in the shared error shape, not 500", async () => {
    const response = await fetch(`${t.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "a@example.com", password: "x".repeat(2_000_000) }),
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: "PAYLOAD_TOO_LARGE" } });
  });
});
