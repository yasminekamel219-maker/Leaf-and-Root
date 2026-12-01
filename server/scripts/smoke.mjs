#!/usr/bin/env node
// Leaf & Root API demo / smoke test. Uses only synthetic data (example.com addresses) and plain HTTP.
//
//   BASE_URL=http://localhost:3001 node server/scripts/smoke.mjs
//   BASE_URL=... ADMIN_EMAIL=... ADMIN_PASSWORD=... node server/scripts/smoke.mjs   # adds admin/commerce steps
//
// The admin account must already exist and have been promoted by an operator (see server/README.md).
// Never point this at a database holding real users: it creates demo accounts, plants, posts and orders.
// AI, chatbot and IoT are expected to report "not configured"; the script checks that honestly.

const BASE = (process.env.BASE_URL ?? "http://localhost:3001").replace(/\/$/, "");
const API = `${BASE}/api/v1`;
const run = Math.random().toString(36).slice(2, 8);
const PASSWORD = `demo passphrase ${run}`;
let failures = 0;

function check(name, condition, detail = "") {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${condition || !detail ? "" : `  (${detail})`}`);
  if (!condition) failures += 1;
}

async function call(path, { method, body, cookie, bearer, headers = {} } = {}) {
  const response = await fetch(`${API}${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: response.status, json, setCookie: response.headers.get("set-cookie") ?? "" };
}

async function register(label) {
  const email = `demo-${label}-${run}@example.com`;
  const result = await call("/auth/register", { body: { email, password: PASSWORD, name: `Demo ${label}` } });
  check(`register ${label}`, result.status === 201, `status ${result.status}`);
  return { email, cookie: result.setCookie.split(";", 1)[0], id: result.json?.data?.user?.id };
}

