import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerAdmin, registerUser, type TestApp, startTestApp } from "../test/http.js";

type User = Awaited<ReturnType<typeof registerUser>>;
type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;
const slug = () => `care-guide-${randomUUID().slice(0, 8)}`;

describe("blogs: admin authoring and public visibility", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let admin: User;
  let alice: User;

  const create = async (data: Json = {}) => {
    const response = await api("/admin/blogs", {
      as: admin,
      body: { slug: slug(), title: "Watering basics", content: "Water when the top soil is dry.", ...data },
    });
    expect(response.status).toBe(201);
    return (await body(response)).data.post as Json;
  };

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
    admin = await registerAdmin(t, "Editor Admin");
    alice = await registerUser(t.baseUrl, "Alice Reader");
  });
  afterAll(() => t.close());

  it("creates a draft by default, invisible to the public by slug and in the list", async () => {
    const post = await create();
    expect(post).toMatchObject({ status: "DRAFT", publishedAt: null, author: { id: admin.id, name: "Editor Admin" } });
    expect(post.author).not.toHaveProperty("email");

    expect((await api(`/blogs/${post.slug}`)).status).toBe(404);
    expect((await api(`/blogs/${post.slug}`, { as: alice })).status).toBe(404);
    const list = await body(await api("/blogs?limit=100"));
    expect(list.data.posts.map((p: Json) => p.id)).not.toContain(post.id);
  });

  it("publishes, shows publicly with content, then unpublishes and hides again", async () => {
    const post = await create();
    const published = await body(
      await api(`/admin/blogs/${post.id}`, { as: admin, method: "PATCH", body: { status: "PUBLISHED" } }),
    );
    expect(published.data.post.status).toBe("PUBLISHED");
    expect(published.data.post.publishedAt).not.toBeNull();

    const detail = await body(await api(`/blogs/${post.slug}`));
    expect(detail.data.post).toMatchObject({ id: post.id, content: "Water when the top soil is dry." });
    expect(detail.data.post).not.toHaveProperty("status");
    const list = await body(await api("/blogs?limit=100"));
    const summary = list.data.posts.find((p: Json) => p.id === post.id);
    expect(summary).toBeDefined();
    expect(summary).not.toHaveProperty("content");

    await api(`/admin/blogs/${post.id}`, { as: admin, method: "PATCH", body: { status: "DRAFT" } });
    expect((await api(`/blogs/${post.slug}`)).status).toBe(404);
    expect((await t.prisma.blogPost.findUniqueOrThrow({ where: { id: post.id } })).publishedAt).toBeNull();
  });

  it("keeps publishedAt when an already-published article is edited", async () => {
    const post = await create({ status: "PUBLISHED" });
    const before = (await t.prisma.blogPost.findUniqueOrThrow({ where: { id: post.id } })).publishedAt;
    await api(`/admin/blogs/${post.id}`, { as: admin, method: "PATCH", body: { title: "Watering, revised", status: "PUBLISHED" } });
    const after = await t.prisma.blogPost.findUniqueOrThrow({ where: { id: post.id } });
    expect(after.title).toBe("Watering, revised");
    expect(after.publishedAt).toEqual(before);
  });

  it("rejects a duplicate slug with 409", async () => {
    const post = await create();
    const response = await api("/admin/blogs", { as: admin, body: { slug: post.slug, title: "Copy", content: "Copy" } });
    expect(response.status).toBe(409);
    expect((await body(response)).error.code).toBe("SLUG_TAKEN");
  });

  it.each([
    ["an upper-case slug", { slug: "Bad-Slug" }],
    ["a slug with spaces", { slug: "bad slug" }],
    ["empty content", { content: "  " }],
    ["a client-set author", { authorId: randomUUID() }],
    ["a client-set publishedAt", { publishedAt: new Date().toISOString() }],
    ["an invalid status", { status: "ARCHIVED" }],
  ])("rejects %s with 422", async (_label, override) => {
    const response = await api("/admin/blogs", {
      as: admin,
      body: { slug: slug(), title: "T", content: "C", ...override },
    });
    expect(response.status).toBe(422);
  });

  it("forbids ordinary users from authoring and from the admin listing (drafts stay private)", async () => {
    const post = await create();
    expect((await api("/admin/blogs", { as: alice, body: { slug: slug(), title: "T", content: "C" } })).status).toBe(403);
    expect((await api(`/admin/blogs/${post.id}`, { as: alice, method: "PATCH", body: { title: "Hacked" } })).status).toBe(403);
    expect((await api(`/admin/blogs/${post.id}`, { as: alice })).status).toBe(403);
    expect((await api("/admin/blogs", { as: alice })).status).toBe(403);
    expect((await api("/admin/blogs")).status).toBe(401);
    expect((await t.prisma.blogPost.findUniqueOrThrow({ where: { id: post.id } })).title).toBe("Watering basics");
  });

  it("lets admins filter drafts and enforces status/publishedAt consistency in the database", async () => {
    const draft = await create();
    const drafts = await body(await api("/admin/blogs?status=DRAFT&limit=100", { as: admin }));
    expect(drafts.data.posts.every((p: Json) => p.status === "DRAFT")).toBe(true);
    expect(drafts.data.posts.map((p: Json) => p.id)).toContain(draft.id);
    await expect(
      t.prisma.blogPost.update({ where: { id: draft.id }, data: { status: "PUBLISHED" } }),
    ).rejects.toThrow();
  });
});
