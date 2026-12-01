import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerAdmin, registerUser, type TestApp, startTestApp } from "../test/http.js";

type User = Awaited<ReturnType<typeof registerUser>>;
type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;

describe("plants: provisional soft delete and restore", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let alice: User;
  let bob: User;

  const plant = async (owner: User, name = `Fern ${randomUUID().slice(0, 6)}`) =>
    (await body(await api("/plants", { as: owner, body: { name } }))).data.plant as Json;
  const del = (as: User, id: string) => api(`/plants/${id}`, { as, method: "DELETE" });
  const restore = (as: User, id: string) => api(`/plants/${id}/restore`, { as, method: "POST" });

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
    alice = await registerUser(t.baseUrl, "Alice Delete");
    bob = await registerUser(t.baseUrl, "Bob Delete");
  });
  afterAll(() => t.close());

  it("requires a session", async () => {
    expect((await api(`/plants/${randomUUID()}`, { method: "DELETE" })).status).toBe(401);
    expect((await api(`/plants/${randomUUID()}/restore`, { method: "POST" })).status).toBe(401);
  });

  it("hides a deleted plant everywhere, keeps it (and its care tasks) in the database, and 404s a repeat delete", async () => {
    const p = await plant(alice);
    const taskResponse = await api(`/plants/${p.id}/care-tasks`, { as: alice, body: { title: "Water" } });
    const careTask = (await body(taskResponse)).data.task;

    expect((await del(alice, p.id)).status).toBe(204);
    expect((await del(alice, p.id)).status).toBe(404);

    expect((await api(`/plants/${p.id}`, { as: alice })).status).toBe(404);
    expect((await api(`/plants/${p.id}`, { as: alice, method: "PATCH", body: { name: "Ghost" } })).status).toBe(404);
    expect((await body(await api("/plants?limit=100", { as: alice }))).data.plants.map((x: Json) => x.id)).not.toContain(p.id);
    expect((await api(`/plants/${p.id}/care-tasks`, { as: alice })).status).toBe(404);
    expect((await api(`/plants/${p.id}/care-tasks`, { as: alice, body: { title: "New" } })).status).toBe(404);
    expect((await body(await api("/care-tasks?limit=100", { as: alice }))).data.tasks.map((x: Json) => x.id)).not.toContain(careTask.id);

    const row = await t.prisma.plant.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.deletedAt).toBeInstanceOf(Date);
    expect(row.name).toBe(p.name);
    expect(await t.prisma.careTask.findUnique({ where: { id: careTask.id } })).not.toBeNull();
  });

  it("lists deleted plants with deletedAt so they can be restored, and restores them with their care tasks", async () => {
    const p = await plant(alice);
    const careTask = (await body(await api(`/plants/${p.id}/care-tasks`, { as: alice, body: { title: "Prune" } }))).data.task;
    await del(alice, p.id);

    const trash = await body(await api("/plants?deleted=true&limit=100", { as: alice }));
    const listed = trash.data.plants.find((x: Json) => x.id === p.id);
    expect(listed.deletedAt).toEqual(expect.any(String));
    expect((await api("/plants?deleted=false", { as: alice })).status).toBe(422);

    const restored = await restore(alice, p.id);
    expect(restored.status).toBe(200);
    const restoredPlant = (await body(restored)).data.plant;
    expect(restoredPlant).toMatchObject({ id: p.id, name: p.name });
    expect(restoredPlant).not.toHaveProperty("deletedAt");
    expect((await api(`/plants/${p.id}/care-tasks/${careTask.id}`, { as: alice })).status).toBe(200);
    expect((await restore(alice, p.id)).status).toBe(200); // idempotent on an active plant
    expect((await t.prisma.plant.findUniqueOrThrow({ where: { id: p.id } })).deletedAt).toBeNull();
  });

  it("is owner-only: other users and admins cannot delete, see in trash, or restore", async () => {
    const admin = await registerAdmin(t, "Delete Admin");
    const p = await plant(alice);
    for (const intruder of [bob, admin]) {
      expect((await del(intruder, p.id)).status).toBe(404);
    }
    expect((await t.prisma.plant.findUniqueOrThrow({ where: { id: p.id } })).deletedAt).toBeNull();

    await del(alice, p.id);
    for (const intruder of [bob, admin]) {
      expect((await restore(intruder, p.id)).status).toBe(404);
      const trash = await body(await api("/plants?deleted=true&limit=100", { as: intruder }));
      expect(trash.data.plants.map((x: Json) => x.id)).not.toContain(p.id);
    }
    expect((await t.prisma.plant.findUniqueOrThrow({ where: { id: p.id } })).deletedAt).not.toBeNull();
    expect((await restore(alice, randomUUID())).status).toBe(404);
    expect((await restore(alice, "nope")).status).toBe(404);
  });

  it("counts only active plants in the normal listing", async () => {
    const owner = await registerUser(t.baseUrl, "Counter");
    const a = await plant(owner);
    await plant(owner);
    await del(owner, a.id);
    expect((await body(await api("/plants", { as: owner }))).meta.total).toBe(1);
    expect((await body(await api("/plants?deleted=true", { as: owner }))).meta.total).toBe(1);
  });
});
