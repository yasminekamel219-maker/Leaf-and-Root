# Architecture

## Shape: modular monolith

One deployable NestJS app. Each business area is a Nest module with its own controller, service and
schemas; modules talk through exported services, never through each other's tables.

```
AppModule
├─ LoggerModule (nestjs-pino)     structured, redacted logs
├─ ThrottlerModule + ThrottlerGuard       global limit + auth windows (auth-rate-limit.ts)
├─ PrismaModule (global)          the only database access point
├─ AuthModule                     register · login · logout · me · SessionAuthGuard
├─ UsersModule  ──imports──▶ AuthModule   profile read/update · admin: read-only user list
├─ PlantsModule ──imports──▶ AuthModule   plants: CRUD (soft delete + restore)
├─ CareModule                             manual care tasks for own plants
├─ CatalogModule                          public categories/products · admin catalogue CRUD
├─ BlogsModule                            public published articles · admin authoring
├─ CommunityModule ──▶ NotificationsModule   posts · comments · provisional likes
├─ CartModule                             the session user's cart
├─ OrdersModule ──▶ NotificationsModule   checkout · own orders · admin order management
├─ NotificationsModule                    in-app notifications + producers used by the modules above
└─ HealthController               liveness + DB probe
```

Every module imports `AuthModule` for `SessionAuthGuard` / `@CurrentUser()`; routes declare access with
`@Authenticated()` or `@AdminOnly()` (`auth/auth.decorators.ts`). Cross-module side effects
(notifications) are plain service calls that receive the caller's Prisma transaction, so they commit or
roll back with the event — no queue, broker or Redis (no demonstrated need).

## Request pipeline

`security headers + CSRF (Fetch Metadata)` → `CORS (allowlist)` → `body parser` → `throttler` →
`SessionAuthGuard` (protected routes) → controller → Zod `parseBody` → service → Prisma →
`ApiExceptionFilter` shapes every error. A final fallback returns the same JSON envelope for paths
outside `/api/v1` (Nest only mounts its 404 handler under the global prefix).

## Authentication and session strategy

**Chosen:** server-side opaque sessions stored in PostgreSQL.

- On register/login the server creates 32 random bytes (`base64url`) and stores only its
  **SHA-256 hash** in `Session.tokenHash` with `expiresAt` (default 30 days, absolute).
- **Web:** token is delivered as an `HttpOnly; SameSite=Lax` cookie (`Secure` in production). JS cannot read it.
- **Flutter/native:** send `X-Auth-Transport: bearer` on register/login to receive the same token in the
  JSON body, then send `Authorization: Bearer <token>`. No cookie is set in that mode.
- `SessionAuthGuard` accepts either transport. `Authorization` wins over a stale cookie.
- **Logout** deletes the session row, so the token is dead immediately. Other devices' sessions survive.
- **Expiry** is enforced in the lookup query (`expiresAt > now`); expired rows for a user are swept on that user's next login.

### Trade-offs (why not JWT)

| | Opaque DB session (chosen) | Stateless JWT |
|---|---|---|
| Real logout / revocation | Immediate | Needs a deny-list or short TTL + refresh rotation |
| Per-request cost | One indexed DB lookup | None |
| Leaked token | Revoke by deleting the row | Valid until expiry |
| Complexity | Low | Refresh flow, key rotation, token storage rules |
| Scale-out | Shared DB (already required) | Easier cross-service verification |

At this stage "actual logout invalidation" and simplicity outweigh the per-request lookup. If a
separate service later needs to verify identity without the DB, introduce short-lived JWTs minted
from a session at that point (see pending decisions).

Known costs: the bearer token is long-lived (30 days) and lives in device storage (use the platform
secure store); there is no refresh/rotation and no "list/revoke my other sessions" endpoint yet.

## Passwords

Node `crypto.scrypt` (N=2^16, r=8, p=2, 16-byte random salt, 64-byte key), stored as
`scrypt$N$r$p$salt$key`, verified with `timingSafeEqual` using the parameters stored in the hash.
Older, weaker hashes (N=2^14, p=1) still verify and are re-hashed on the next successful login.
Login runs a dummy hash for unknown emails so response time does not reveal which emails exist.
Moving to argon2id is still pending (D10). See [02-security-review.md](02-security-review.md).

## User permissions and ownership

What exists today:

