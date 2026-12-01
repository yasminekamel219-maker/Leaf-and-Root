import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerAdmin, registerUser, type TestApp, startTestApp } from "../test/http.js";

type User = Awaited<ReturnType<typeof registerUser>>;
type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;

describe("care tasks", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let alice: User;
  let bob: User;

  const plant = async (owner: User, name = "Monstera") =>
    (await body(await api("/plants", { as: owner, body: { name } }))).data.plant as Json;
  const task = async (owner: User, plantId: string, data: Json = {}) => {
    const response = await api(`/plants/${plantId}/care-tasks`, { as: owner, body: { title: "Water", ...data } });
    expect(response.status).toBe(201);
    return (await body(response)).data.task as Json;
  };
  const path = (plantId: string, taskId?: string, suffix = "") =>
    `/plants/${plantId}/care-tasks${taskId ? `/${taskId}` : ""}${suffix}`;

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
    alice = await registerUser(t.baseUrl, "Alice Care");
    bob = await registerUser(t.baseUrl, "Bob Care");
  });
  afterAll(() => t.close());

  it.each([
    ["GET", "/care-tasks"],
    ["POST", `/plants/${randomUUID()}/care-tasks`],
    ["GET", `/plants/${randomUUID()}/care-tasks`],
    ["PATCH", `/plants/${randomUUID()}/care-tasks/${randomUUID()}`],
    ["POST", `/plants/${randomUUID()}/care-tasks/${randomUUID()}/complete`],
  ])("%s %s → 401 without a session", async (method, p) => {
    expect((await api(p, { method, body: method === "GET" ? undefined : {} })).status).toBe(401);
  });

  it("creates a task with the user's own due date, stored as the same instant", async () => {
    const p = await plant(alice);
    const created = await task(alice, p.id, {
      type: "WATERING",
      title: "  Deep water  ",
      notes: "Use rainwater",
      dueAt: "2027-01-05T09:00:00+02:00",
    });
    expect(created).toMatchObject({
      plantId: p.id,
      type: "WATERING",
      title: "Deep water",
      notes: "Use rainwater",
      dueAt: "2027-01-05T07:00:00.000Z",
      completedAt: null,
      completionNote: null,
    });
    const row = await t.prisma.careTask.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.dueAt?.toISOString()).toBe("2027-01-05T07:00:00.000Z");
    expect((await task(alice, p.id)).type).toBe("OTHER");
  });

  it.each([
    ["a missing title", { title: undefined }],
    ["a blank title", { title: "   " }],
    ["a long title", { title: "x".repeat(121) }],
    ["an unknown type", { type: "MAGIC" }],
    ["a due date without offset", { dueAt: "2027-01-05T09:00:00" }],
    ["a non-date due date", { dueAt: "tomorrow" }],
    ["a client completedAt", { completedAt: new Date().toISOString() }],
    ["a client plantId", { plantId: randomUUID() }],
    ["a userId", { userId: randomUUID() }],
  ])("rejects %s with 422", async (_label, override) => {
    const p = await plant(alice);
    expect((await api(path(p.id), { as: alice, body: { title: "Water", ...override } })).status).toBe(422);
    expect(await t.prisma.careTask.count({ where: { plantId: p.id } })).toBe(0);
  });

  it("isolates users: no create, read, list, edit or complete on someone else's plant", async () => {
    const p = await plant(alice);
    const own = await task(alice, p.id, { title: "Alice task" });
    const admin = await registerAdmin(t, "Care Admin");

    for (const intruder of [bob, admin]) {
      expect((await api(path(p.id), { as: intruder, body: { title: "Intruder" } })).status).toBe(404);
      expect((await api(path(p.id), { as: intruder })).status).toBe(404);
      expect((await api(path(p.id, own.id), { as: intruder })).status).toBe(404);
      expect((await api(path(p.id, own.id), { as: intruder, method: "PATCH", body: { title: "Hijack" } })).status).toBe(404);
      expect((await api(path(p.id, own.id, "/complete"), { as: intruder, method: "POST" })).status).toBe(404);
      expect((await body(await api("/care-tasks?limit=100", { as: intruder }))).data.tasks.map((x: Json) => x.id)).not.toContain(own.id);
    }
    // Bob addressing Alice's task through his own plant id fails too.
    const bobPlant = await plant(bob);
    expect((await api(path(bobPlant.id, own.id), { as: bob })).status).toBe(404);
    expect(await t.prisma.careTask.findUniqueOrThrow({ where: { id: own.id } })).toMatchObject({
      title: "Alice task",
      completedAt: null,
    });
    expect(await t.prisma.careTask.count({ where: { title: "Intruder" } })).toBe(0);
  });

  it("edits pending tasks, clears optional fields with null, and rejects empty updates", async () => {
    const p = await plant(alice);
    const created = await task(alice, p.id, { notes: "x", dueAt: "2027-02-01T00:00:00Z" });
    const updated = await body(
      await api(path(p.id, created.id), { as: alice, method: "PATCH", body: { title: "Mist", notes: null, dueAt: null } }),
    );
    expect(updated.data.task).toMatchObject({ title: "Mist", notes: null, dueAt: null });
    expect((await api(path(p.id, created.id), { as: alice, method: "PATCH", body: {} })).status).toBe(422);
  });

  it("completes once, keeps the first record, and blocks later edits", async () => {
    const p = await plant(alice);
    const created = await task(alice, p.id);
    const done = await api(path(p.id, created.id, "/complete"), { as: alice, method: "POST", body: { note: "Soil was dry" } });
    expect(done.status).toBe(200);
    const first = (await body(done)).data.task;
    expect(first.completedAt).not.toBeNull();
    expect(first.completionNote).toBe("Soil was dry");

    const again = await api(path(p.id, created.id, "/complete"), { as: alice, method: "POST", body: { note: "Changed" } });
    expect(again.status).toBe(409);
    expect((await body(again)).error.code).toBe("ALREADY_COMPLETED");
    const edit = await api(path(p.id, created.id), { as: alice, method: "PATCH", body: { title: "Rewrite history" } });
    expect(edit.status).toBe(409);
    expect((await body(edit)).error.code).toBe("TASK_COMPLETED");

    const row = await t.prisma.careTask.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.completedAt?.toISOString()).toBe(first.completedAt);
    expect(row).toMatchObject({ completionNote: "Soil was dry", title: "Water" });
  });

  it("completes concurrently exactly once", async () => {
    const p = await plant(alice);
    const created = await task(alice, p.id);
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => api(path(p.id, created.id, "/complete"), { as: alice, method: "POST" })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
  });

  it("filters pending vs completed (care history) with stable ordering and pagination", async () => {
    const p = await plant(alice);
    const later = await task(alice, p.id, { title: "Later", dueAt: "2027-03-02T00:00:00Z" });
    const undated = await task(alice, p.id, { title: "Undated" });
    const sooner = await task(alice, p.id, { title: "Sooner", dueAt: "2027-03-01T00:00:00Z" });
    const doneA = await task(alice, p.id, { title: "Done A" });
    const doneB = await task(alice, p.id, { title: "Done B" });
    await api(path(p.id, doneA.id, "/complete"), { as: alice, method: "POST" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await api(path(p.id, doneB.id, "/complete"), { as: alice, method: "POST" });

    const pending = await body(await api(`${path(p.id)}?status=pending`, { as: alice }));
    expect(pending.data.tasks.map((x: Json) => x.id)).toEqual([sooner.id, later.id, undated.id]);
    const history = await body(await api(`${path(p.id)}?status=completed`, { as: alice }));
    expect(history.data.tasks.map((x: Json) => x.id)).toEqual([doneB.id, doneA.id]);
    const page = await body(await api(`${path(p.id)}?limit=2&offset=1`, { as: alice }));
    expect(page.meta).toEqual({ total: 5, limit: 2, offset: 1 });
    expect(page.data.tasks[0].plant).toEqual({ id: p.id, name: "Monstera" });

    const all = await body(await api("/care-tasks?status=pending&limit=100", { as: alice }));
    expect(all.data.tasks.map((x: Json) => x.id)).toEqual(expect.arrayContaining([sooner.id, later.id, undated.id]));
    expect((await api(`${path(p.id)}?status=late`, { as: alice })).status).toBe(422);
  });

  it("answers 404 for missing or malformed ids and keeps referential integrity in the database", async () => {
    const p = await plant(alice);
    expect((await api(path(randomUUID()), { as: alice, body: { title: "x" } })).status).toBe(404);
    expect((await api(path("nope"), { as: alice })).status).toBe(404);
    expect((await api(path(p.id, "nope"), { as: alice })).status).toBe(404);
    const created = await task(alice, p.id);
    await expect(t.prisma.plant.delete({ where: { id: p.id } })).rejects.toThrow();
    await expect(
      t.prisma.careTask.update({ where: { id: created.id }, data: { completionNote: "no completion" } }),
    ).rejects.toThrow();
  });
});
