import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, jsonRequest, PASSWORD, registerUser, sessionCookie, type TestApp, startTestApp } from "../test/http.js";

type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;
const NEW_PASSWORD = "a brand new passphrase 42";

describe("account security: sessions and password change", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;

  /** A second device for the same account (bearer transport). */
  const loginBearer = async (email: string, password = PASSWORD) => {
    const response = await jsonRequest(t.baseUrl, "/api/v1/auth/login", {
      body: { email, password },
      headers: { "x-auth-transport": "bearer" },
    });
    return { status: response.status, token: response.status === 200 ? ((await body(response)).data.token as string) : "" };
  };
  const asBearer = (token: string, path: string) =>
    jsonRequest(t.baseUrl, `/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } });
  const sessions = async (user: { cookie: string }) => (await body(await api("/auth/sessions", { as: user }))).data.sessions as Json[];

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
  });
  afterAll(() => t.close());

  it.each([
    ["GET", "/auth/sessions"],
    ["DELETE", `/auth/sessions/${randomUUID()}`],
    ["POST", "/auth/sessions/revoke-others"],
    ["POST", "/auth/password"],
  ])("%s %s → 401 without a session", async (method, path) => {
    expect((await api(path, { method, body: method === "POST" ? {} : undefined })).status).toBe(401);
  });

  it("lists only the caller's unexpired sessions, marks the current one, and never exposes tokens", async () => {
    const alice = await registerUser(t.baseUrl, "Alice Sessions");
    const bob = await registerUser(t.baseUrl, "Bob Sessions");
    const phone = await loginBearer(alice.email);
    const expired = await loginBearer(alice.email);
    const all = await t.prisma.session.findMany({ where: { userId: alice.id }, orderBy: { createdAt: "asc" } });
    await t.prisma.session.update({ where: { id: all[2]!.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const raw = await (await api("/auth/sessions", { as: alice })).text();
    const list = (JSON.parse(raw) as Json).data.sessions as Json[];
    expect(list).toHaveLength(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect(Object.keys(list[0]!).sort()).toEqual(["createdAt", "current", "expiresAt", "id"]);
    expect(raw).not.toContain(phone.token);
    expect(raw).not.toMatch(/tokenHash|"token"/);
    expect((await sessions(bob)).map((s) => s.id)).not.toContain(list[0]!.id);

    // The expired token is unusable everywhere.
    expect((await asBearer(expired.token, "/auth/me")).status).toBe(401);
    expect((await asBearer(expired.token, "/auth/sessions")).status).toBe(401);
  });

  it("revokes a single own session, but never another user's", async () => {
    const alice = await registerUser(t.baseUrl, "Alice Revoke");
    const bob = await registerUser(t.baseUrl, "Bob Revoke");
    const phone = await loginBearer(alice.email);
    const phoneSession = (await sessions(alice)).find((s) => !s.current)!;

    expect((await api(`/auth/sessions/${phoneSession.id}`, { as: bob, method: "DELETE" })).status).toBe(404);
    expect((await asBearer(phone.token, "/auth/me")).status).toBe(200);

    expect((await api(`/auth/sessions/${phoneSession.id}`, { as: alice, method: "DELETE" })).status).toBe(204);
    expect((await asBearer(phone.token, "/auth/me")).status).toBe(401);
    expect((await api("/auth/me", { as: alice })).status).toBe(200);
    expect((await api(`/auth/sessions/${phoneSession.id}`, { as: alice, method: "DELETE" })).status).toBe(404);
    expect((await api("/auth/sessions/not-a-uuid", { as: alice, method: "DELETE" })).status).toBe(404);
  });

  it("revoking the current session logs out and clears the cookie", async () => {
    const user = await registerUser(t.baseUrl, "Self Revoke");
    const current = (await sessions(user)).find((s) => s.current)!;
    const response = await api(`/auth/sessions/${current.id}`, { as: user, method: "DELETE" });
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toMatch(/leaf_root_session=;/);
    expect((await api("/auth/me", { as: user })).status).toBe(401);
  });

  it("revokes every other session and keeps the current one", async () => {
    const user = await registerUser(t.baseUrl, "Revoke Others");
    const other = await registerUser(t.baseUrl, "Untouched");
    const a = await loginBearer(user.email);
    const b = await loginBearer(user.email);
    const response = await api("/auth/sessions/revoke-others", { as: user, method: "POST" });
    expect((await body(response)).data).toEqual({ revoked: 2 });
    expect((await asBearer(a.token, "/auth/me")).status).toBe(401);
    expect((await asBearer(b.token, "/auth/me")).status).toBe(401);
    // The caller's own token was rotated: a copy of the old cookie is dead, the new one works.
    expect((await api("/auth/me", { as: user })).status).toBe(401);
    expect((await api("/auth/me", { as: { cookie: sessionCookie(response) } })).status).toBe(200);
    expect((await api("/auth/me", { as: other })).status).toBe(200);
  });

  it("changes the password after verifying the current one and revokes other sessions", async () => {
    const user = await registerUser(t.baseUrl, "Password Changer");
    const phone = await loginBearer(user.email);
    const before = (await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash;

    const response = await api("/auth/password", {
      as: user,
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(response.status).toBe(200);
    expect((await body(response)).data).toEqual({ revokedSessions: 1 });
    const rotated = { cookie: sessionCookie(response) };

    const after = (await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash;
    expect(after).not.toBe(before);
    expect(after.startsWith("scrypt$65536$8$2$")).toBe(true);
    expect(after).not.toContain(NEW_PASSWORD);
    expect((await asBearer(phone.token, "/auth/me")).status).toBe(401);
    // A stolen copy of the session that made the change dies with it; the caller keeps working.
    expect((await api("/auth/me", { as: user })).status).toBe(401);
    expect((await api("/auth/me", { as: rotated })).status).toBe(200);
    expect((await loginBearer(user.email, PASSWORD)).status).toBe(401);
    expect((await loginBearer(user.email, NEW_PASSWORD)).status).toBe(200);
  });

  it("rejects a wrong current password without changing anything", async () => {
    const user = await registerUser(t.baseUrl, "Wrong Current");
    const phone = await loginBearer(user.email);
    const before = (await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash;
    const response = await api("/auth/password", {
      as: user,
      body: { currentPassword: "not my password at all", newPassword: NEW_PASSWORD },
    });
    expect(response.status).toBe(403);
    expect((await body(response)).error.code).toBe("INVALID_CURRENT_PASSWORD");
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash).toBe(before);
    expect((await asBearer(phone.token, "/auth/me")).status).toBe(200);
  });

  it.each([
    ["a short new password", { currentPassword: PASSWORD, newPassword: "short" }],
    ["the same password", { currentPassword: PASSWORD, newPassword: PASSWORD }],
    ["a missing current password", { newPassword: NEW_PASSWORD }],
    ["an extra userId field", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, userId: randomUUID() }],
  ])("rejects %s with 422", async (_label, payload) => {
    const user = await registerUser(t.baseUrl, "Validation");
    expect((await api("/auth/password", { as: user, body: payload })).status).toBe(422);
  });
});

describe("account security: bearer clients get the rotated token", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp();
  });
  afterAll(() => t.close());

  it("returns a fresh token on password change and kills the old one", async () => {
    const user = await registerUser(t.baseUrl, "Bearer Rotator");
    const login = await jsonRequest(t.baseUrl, "/api/v1/auth/login", {
      body: { email: user.email, password: PASSWORD },
      headers: { "x-auth-transport": "bearer" },
    });
    const oldToken = (await body(login)).data.token as string;
    const response = await jsonRequest(t.baseUrl, "/api/v1/auth/password", {
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      headers: { authorization: `Bearer ${oldToken}` },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    const data = (await body(response)).data;
    expect(data.revokedSessions).toBe(1); // the registration cookie session
    const me = (token: string) => jsonRequest(t.baseUrl, "/api/v1/auth/me", { headers: { authorization: `Bearer ${token}` } });
    expect((await me(oldToken)).status).toBe(401);
    expect((await me(data.token)).status).toBe(200);
  });
});
