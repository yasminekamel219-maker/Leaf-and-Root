/*
 * Leaf & Root: live security audit for Chrome DevTools.
 *
 * HOW TO RUN
 *   1. Open the site (e.g. https://leaf-and-root-web-demo.vercel.app/) in Chrome.
 *   2. Run it twice: once signed OUT, once signed IN as a normal user (an admin run is optional).
 *   3. DevTools (F12) -> Console -> paste this whole file -> Enter.
 *   4. Read the table. The full JSON report is copied to your clipboard; paste it back to Claude.
 *
 * SAFETY: read-only. Only GET requests to this site's own origin; nothing is created, changed or
 * deleted, and no cookie or token value is ever printed (only names and lengths).
 */
(async () => {
  const ORIGIN = location.origin;
  const API = `${ORIGIN}/api/v1`;
  const results = [];
  const add = (area, check, status, detail = "") => results.push({ area, check, status, detail });
  const PASS = "PASS", WARN = "WARN", FAIL = "FAIL", INFO = "INFO";
  // The Vercel toolbar is injected only for people signed in to Vercel (project members); it is not
  // part of the app, so its script, cookies and storage keys are reported as INFO, not as problems.
  const VERCEL_TOOLBAR = /^(__?vercel|_vt|vc-|vercel-toolbar|tool-used-this-session)/i;
  const isToolbarUrl = (u) => /^https://vercel.live//.test(u);

  async function get(url, init = {}) {
    try {
      const response = await fetch(url, { credentials: "same-origin", cache: "no-store", redirect: "manual", ...init });
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: response.status, headers: response.headers, text, json, type: response.headers.get("content-type") || "" };
    } catch (error) {
      return { status: 0, headers: new Headers(), text: String(error), json: null, type: "" };
    }
  }

  /** Recursively finds keys that must never reach a browser. */
  const FORBIDDEN = /^(password|passwordHash|tokenHash|hash|salt|secret|apiKey|role)$/i;
  function forbiddenKeys(value, path = "$", found = []) {
    if (Array.isArray(value)) value.forEach((v, i) => forbiddenKeys(v, `${path}[${i}]`, found));
    else if (value && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) {
        if (FORBIDDEN.test(key)) found.push(`${path}.${key}`);
        forbiddenKeys(v, `${path}.${key}`, found);
      }
    }
    return found;
  }
  function emails(value, found = new Set()) {
    if (typeof value === "string") (value.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || []).forEach((e) => found.add(e.toLowerCase()));
    else if (value && typeof value === "object") Object.values(value).forEach((v) => emails(v, found));
    return found;
  }
  const LEAK = /(\bat [\w.<>]+ \(|PrismaClient|prisma\.|node_modules|SELECT .* FROM|"stack"|ECONNREFUSED|postgres(ql)?:\/\/)/i;

  // ---------- 1. Security headers ----------
  const page = await get(`${ORIGIN}/`);
  const api = await get(`${API}/health`);
  const wanted = {
    "content-security-policy": "Content-Security-Policy",
    "x-frame-options": "X-Frame-Options",
    "x-content-type-options": "X-Content-Type-Options",
    "strict-transport-security": "Strict-Transport-Security",
    "referrer-policy": "Referrer-Policy",
  };
  for (const [name, label] of Object.entries(wanted)) {
    for (const [where, res] of [["page", page], ["api", api]]) {
      const value = res.headers.get(name);
      add("headers", `${label} (${where})`, value ? PASS : FAIL, value ? value.slice(0, 90) : "missing");
    }
  }
  const csp = page.headers.get("content-security-policy") || "";
  if (csp) {
    add("headers", "CSP blocks framing", /frame-ancestors 'none'|frame-ancestors 'self'/.test(csp) ? PASS : WARN);
    add("headers", "CSP has no unsafe-inline/eval scripts", /script-src[^;]*'unsafe-(inline|eval)'/.test(csp) ? FAIL : PASS);
  }
  const powered = api.headers.get("x-powered-by");
  add("headers", "API hides X-Powered-By", powered ? WARN : PASS, powered || "");

  // ---------- 2. Browser storage and cookies ----------
  const allCookies = document.cookie.split(";").map((c) => c.trim().split("=")[0]).filter(Boolean);
  const jsCookies = allCookies.filter((n) => !VERCEL_TOOLBAR.test(n));
  if (allCookies.length > jsCookies.length) add("storage", "Vercel toolbar cookies (not the app)", INFO, allCookies.filter((n) => VERCEL_TOOLBAR.test(n)).join(", "));
  const sessionVisible = jsCookies.some((n) => /leaf_root_session/i.test(n));
  add("storage", "Session cookie hidden from JavaScript (HttpOnly)", sessionVisible ? FAIL : PASS,
    jsCookies.length ? `JS-visible cookies: ${jsCookies.join(", ")}` : "no JS-visible cookies");
  const tokenLike = /^(eyJ[\w-]+\.[\w-]+\.[\w-]+|[A-Za-z0-9_-]{32,})$/;
  for (const [label, store] of [["localStorage", localStorage], ["sessionStorage", sessionStorage]]) {
    const keys = Object.keys(store).filter((k) => !VERCEL_TOOLBAR.test(k));
    const risky = keys.filter((k) => tokenLike.test(store.getItem(k) || "") || /token|session|auth|password/i.test(k));
    add("storage", `${label} holds no tokens`, risky.length ? FAIL : PASS,
      keys.length ? `keys: ${keys.join(", ")}${risky.length ? ` | suspicious: ${risky.join(", ")}` : ""}` : "empty");
  }

  // ---------- 3. Page content and loaded resources ----------
  const scripts = [...document.scripts];
  const externalScripts = scripts.filter((s) => s.src && new URL(s.src).origin !== ORIGIN && !isToolbarUrl(s.src)).map((s) => s.src);
  add("page", "No third-party scripts", externalScripts.length ? WARN : PASS, externalScripts.join(", "));
  const inline = scripts.filter((s) => !s.src && s.textContent.trim()).length;
  add("page", "No inline <script> blocks", inline ? WARN : PASS, `${inline} inline`);
  const unsafeLinks = [...document.querySelectorAll('a[target="_blank"]')].filter((a) => !/noopener|noreferrer/.test(a.rel));
  add("page", "target=_blank links use rel=noopener", unsafeLinks.length ? WARN : PASS, unsafeLinks.map((a) => a.href).slice(0, 5).join(", "));
  const externalForms = [...document.forms].filter((f) => f.getAttribute("action") && new URL(f.action, ORIGIN).origin !== ORIGIN);
  add("page", "Forms post only to this site", externalForms.length ? FAIL : PASS, externalForms.map((f) => f.action).join(", "));
  add("page", "No iframes", document.querySelectorAll("iframe").length ? WARN : PASS);

  const resources = performance.getEntriesByType("resource");
  const http = resources.filter((r) => r.name.startsWith("http:"));
  add("network", "No insecure http:// resources (mixed content)", http.length ? FAIL : PASS, http.map((r) => r.name).slice(0, 5).join(", "));
  const thirdParty = [...new Set(resources.map((r) => new URL(r.name).origin).filter((o) => o !== ORIGIN && !isToolbarUrl(o + "/")))];
  add("network", "Third-party origins contacted", INFO, thirdParty.join(", ") || "none");
  // The first API call after idle can include a cold start; flag only calls slower than 3 s.
  const slow = resources.filter((r) => r.name.includes("/api/") && r.duration > 3000)
    .map((r) => `${new URL(r.name).pathname} ${Math.round(r.duration)}ms`);
  add("network", "API calls slower than 3 s", slow.length ? WARN : PASS, slow.join(", "));

  // ---------- 4. Files that must not be public ----------
  const jsFiles = [...new Set(resources.map((r) => r.name).filter((n) => n.startsWith(ORIGIN) && /\.js(\?|$)/.test(n)))];
  for (const file of jsFiles.slice(0, 5)) {
    const map = await get(`${file.split("?")[0]}.map`);
    const exposed = map.status === 200 && map.type.includes("json");
    add("exposure", `Source map not public: ${new URL(file).pathname}`, exposed ? WARN : PASS, exposed ? "source code readable" : `status ${map.status}`);
  }
  const sensitive = ["/.env", "/.env.local", "/server/.env", "/.git/config", "/package.json", "/vercel.json",
    "/.vercel/project.json", "/api/v1/docs", "/api/docs", "/api/v1/docs-json", "/api/v1/swagger.json"];
  for (const path of sensitive) {
    const res = await get(`${ORIGIN}${path}`);
    const isSpaShell = res.type.includes("text/html") && /<div id="root">/.test(res.text);
    const exposed = res.status === 200 && !isSpaShell;
    add("exposure", `Not public: ${path}`, exposed ? FAIL : PASS,
      exposed ? `200 ${res.type} (${res.text.length} bytes)` : isSpaShell ? "app shell only" : `status ${res.status}`);
  }

  // ---------- 5. API: identity, leaks, authorization ----------
  const session = await get(`${API}/auth/session`);
  const me = session.json?.data?.user || null;
  const isAdmin = !!session.json?.data?.isAdmin;
  add("api", "Signed-in state", INFO, me ? `signed in as ${me.name}${isAdmin ? " (admin)" : ""}` : "signed out");

  const own = me ? me.email.toLowerCase() : null;
  const endpoints = ["/auth/session", "/integrations/status", "/products?limit=50", "/categories?limit=100", "/blogs?limit=50"];
  if (me) endpoints.push("/auth/me", "/users/me", "/auth/sessions", "/plants?limit=100", "/care-tasks?limit=100", "/cart",
    "/orders?limit=100", "/notifications?limit=100", "/community/posts?limit=100");
  for (const path of endpoints) {
    const res = await get(`${API}${path}`);
    const keys = res.json ? forbiddenKeys(res.json) : [];
    const foreign = [...emails(res.json || {})].filter((e) => e !== own);
    const tokenInBody = /"(token|tokenHash)"\s*:\s*"/.test(res.text);
    const bad = keys.length || foreign.length || tokenInBody;
    add("api-leaks", `GET ${path}`, res.status >= 500 || bad ? FAIL : PASS,
      `status ${res.status}${keys.length ? ` | sensitive keys: ${keys.join(", ")}` : ""}${foreign.length ? ` | other users' emails: ${foreign.length}` : ""}${tokenInBody ? " | token in body" : ""}`);
  }

  for (const path of ["/admin/users?limit=1", "/admin/audit-logs?limit=1", "/admin/orders?limit=1", "/admin/products?limit=1", "/admin/blogs?limit=1"]) {
    const res = await get(`${API}${path}`);
    if (isAdmin) add("authz", `Admin route ${path}`, res.status === 200 ? PASS : WARN, `status ${res.status} (you are admin)`);
    else add("authz", `Admin route blocked: ${path}`, res.status === (me ? 403 : 401) ? PASS : FAIL, `status ${res.status}`);
  }
  if (!me) {
    for (const path of ["/plants", "/cart", "/orders", "/notifications", "/community/posts", "/auth/sessions", "/users/me"]) {
      const res = await get(`${API}${path}`);
      add("authz", `Guest blocked: ${path}`, res.status === 401 ? PASS : FAIL, `status ${res.status}`);
    }
  } else {
    // A random id stands in for "another user's" record: it must look exactly like a missing one.
    const randomId = crypto.randomUUID();
    for (const path of [`/plants/${randomId}`, `/orders/${randomId}`, `/plants/${randomId}/care-tasks`]) {
      const res = await get(`${API}${path}`);
      add("authz", `Unknown id gives 404: ${path.replace(randomId, "<random>")}`, res.status === 404 ? PASS : WARN, `status ${res.status}`);
    }
  }

  // ---------- 6. Error handling does not leak internals ----------
  for (const path of ["/plants/not-a-uuid", "/products?limit=abc", "/products?unknown=1", "/does-not-exist", "/blogs/no-such-article"]) {
    const res = await get(`${API}${path}`);
    const leak = LEAK.test(res.text);
    add("errors", `Clean error for ${path}`, res.status >= 500 || leak ? FAIL : PASS, `status ${res.status}${leak ? " | internal details in body" : ""}`);
  }

  // ---------- Report ----------
  const order = { FAIL: 0, WARN: 1, INFO: 2, PASS: 3 };
  results.sort((a, b) => order[a.status] - order[b.status]);
  const summary = results.reduce((acc, r) => ((acc[r.status] = (acc[r.status] || 0) + 1), acc), {});
  console.log(`%cLeaf & Root live audit: ${JSON.stringify(summary)}`, "font-weight:bold;font-size:14px");
  console.table(results);
  const report = { site: ORIGIN, when: new Date().toISOString(), signedIn: !!me, isAdmin, summary, results };
  window.__leafAudit = report;
  if (typeof copy === "function") { copy(JSON.stringify(report, null, 2)); console.log("Report copied to clipboard. Paste it back to Claude."); }
  else console.log("Report saved in window.__leafAudit");
  return summary;
})();