- Two stored roles, `USER` (default) and `ADMIN`. The role is never writable through the API and is
  returned only to admins (`GET /admin/users`).
- **Admin authorization (minimal, not RBAC):** `/admin/*` routes use `@AdminOnly()` =
  `SessionAuthGuard` (401) + `AdminGuard`, which re-reads `role` from the database on every request (403
  unless `ADMIN`); demotion is effective immediately. There is no API to create or promote admins (C-5/D5);
  local preparation is an operator database update ([README](../README.md#preparing-a-local-admin-account)).
  Admins have **no bypass** on user-owned resources: plants, carts, own-order views, notifications and
  post edits stay owner-only.
- User-owned resources (plants, cart lines, orders, notifications) are always scoped by the session user
  id inside the query; another user's record answers the same 404 as a missing one. Community posts are
  readable by all authenticated users, but only their author can edit them (403 for others).
- Logout deletes only the presented session.

### Plant ownership (implemented, provisional scope)

Plants are the first user-owned resource (`POST`/`GET /plants`, `GET`/`PATCH /plants/:id`). Rules enforced
in code and covered by integration tests:

- `userId` comes **only** from the authenticated session (`@CurrentUser()`); request bodies are strict
  Zod schemas, so `userId`, `id`, `status`, timestamps or any unknown field are rejected with 422.
- Every query is scoped by owner **inside the database call** (`findFirst({ where: { id, userId } })`,
  `update({ where: { id, userId } })`, list and count filtered by `userId`); there is no fetch-then-compare.
- A plant that does not exist, a plant owned by another user, and a malformed id all return the same
  `404 NOT_FOUND` ("Plant not found"), so existence is not leaked.
- No role bypass: an `ADMIN` gets the same 404 for other users' plants.
- The foreign key `Plant.userId → User.id` is `ON DELETE RESTRICT`: a user who owns plants cannot be deleted
  until an account-deletion and retention policy is approved (D7). No user-deletion endpoint exists today.
- `DELETE /plants/:id` is a **provisional soft delete** (`deletedAt`), restorable with `POST /plants/:id/restore`;
  every plant and care-task query includes `deletedAt IS NULL` via the shared `ownedPlantWhere()` (PM-6).
  The field set and limits are provisional engineering assumptions;
  see [04-plant-management-decision-review.md](04-plant-management-decision-review.md).

## Security controls

- Strict Zod schemas (`.strict()`): unknown fields (e.g. `role`) are rejected with 422.
- `role` is stored but never selectable by clients (`publicUserSelect` omits it) nor writable via the API.
- Rate limits: register and login each have three 15-minute windows (per IP, per email+IP = 5, per email; the first and last are configurable, see [server README](../README.md#configuration-environment-variables)); 100 requests/min per IP globally; health exempt. Rationale and trade-offs: [02-security-review.md](02-security-review.md#3-authentication-rate-limits).
- Security headers (Nest `useSecurityHeaders`, helmet-8 defaults); CSP is relaxed for Swagger only while Swagger is enabled.
- CSRF: Fetch-Metadata check on state-changing requests; allowlisted CORS origins are trusted; non-browser clients unaffected.
- CORS: explicit allowlist, credentials on, no wildcard (rejected at config validation).
- Logging: request/response serializers keep method, path (no query string) and status only; redaction of `authorization`, `cookie`, `set-cookie`, `password*`, `token*` at root and one level down.
- Errors: one envelope `{ "error": { "code", "message", "details?" } }`; 5xx messages are generic and the stack goes to the log only.

## Data model

```
User(id uuid pk, email unique ≤254, passwordHash, name ≤80, role USER|ADMIN default USER, createdAt, updatedAt)
Session(id uuid pk, tokenHash char(64) unique, userId → User cascade, expiresAt, createdAt)   idx: userId, expiresAt
Plant(id uuid pk, userId → User RESTRICT, name ≤80 required, species ≤120 null, location ≤80 null, notes text null (≤1000 validated), createdAt, updatedAt)   idx: (userId, createdAt)
```

Added in Waves A–D (migrations `add_catalog_and_blog`, `add_community`, `add_cart_and_orders`,
`add_notifications`; hand-written CHECK constraints noted):

```
Category(id, name unique ≤80, description null, ts)
Product(id, name ≤120, description null, priceCents int CHECK > 0, isActive, categoryId → Category RESTRICT null, ts)   idx: (isActive, createdAt), categoryId
BlogPost(id, slug unique ≤160, title ≤160, content, status DRAFT|PUBLISHED, publishedAt null, authorId → User RESTRICT, ts)   CHECK: PUBLISHED ⇔ publishedAt set
Post(id, authorId → User RESTRICT, content CHECK 1–5000, ts)   idx: createdAt, authorId
Comment(id, postId → Post RESTRICT, authorId → User RESTRICT, content CHECK 1–2000, ts)   idx: (postId, createdAt)
PostLike(pk (postId, userId), → Post RESTRICT, → User RESTRICT, createdAt)
CartItem(pk (userId, productId), userId → User RESTRICT, productId → Product CASCADE, quantity CHECK 1–99, ts)
Order(id, userId → User RESTRICT, status PLACED|PROCESSING|SHIPPED|DELIVERED|CANCELLED, currency char(3), totalCents CHECK > 0, ts)   idx: (userId, createdAt), (status, createdAt)
OrderItem(id, orderId → Order RESTRICT, productId → Product RESTRICT, productName ≤120 snapshot, unitPriceCents snapshot, quantity, lineTotalCents; unique (orderId, productId); CHECK lineTotal = unitPrice × quantity)
Notification(id, userId → User RESTRICT, type, title ≤160, body ≤500, orderId → Order RESTRICT null, postId → Post RESTRICT null, dedupeKey unique, readAt null, createdAt)   idx: (userId, createdAt), (userId, readAt)
```

Deletion behaviour is deliberately conservative: every user-generated or historical relation is `RESTRICT`.
The single `CASCADE` besides `Session` is `CartItem.productId` (a transient cart line, removable only for a
product that was never ordered, because `OrderItem.productId` is `RESTRICT`). Money is integer minor units;
there is no floating-point arithmetic on prices or totals.

Emails are lower-cased and trimmed before storage, so uniqueness is case-insensitive.

`Plant` is a **provisional** model: the field set and the length limits are engineering assumptions, not
product-owner-approved requirements. `deletedAt` implements the provisional soft delete (no purge), the `notes`
limit is enforced by validation rather than the column type, and `Plant.userId` uses `ON DELETE RESTRICT`
(not `CASCADE`) until an account-deletion and retention policy exists. Relationships: one `User` has many
`Session`s (deleted with the user) and many `Plant`s (they block deleting the user).

## Testing strategy

Unit tests (no DB): password hashing, token hashing, Zod schemas, env validation, log redaction,
token extraction, test-database safety. Integration tests (real PostgreSQL, isolated `*_test`
database, real HTTP via `fetch` against a listening app): every endpoint, persistence assertions by
querying Prisma directly, expiry by rewriting `expiresAt`, logout invalidation, the three rate-limit
windows, malformed cookies, legacy password-hash upgrade, CORS, CSRF, OpenAPI contents, and for plants:
authentication (missing, invalid, expired, logged-out sessions), validation, mass-assignment rejection,
owner-only reads and writes between two users, the ADMIN non-bypass, pagination and ordering, the
database foreign-key rule and index, and the absence of any DELETE. Waves A–D add, per module: 401 and
403 matrices for admin routes, role-injection and demotion checks, two-user isolation, private-field
exposure checks, price/total manipulation attempts, concurrency (parallel cart adds, parallel checkouts of
one cart, conflicting status changes, duplicate likes), transactional rollback (a failed checkout leaves
the cart and creates no notification), database CHECK/foreign-key enforcement, and the exact OpenAPI route
inventory. Run commands and current counts: [server README](../README.md#tests).

## CI (GitHub Actions)

Workflow: [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml). Triggers: `pull_request`, and pushes
to `main` and `development` (a push to any other branch does not start it).

| Job | What it runs | Database |
|---|---|---|
| `check` | `pnpm check`: Prisma generate, unit tests, typecheck (web + API), build (web + API) | None. A placeholder `DATABASE_URL` is set because `prisma.config.ts` requires one to load |
| `api-integration` | `pnpm --dir server prisma:generate` then `pnpm --dir server test:e2e` | PostgreSQL 17 service container; the harness creates `leaf_and_root_test` and applies every migration |

**Current state (verified 2026-12-01 with `gh run list`):** the three earlier fork PRs were merged into the
fork's `development` on 2026-11-24, and CI run
[45323131949](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/45323131949) on the consolidated
head `fc09ce8` **passed**. The Waves A–E commits were pushed on 2026-12-01 (head `2a8056b`) and CI run
[46569118248](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/46569118248) **passed**: `check` (87 unit tests, typecheck, web and API builds) and
`api-integration` (249 tests on a fresh PostgreSQL 17 service database with all 7 migrations). Upstream `main`
(`yasminekamel219-maker/Leaf-and-Root`) received Waves A–E when its owner merged upstream PR 1 on 2026-12-01
(merge `6edc3ca`). Waves 1–7 passed fork CI at `0b2fea1` and `c3fb7ab` (91 unit, 306 integration),
and are open for maintainer review in [upstream PR #2](https://github.com/yasminekamel219-maker/Leaf-and-Root/pull/2).
The integration harness applies all 10 migrations on the PostgreSQL 17 service. Vercel's authorization
check is independent of both GitHub Actions jobs. See [fork CI](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/46584933164).

Historical snapshot (before the merge): run 45321864482 on the then-draft fork PR #3 (head `fa734fc`): 79 unit
and 114 integration tests passed; foundation-only run 45311513292 (head `799da46`): 30 unit and 51
integration tests. An earlier run failed in `check` because `DATABASE_URL` was missing; that was fixed
without changing any test.

## Integrations not yet implemented (AI and IoT)

**Nothing in this section is implemented, and the requirements documents for it are unavailable**
(the original SRS/DFD, AI-service spec and IoT/hardware spec are not in the repository). The lists below
are open questions for the product owner, not requirements.

| Capability | What the repository shows | Open decisions |
|---|---|---|
| Photo submission / AI analysis | The frontend (`PlantCareAiPage.tsx`) posts multipart form data to `/api/photo-submissions`; no such route exists on the API | AI provider/model service, sync vs async, photo storage and size/type limits, privacy, moderation, cost and rate limits (D12, D14) |
| Chatbot | Not present in the repository. Conversation/message storage was considered in Wave E and **not built**: without a provider, answer policy and retention rule it would only store user questions with no answers | Provider/model, safety and plant-advice disclaimer policy, conversation retention, whether history is per user or per plant (D14, AI-1) |
| IoT / sensors | Frontend copy and sample data describe optional sensor readings; no backend code | Protocol, device authentication (devices are not users and must not reuse user sessions), device-to-plant mapping, reading storage and retention (D14, PM-8) |

## Deployment prerequisites

**Deployment-ready, not deployed.** The chosen zero-cost topology (Vercel Hobby → same-origin `/api` rewrite →
Render Free Docker service → Neon Free PostgreSQL) and the full procedure are in
[DEPLOYMENT.md](../../DEPLOYMENT.md). Facts about the code that any deployment must account for:

- **Container**: `server/Dockerfile` (multi-stage, production dependencies only, non-root, healthcheck,
  `UV_THREADPOOL_SIZE=2`); built and smoke-tested locally against a fresh database (37/37 checks).
- **Migrations are a separate step**: the app does not migrate on boot. Run `pnpm --dir server db:deploy`
  against the target database before starting a new version.
- **Required environment**: `DATABASE_URL`; set `NODE_ENV=production` (Secure cookie, Swagger off by
  default), an explicit `CORS_ALLOWED_ORIGINS` if a browser app on another origin calls the API, and review `LOG_LEVEL`.
- **HTTPS**: the `Secure` cookie requires HTTPS end to end; the platforms provide it, but this was not
  exercised live. A remote production `DATABASE_URL` must use `sslmode=require` (enforced at boot).
- **Reverse proxy**: `TRUST_PROXY` (default `0`) sets how many proxy hops are trusted for the client IP. With
  `0`, every client behind a proxy shares the proxy's IP for rate limits; the right value must be measured
  after deployment (DEPLOYMENT.md §7). Spoofed `X-Forwarded-For` is ignored at `0` (tested).
- **Port and pool**: `PORT` (set by the host) wins over `API_PORT`; `DATABASE_POOL_MAX` caps connections.
- **Rate-limit counters are in memory** and per process; multiple instances would not share them.
- **Database**: PostgreSQL 17 is what was tested; backups, connection limits and credentials management are open.
- **Hashing cost**: about 64 MiB of memory per concurrent password hash; size the host accordingly.
- **Logs** go to stdout as JSON (pino) with sensitive fields redacted; health probe: `GET /api/v1/health`.
