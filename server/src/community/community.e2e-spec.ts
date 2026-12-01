import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerAdmin, registerUser, type TestApp, startTestApp } from "../test/http.js";

type User = Awaited<ReturnType<typeof registerUser>>;
type Json = Record<string, any>;
const body = async (response: Response) => (await response.json()) as Json;

describe("community: posts, comments, likes", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let alice: User;
  let bob: User;
  let admin: User;

  const createPost = async (as: User, content = `Hello ${randomUUID()}`) => {
    const response = await api("/community/posts", { as, body: { content } });
    expect(response.status).toBe(201);
    return (await body(response)).data.post as Json;
  };

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
    alice = await registerUser(t.baseUrl, "Alice Gardener");
    bob = await registerUser(t.baseUrl, "Bob Gardener");
    admin = await registerAdmin(t, "Community Admin");
  });
  afterAll(() => t.close());

  it.each([
    ["GET", "/community/posts"],
    ["POST", "/community/posts"],
    ["GET", `/community/posts/${randomUUID()}`],
    ["PATCH", `/community/posts/${randomUUID()}`],
    ["GET", `/community/posts/${randomUUID()}/comments`],
    ["POST", `/community/posts/${randomUUID()}/comments`],
    ["PUT", `/community/posts/${randomUUID()}/like`],
    ["DELETE", `/community/posts/${randomUUID()}/like`],
  ])("%s %s requires authentication (provisional visibility policy)", async (method, path) => {
    const response = await api(path, { method, body: method === "POST" || method === "PATCH" ? { content: "x" } : undefined });
    expect(response.status).toBe(401);
  });

  it("creates a post owned by the session user and shows it to other users without private data", async () => {
    const post = await createPost(alice, "  My monstera has a new leaf  ");
    expect(post).toMatchObject({
      content: "My monstera has a new leaf",
      author: { id: alice.id, name: "Alice Gardener" },
      likeCount: 0,
      commentCount: 0,
      likedByMe: false,
    });

    const asBob = await body(await api(`/community/posts/${post.id}`, { as: bob }));
    expect(asBob.data.post.author).toEqual({ id: alice.id, name: "Alice Gardener" });
    const raw = JSON.stringify(asBob);
    expect(raw).not.toContain(alice.email);
    expect(raw).not.toMatch(/email|role|passwordHash/);

    const list = await body(await api("/community/posts?limit=100", { as: bob }));
    expect(list.data.posts[0].id).toBe(post.id);
    expect(JSON.stringify(list)).not.toContain(alice.email);
  });

  it("ignores attempts to post as someone else (author always comes from the session)", async () => {
    for (const extra of [{ authorId: bob.id }, { author: { id: bob.id } }, { likeCount: 99 }, { id: randomUUID() }]) {
      const response = await api("/community/posts", { as: alice, body: { content: "Spoof", ...extra } });
      expect(response.status).toBe(422);
    }
    expect(await t.prisma.post.count({ where: { content: "Spoof" } })).toBe(0);
  });

  it.each([
    ["empty content", { content: "   " }],
    ["over-long content", { content: "x".repeat(5001) }],
    ["a missing content", {}],
    ["non-string content", { content: 42 }],
  ])("rejects %s with 422", async (_label, payload) => {
    expect((await api("/community/posts", { as: alice, body: payload })).status).toBe(422);
  });

  it("lets only the author edit; other users and admins get 403 and the row is unchanged", async () => {
    const post = await createPost(alice, "Original");
    const edit = await api(`/community/posts/${post.id}`, { as: alice, method: "PATCH", body: { content: "Edited" } });
    expect(edit.status).toBe(200);
    expect((await body(edit)).data.post.content).toBe("Edited");

    for (const intruder of [bob, admin]) {
      const response = await api(`/community/posts/${post.id}`, { as: intruder, method: "PATCH", body: { content: "Hijacked" } });
      expect(response.status).toBe(403);
    }
    const row = await t.prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(row).toMatchObject({ content: "Edited", authorId: alice.id });

    expect((await api(`/community/posts/${randomUUID()}`, { as: alice, method: "PATCH", body: { content: "x" } })).status).toBe(404);
    expect((await api("/community/posts/not-a-uuid", { as: alice, method: "PATCH", body: { content: "x" } })).status).toBe(404);
  });

  it("has no delete endpoint for posts", async () => {
    const post = await createPost(alice);
    expect((await api(`/community/posts/${post.id}`, { as: alice, method: "DELETE" })).status).toBe(404);
    expect(await t.prisma.post.findUnique({ where: { id: post.id } })).not.toBeNull();
  });

  it("adds comments from several users, lists them oldest first with pagination and counts them", async () => {
    const post = await createPost(alice);
    for (const [user, content] of [[bob, "First!"], [alice, "Thanks Bob"], [bob, "Water less"]] as const) {
      const response = await api(`/community/posts/${post.id}/comments`, { as: user, body: { content } });
      expect(response.status).toBe(201);
      expect((await body(response)).data.comment).toMatchObject({ postId: post.id, author: { id: user.id }, content });
    }

    const page1 = await body(await api(`/community/posts/${post.id}/comments?limit=2`, { as: alice }));
    const page2 = await body(await api(`/community/posts/${post.id}/comments?limit=2&offset=2`, { as: alice }));
    expect(page1.meta).toEqual({ total: 3, limit: 2, offset: 0 });
    expect([...page1.data.comments, ...page2.data.comments].map((c: Json) => c.content)).toEqual([
      "First!",
      "Thanks Bob",
      "Water less",
    ]);
    expect(JSON.stringify(page1)).not.toContain(bob.email);
    expect((await body(await api(`/community/posts/${post.id}`, { as: bob }))).data.post.commentCount).toBe(3);
  });

  it("rejects comments on missing posts and invalid comment bodies", async () => {
    const post = await createPost(alice);
    expect((await api(`/community/posts/${randomUUID()}/comments`, { as: bob, body: { content: "Hi" } })).status).toBe(404);
    expect((await api(`/community/posts/${post.id}/comments`, { as: bob, body: { content: "x".repeat(2001) } })).status).toBe(422);
    expect((await api(`/community/posts/${post.id}/comments`, { as: bob, body: { content: "Hi", authorId: alice.id } })).status).toBe(422);
    expect((await api(`/community/posts/${randomUUID()}/comments`, { as: bob })).status).toBe(404);
    expect(await t.prisma.comment.count({ where: { postId: post.id } })).toBe(0);
  });

  it("makes likes idempotent per user, counts them, reports likedByMe per viewer, and unlikes", async () => {
    const post = await createPost(alice);
    for (let i = 0; i < 3; i++) expect((await api(`/community/posts/${post.id}/like`, { as: bob, method: "PUT" })).status).toBe(204);
    await Promise.all([1, 2, 3].map(() => api(`/community/posts/${post.id}/like`, { as: alice, method: "PUT" })));

    expect(await t.prisma.postLike.count({ where: { postId: post.id } })).toBe(2);
    const asBob = (await body(await api(`/community/posts/${post.id}`, { as: bob }))).data.post;
    expect(asBob).toMatchObject({ likeCount: 2, likedByMe: true });

    expect((await api(`/community/posts/${post.id}/like`, { as: bob, method: "DELETE" })).status).toBe(204);
    expect((await api(`/community/posts/${post.id}/like`, { as: bob, method: "DELETE" })).status).toBe(204);
    const after = (await body(await api(`/community/posts/${post.id}`, { as: bob }))).data.post;
    expect(after).toMatchObject({ likeCount: 1, likedByMe: false });
    // Bob's unlike never removed Alice's like.
    expect(await t.prisma.postLike.findUnique({ where: { postId_userId: { postId: post.id, userId: alice.id } } })).not.toBeNull();

    expect((await api(`/community/posts/${randomUUID()}/like`, { as: bob, method: "PUT" })).status).toBe(404);
    expect((await api(`/community/posts/${randomUUID()}/like`, { as: bob, method: "DELETE" })).status).toBe(404);
  });

  it("protects referential integrity: a commented post cannot be deleted underneath its comments", async () => {
    const post = await createPost(alice);
    await api(`/community/posts/${post.id}/comments`, { as: bob, body: { content: "Keep me" } });
    await expect(t.prisma.post.delete({ where: { id: post.id } })).rejects.toThrow();
    await expect(t.prisma.post.create({ data: { authorId: alice.id, content: "" } })).rejects.toThrow();
  });

  it("rejects unbounded pagination", async () => {
    expect((await api("/community/posts?limit=1000", { as: alice })).status).toBe(422);
    expect((await api("/community/posts?offset=-1", { as: alice })).status).toBe(422);
  });
});
