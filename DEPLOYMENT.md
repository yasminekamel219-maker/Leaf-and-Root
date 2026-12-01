# Deploying Leaf & Root at zero cost

**Status on 2026-12-01 (Cairo):** [the existing Vercel frontend](https://leaf-and-root-kohl.vercel.app/) serves
the prototype over HTTPS. Its `/api/v1/health` returns `404`. A public Render API and Neon demo database
are pending. Locally, the production Docker image booted, all 10 migrations applied to fresh PostgreSQL 17,
all 37 smoke checks passed, and Swagger returned `404` in production mode. The same-origin rewrite is
covered by the PostgreSQL integration suite using a local proxy.

**Account setup required:** Sign in to the Render dashboard and connect the public fork using a workspace
with no payment method. The connected Neon organization is on Launch. Connect a Free Neon organization
with room for a new dedicated PostgreSQL 17 demo project. For the existing Vercel project, its owner must
resolve the authorization indicated by the Vercel check on
[upstream PR #2](https://github.com/yasminekamel219-maker/Leaf-and-Root/pull/2). An authenticated personal
Hobby scope is available for a separate fork-based frontend after the Render health endpoint is verified.

Hard rule for this project: **$0 per month, no credit card, no paid plan, no usage-based overage.** Stay on
the free plans below and re-check their current limits on each provider's pricing page before launch
(free-plan terms change).

## 1. Architecture

```
Browser ──HTTPS──▶ Vercel Hobby (React/Vite static build)        https://<app>.vercel.app
                     │  rewrite /api/* (same origin for the browser)
                     ▼
                   Render Free web service (Docker, NestJS API)   https://<service>.onrender.com
                     │  TLS (sslmode=require)
                     ▼
                   Neon Free PostgreSQL (pooled connection for the app, direct one for migrations)
```

Why this shape:

- **Same-origin API calls.** The browser only ever talks to the Vercel domain; Vercel forwards `/api/*` to
  Render. The session cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production, and **host-only** (no
  `Domain`), so the browser stores it for the Vercel domain. No third-party cookies, no tokens in browser
  storage. Verified locally by `server/src/deployment-routing.e2e-spec.ts` (register → me → logout through a
  Host-rewriting proxy; CSRF still blocks cross-site writes).
- **The Vite dev proxy does not exist in production.** `vite.config.ts`'s `/api` proxy only runs in `vite dev`;
  the static build needs the Vercel rewrite above.
- **No paid add-ons.** No Redis, queues, object storage or email provider are used. Rate-limit counters are
  in memory, which is correct for a single free instance.

Free-plan behaviour to expect (verify current terms):

| Provider | Expect |
|---|---|
| Vercel Hobby | [Free for personal, non-commercial use](https://vercel.com/docs/plans/hobby). When usage is exhausted, features generally pause until the limit resets. |
| Render Free web service | [750 free instance hours per month per workspace](https://render.com/docs/free). Sleeps after 15 minutes of inactivity. Without a payment method, bandwidth exhaustion suspends services and build-minute exhaustion pauses builds. |
| Neon Free | [100 CU-hours/month and 1 GB storage per project](https://neon.com/blog/neon-free-plan-1-gb-per-project). Use Free with no card or paid add-ons. Compute can suspend when idle. |
| Render Free PostgreSQL | **Do not use** for project data (temporary) |
| Railway | Not used: its free allowance is a small monthly credit, not unlimited free hosting |

Measured locally: the production container used about 77 MiB of memory after the full smoke test. Password
hashing (scrypt) needs about 64 MiB per concurrent hash; the image sets `UV_THREADPOOL_SIZE=2`, capping that at
about 128 MiB.

## 2. Files in this repository

| File | Purpose |
|---|---|
| `server/Dockerfile` | Production image; build from the repo root: `docker build -f server/Dockerfile -t leaf-and-root-api .` |
| `.dockerignore` | Keeps `.env*`, `.git`, `node_modules`, frontend sources and local state out of the image |
| `render.yaml` | Optional Render Blueprint pinned to `plan: free`; secrets are dashboard-only (`sync: false`) |
| `vercel.json.example` | Copy to `vercel.json` and replace the placeholder host with **your** Render service URL |
| `server/scripts/smoke.mjs` | Post-deploy smoke test with synthetic data |

`vercel.json` is intentionally not committed: a guessed host name could point at someone else's service and
send users' passwords and cookies there.

## 3. Environment variables (Render)

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (Secure cookie, Swagger off, TLS required for a remote DB) |
| `DATABASE_URL` | Neon **pooled** URL (host contains `-pooler`) ending in `?sslmode=require`. The app refuses to start in production with a remote database without `sslmode=require`/`verify-full`. If you see an error about `channel_binding`, remove that parameter |
| `CORS_ALLOWED_ORIGINS` | Your Vercel origin, e.g. `https://leaf-and-root.vercel.app` (exact origin, no path). Needed because the rewrite changes `Host`: browsers that omit `Sec-Fetch-Site` are then judged by `Origin`, and listed origins are trusted for CSRF |
| `TRUST_PROXY` | Number of proxy hops in front of the API. Leave `0` until measured (see §7). With `0`, everyone shares one IP for rate limiting, so login limits apply to all users together |
| `DATABASE_POOL_MAX` | `5` (small, free-tier friendly) |
| `PORT` | Set automatically by Render; the app listens on it |
| `LOG_LEVEL` | `info` |
| `SESSION_TTL_DAYS`, `AUTH_RATE_LIMIT_IP`, `AUTH_RATE_LIMIT_ACCOUNT`, `SWAGGER_ENABLED` | Optional; defaults in `server/README.md` |

Never commit real values. `.env*` files are git-ignored and excluded from the Docker build context.

## 4. Step by step

1. **Neon** (free, no card): create a dedicated demo project and database on PostgreSQL 17. Confirm the
   database is empty before applying migrations. Copy two connection strings: the **pooled** one
   (app) and the **direct** one (migrations). Both must include `sslmode=require`.
2. **Migrate** from your own computer, against the **direct** URL — this is the only schema step; the app never
   migrates on boot and `prisma migrate dev` must never run against this database:
   ```powershell
   $env:DATABASE_URL = "<Neon DIRECT url>?sslmode=require"; pnpm --dir server db:deploy
   ```
   Then remove the variable from your shell (`Remove-Item Env:DATABASE_URL`).
3. **Render** (free, no card): New → Web Service → connect the GitHub repo → Runtime **Docker**, Dockerfile
   path `server/Dockerfile`, build context `.` (repo root), instance type **Free**, health check path
   `/api/v1/health`. Add the variables from §3. (Or apply `render.yaml` as a Blueprint.)
4. Open `https://<service>.onrender.com/api/v1/health` → `{"data":{"status":"ok","database":"up"}}`.
5. **Vercel** (Hobby): import the same repo, framework **Vite**, root directory = repository root. Before the
   first deploy, copy `vercel.json.example` to `vercel.json`, put your Render host in `destination`, commit it.
6. Set Render's `CORS_ALLOWED_ORIGINS` to the final Vercel origin and redeploy the API.
7. **Synthetic demo admin:** register using the dedicated demo database, then promote that exact account in the Neon SQL editor
   (`UPDATE "User" SET role = 'ADMIN' WHERE email = '<your email>';`). There is no API for this by design.
8. **Verify** (§6).

HTTPS: both `*.vercel.app` and `*.onrender.com` serve HTTPS with platform certificates at no cost. A custom
domain is optional and would cost money; it is not needed.

## 5. Updating and rolling back

- **New version without schema changes:** push, then trigger a deploy on Render (auto-deploy is off in
  `render.yaml`) and redeploy Vercel if the frontend changed.
- **With a migration:** (1) back up (create a Neon **branch** of the database — instant and free — or
  `pg_dump "<direct url>" > backup.sql`); (2) run `db:deploy` with the direct URL; (3) deploy the API.
  Migrations here are additive; deploy the API only after they succeed.
- **Rollback:** redeploy the previous commit on Render. Prisma migrations are forward-only: if a migration
  must be undone, restore the database from the Neon branch or the dump (never "reset" the database).

## 6. Deployment verification

```powershell
$env:BASE_URL = "https://<app>.vercel.app"; node server/scripts/smoke.mjs
```

Use a throwaway environment or accept that it creates demo users, a plant, a post and (with
`ADMIN_EMAIL`/`ADMIN_PASSWORD`) a demo category, product and order. Also check in a real browser: sign up,
reload (session persists), log out; and that `https://<service>.onrender.com/api/docs` is **not** served
(Swagger is off in production).

## 7. Measuring `TRUST_PROXY`

Keep `TRUST_PROXY=0` until the actual trusted proxy chain is confirmed for both the Render URL and the Vercel
rewrite. With `0`, requests can share the same IP rate-limit bucket. After confirming the proxy chain, verify
IP isolation with two networks, such as Wi-Fi and a phone hotspot, before changing the setting.

## 8. Common problems

| Symptom | Likely cause |
|---|---|
| App exits at boot: `Invalid environment configuration … DATABASE_URL` | Missing `sslmode=require` on a remote production URL, or not a `postgresql://` URL |
| First request takes a long time | Render free instance waking up and/or Neon compute resuming |
| `403` on every POST from the website | `CORS_ALLOWED_ORIGINS` is not exactly the Vercel origin (scheme + host, no slash) |
| Logged in but the next request is `401` | Calling `*.onrender.com` directly from the browser instead of the same-origin `/api` rewrite, so the cookie belongs to another site |
| `429` for everyone after a few logins | `TRUST_PROXY` left at `0` behind proxies (all users share one IP) |
| Prisma error about prepared statements or migrations hanging | Migrations run with the pooled URL; use the **direct** URL for `db:deploy` |
| Photo upload / AI / chatbot does not work | Not implemented: see `server/docs/ai-iot-integration-contracts.md` |