async function main() {
  console.log(`Leaf & Root smoke test against ${API} (run ${run})\n`);

  check("health", (await call("/health")).status === 200);
  const status = await call("/integrations/status");
  check("integrations honestly report not configured", status.status === 200 &&
    Object.values(status.json.data.integrations).every((c) => c.available === false));

  // --- accounts
  const alice = await register("alice");
  const bob = await register("bob");
  check("current user", (await call("/auth/me", { cookie: alice.cookie })).json?.data?.user?.email === alice.email);
  const bobPhone = await call("/auth/login", { body: { email: bob.email, password: PASSWORD }, headers: { "x-auth-transport": "bearer" } });
  check("login (bearer transport)", bobPhone.status === 200 && typeof bobPhone.json?.data?.token === "string");
  check("sessions listed without tokens", (await call("/auth/sessions", { cookie: bob.cookie })).json?.data?.sessions?.length === 2);
  check("logout", (await call("/auth/logout", { method: "POST", bearer: bobPhone.json.data.token })).status === 204);
  check("logged-out token rejected", (await call("/auth/me", { bearer: bobPhone.json.data.token })).status === 401);

  // --- plants and care
  const plant = (await call("/plants", { cookie: alice.cookie, body: { name: "Demo Monstera", location: "Window" } })).json?.data?.plant;
  check("create plant", Boolean(plant?.id));
  check("list plants", (await call("/plants", { cookie: alice.cookie })).json?.meta?.total === 1);
  check("edit plant", (await call(`/plants/${plant.id}`, { method: "PATCH", cookie: alice.cookie, body: { notes: "Likes humidity" } })).status === 200);
  check("other user cannot read the plant", (await call(`/plants/${plant.id}`, { cookie: bob.cookie })).status === 404);
  const task = (await call(`/plants/${plant.id}/care-tasks`, {
    cookie: alice.cookie,
    body: { type: "WATERING", title: "Water", dueAt: new Date(Date.now() + 86_400_000).toISOString() },
  })).json?.data?.task;
  check("create care task", Boolean(task?.id));
  check("complete care task", (await call(`/plants/${plant.id}/care-tasks/${task.id}/complete`, { method: "POST", cookie: alice.cookie, body: { note: "Done" } })).status === 200);
  check("care history", (await call(`/plants/${plant.id}/care-tasks?status=completed`, { cookie: alice.cookie })).json?.meta?.total === 1);
  check("soft delete plant", (await call(`/plants/${plant.id}`, { method: "DELETE", cookie: alice.cookie })).status === 204);
  check("restore plant", (await call(`/plants/${plant.id}/restore`, { method: "POST", cookie: alice.cookie })).status === 200);

  // --- community
  const post = (await call("/community/posts", { cookie: alice.cookie, body: { content: "My monstera has a new leaf!" } })).json?.data?.post;
  check("create community post", Boolean(post?.id));
  check("comment by another user", (await call(`/community/posts/${post.id}/comments`, { cookie: bob.cookie, body: { content: "Congrats!" } })).status === 201);
  check("like post", (await call(`/community/posts/${post.id}/like`, { method: "PUT", cookie: bob.cookie })).status === 204);
  const notes = (await call("/notifications", { cookie: alice.cookie })).json?.data?.notifications ?? [];
  check("comment notification", notes.some((n) => n.type === "POST_COMMENTED"));

  // --- security spot checks
  check("unauthenticated request rejected", (await call("/plants")).status === 401);
  check("ordinary user blocked from admin", (await call("/admin/products", { cookie: alice.cookie })).status === 403);
  check("cross-site write blocked (CSRF)", (await call("/auth/logout", { method: "POST", headers: { origin: "https://evil.example.com", "sec-fetch-site": "cross-site" } })).status === 403);
  check("chatbot honestly unavailable", (await call("/chatbot/messages", { cookie: alice.cookie, body: { message: "Why yellow leaves?" } })).status === 503);
  check("public blog list", (await call("/blogs")).status === 200);

  // --- admin and commerce (needs a pre-promoted admin)
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const login = await call("/auth/login", { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
    const admin = login.setCookie.split(";", 1)[0];
    check("admin login", login.status === 200);
    const category = (await call("/admin/categories", { cookie: admin, body: { name: `Demo Planters ${run}` } })).json?.data?.category;
    check("admin creates category", Boolean(category?.id));
    const product = (await call("/admin/products", { cookie: admin, body: { name: "Demo Terracotta Pot", priceCents: 2800, categoryId: category.id } })).json?.data?.product;
    check("admin creates product", Boolean(product?.id));
    check("public product browsing", (await call(`/products?categoryId=${category.id}`)).json?.meta?.total === 1);
    check("add to cart", (await call("/cart/items", { cookie: alice.cookie, body: { productId: product.id, quantity: 2 } })).json?.data?.cart?.subtotalCents === 5600);
    const order = (await call("/orders", { method: "POST", cookie: alice.cookie })).json?.data?.order;
    check("checkout (no payment)", order?.status === "PLACED" && order?.totalCents === 5600);
    check("admin moves order to PROCESSING", (await call(`/admin/orders/${order.id}/status`, { method: "PATCH", cookie: admin, body: { status: "PROCESSING" } })).status === 200);
    check("buyer tracks order", (await call(`/orders/${order.id}`, { cookie: alice.cookie })).json?.data?.order?.status === "PROCESSING");
    const types = ((await call("/notifications", { cookie: alice.cookie })).json?.data?.notifications ?? []).map((n) => n.type);
    check("order notifications", types.includes("ORDER_PLACED") && types.includes("ORDER_STATUS_CHANGED"));
    check("audit trail", ((await call(`/admin/audit-logs?entityId=${product.id}`, { cookie: admin })).json?.data?.logs ?? []).length === 1);
  } else {
    console.log("SKIP  admin and commerce steps (set ADMIN_EMAIL and ADMIN_PASSWORD for a promoted admin)");
  }

  console.log(`\n${failures === 0 ? "All checks passed" : `${failures} check(s) failed`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("Smoke test aborted:", error.message);
  process.exit(1);
});
