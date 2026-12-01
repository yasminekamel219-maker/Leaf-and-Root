# API contracts (v1)

Base path `/api/v1`. The authoritative, machine-readable contract is the OpenAPI document served at
`/api/docs-json` (UI at `/api/docs`); this page is the human summary. Request bodies are JSON.

## Conventions

- Success: `{ "data": { ... } }` (204 has no body).
- Error: `{ "error": { "code": "STRING", "message": "text", "details": [...]? } }`.
- Auth: browsers use the `leaf_root_session` HttpOnly cookie; native clients send
  `Authorization: Bearer <token>` (obtain it by sending `X-Auth-Transport: bearer` to register/login).
- Timestamps are ISO-8601 UTC. IDs are UUIDs.
- Rate limits: register and login share three 15-minute windows: 5 per email+IP, `AUTH_RATE_LIMIT_IP`
  (default 20) per IP, `AUTH_RATE_LIMIT_ACCOUNT` (default 30) per email. Every other route is limited to
  100 requests/minute per IP (health is exempt). Exceeding a limit returns `429 RATE_LIMITED`.
  Rationale: [02-security-review.md](02-security-review.md#3-authentication-rate-limits).
- All paths below are relative to `/api/v1`. Implemented: health, auth, profile and plants (below), plus
  admin users, catalogue, blogs, community, cart, orders and notifications (sections further down). The
  exact path inventory is asserted against `/api/docs-json` by `app.e2e-spec.ts` (2026-12-01). There is
  **no `DELETE /plants/:id`** and no care-task, photo, chatbot, AI or IoT endpoint.

`User` (public): `{ id, email, name, createdAt, updatedAt }`. `role` and `passwordHash` never appear.

| Status | `code` | When |
|---|---|---|
| 400 | `BAD_REQUEST` | Malformed JSON |
| 401 | `UNAUTHORIZED` | Missing/invalid/expired session, or wrong login credentials |
| 403 | `FORBIDDEN` | Blocked cross-site request (CSRF); non-admin on `/admin/*`; editing someone else's community post |
| 404 | `NOT_FOUND` | Unknown route; or, for plants, a plant that does not exist, belongs to another user, or has a malformed id (identical response) |
| 409 | `EMAIL_IN_USE` | Registering an existing email (other 409 codes are listed per module below) |
| 422 | `VALIDATION_ERROR` | Body fails validation; `details` holds Zod issues |
| 429 | `RATE_LIMITED` | Throttled |
| 503 | `DATABASE_UNAVAILABLE` | Health check cannot reach PostgreSQL |
| 500 | `INTERNAL_ERROR` | Unexpected; generic message |

## Endpoints

### `GET /health` — public
`200 { "data": { "status": "ok", "database": "up" } }` · `503` when the DB is unreachable.

### `POST /auth/register` — public, rate-limited (see above)
Body: `{ "email": string (valid, ≤254), "password": string (10–128), "name": string (2–80, trimmed) }`.
Unknown fields → 422. Email is lower-cased.
- `201 { data: { user } }` + `Set-Cookie: leaf_root_session=…; HttpOnly; SameSite=Lax; Expires=…`
- With `X-Auth-Transport: bearer`: `201 { data: { user, token, expiresAt } }`, no cookie.
- `409 EMAIL_IN_USE` · `422` · `429`

### `POST /auth/login` — public, rate-limited (see above)
Body: `{ "email", "password" }`.
- `200` same shapes as register (cookie or bearer).
- `401` identical body for unknown email and wrong password · `422` · `429`

### `GET /auth/me` — authenticated
`200 { data: { user } }` · `401`.

### `POST /auth/logout` — idempotent
Deletes the presented session and clears the cookie. `204` always (also without credentials).

### `GET /users/me` — authenticated
`200 { data: { user } }` · `401`.

### `PATCH /users/me` — authenticated
Body: `{ "name": string (2–80) }` — **the only editable field**. `email`, `password`, `role`, `id`, or
any other field → `422`; empty body → `422`. `200 { data: { user } }` · `401`.

## Plants (provisional initial subset)

The field set and limits below are **provisional engineering assumptions**, not final product requirements.
All four routes require a valid session (cookie or bearer); missing, invalid, expired or logged-out sessions
return `401 UNAUTHORIZED`.

`Plant`: `{ id (uuid), name, species | null, location | null, notes | null, createdAt, updatedAt }`.
`userId` is never returned. Text fields are trimmed. Limits: `name` 1–80 (required), `species` 1–120,
`location` 1–80, `notes` 1–1000. An empty string is invalid for the optional fields: send `null` (or omit
the field on create) for "no value".

Ownership: the owner is always the session user. Bodies are strict: `userId`, `id`, `status`, timestamps or
any other unknown field → `422 VALIDATION_ERROR`. Every operation only sees the caller's plants; another
user's plant, a missing plant and a malformed id all return the same `404 NOT_FOUND` body
(`"Plant not found"`). `ADMIN` has no bypass.

### `POST /plants`
Body: `{ "name": string, "species"?: string|null, "location"?: string|null, "notes"?: string|null }`.
`201 { data: { plant } }` · `401` · `422`.

### `GET /plants`
Query: `limit` (integer 1–100, default 50), `offset` (integer ≥ 0, default 0); unknown parameters → 422.
Newest first (`createdAt` descending, then `id` ascending). Only the caller's plants.
`200 { data: { plants: Plant[] }, meta: { total, limit, offset } }` (`total` counts all of the caller's
plants) · `401` · `422`.

### `GET /plants/:id`
`200 { data: { plant } }` · `401` · `404`.

### `PATCH /plants/:id`
Partial update; at least one of `name`, `species`, `location`, `notes` (an empty object → 422). `null`
clears `species`, `location` or `notes`; `name` cannot be null or blank. Unspecified fields are untouched
and `updatedAt` advances. `200 { data: { plant } }` · `401` · `404` · `422`.

Not available: `DELETE /plants/:id` (hard vs soft deletion, PM-6, is not approved).

## Administrator access (Wave A)

Admin routes live under `/admin/*` and require **both** a valid session (`401` otherwise) and a user whose
stored `role` is `ADMIN` (`403 FORBIDDEN`, message `"Administrator access required"`, otherwise). The role is
re-read from the database on every request, so a demotion takes effect immediately. `role` is never accepted
from clients (register, profile and every admin body are strict) and there is **no API that creates or
promotes an admin** (C-5/D5). Local admin preparation: [server/README.md](../README.md#preparing-a-local-admin-account).

### `GET /admin/users` — admin
Read-only list (`limit`/`offset`, newest first): `{ id, email, name, role, createdAt, updatedAt }`.
Never includes password hashes or sessions. No role change, suspension or deletion endpoints (C-5, D7).

## Catalogue: categories and products (Wave A, provisional)

Prices are **integers in minor units** (`priceCents`, 1–10,000,000) of one store currency, returned as
`currency: "USD"` (provisional single-currency assumption P22, matching the frontend's sample prices; never
floating-point). No inventory, images or variants yet (pending C-2…C-4).

`Category`: `{ id, name (≤80, unique, case-sensitive), description | null (≤1000), createdAt, updatedAt }`.
`Product` (public): `{ id, name (≤120), description | null (≤5000), priceCents, currency, category: { id, name } | null, createdAt, updatedAt }`;
admin responses add `isActive`.

Shared list query for all new modules: `limit` 1–100 (default 20), `offset` ≥ 0; unknown parameters → 422;
responses carry `meta: { total, limit, offset }`.

| Method & path | Access | Notes |
|---|---|---|
| `GET /categories` | public | alphabetical (`name`, then `id`) |
| `GET /categories/:id` | public | 404 for missing/malformed id |
| `GET /products` | public | active only, newest first; filters `categoryId`, `q` (case-insensitive name contains, ≤80) |
| `GET /products/:id` | public | inactive → 404 (same as missing) |
| `POST /admin/categories` | admin | `{ name, description? }` · 201 · 409 `CATEGORY_NAME_TAKEN` · 422 |
| `PATCH /admin/categories/:id` | admin | partial, ≥1 field · 404 · 409 · 422 |
| `DELETE /admin/categories/:id` | admin | 204 only if **no product references it**; else 409 `CATEGORY_IN_USE`. Products are never deleted with it |
| `GET /admin/products` | admin | includes inactive; filters `categoryId`, `isActive=true\|false` |
| `GET /admin/products/:id` | admin | |
| `POST /admin/products` | admin | `{ name, priceCents, description?, categoryId?, isActive? (default true) }` · 201 · 422 (`VALIDATION_ERROR`, `UNKNOWN_CATEGORY`) |
| `PATCH /admin/products/:id` | admin | partial; `isActive: false` withdraws it from browsing, carts and checkout |
| `DELETE /admin/products/:id` | admin | 204 only if no order line references it; else 409 `PRODUCT_IN_USE` (deactivate instead) |

## Blogs (Wave A, provisional)

`BlogPost`: `{ id, slug (lower-case kebab-case ≤160, unique), title (≤160), content (≤50,000; detail only), status: DRAFT|PUBLISHED, publishedAt | null, author: { id, name }, createdAt, updatedAt }`.
The author's email is never returned. Provisional publishing rule (P26): `publishedAt` is set when a post
becomes `PUBLISHED`, kept while it stays published, cleared when it returns to `DRAFT` (a DB CHECK enforces
the pairing). No deletion, scheduling, rich media or blog comments.

| Method & path | Access | Notes |
|---|---|---|
| `GET /blogs` | public | published only, newest `publishedAt` first, no `content`, no `status` |
| `GET /blogs/:slug` | public | published only; a draft answers 404 exactly like a missing slug |
| `GET /admin/blogs` | admin | drafts included; filter `status`; most recently updated first |
| `GET /admin/blogs/:id` | admin | |
| `POST /admin/blogs` | admin | `{ slug, title, content, status? (default DRAFT) }` · 201 · 409 `SLUG_TAKEN` · 422 (`authorId`, `publishedAt` etc. rejected) |
| `PATCH /admin/blogs/:id` | admin | partial; change `status` to publish/unpublish |

## Community (Wave B, provisional)

**Provisional visibility policy (P28):** every route requires a session; any authenticated user can read
all posts and comments; anonymous visitors cannot. Authors are exposed as `{ id, name }` only — never email
or role. Only the author can edit a post (others, admins included, get `403`). There is **no deletion** of
posts or comments, no moderation, reporting or media (pending CM-1…CM-3).

`Post`: `{ id, content (1–5000), author: { id, name }, likeCount, commentCount, likedByMe, createdAt, updatedAt }`.
`Comment`: `{ id, postId, content (1–2000), author: { id, name }, createdAt, updatedAt }`.
Bodies are strict (`authorId`, counts, ids → 422). Missing, malformed or unknown post ids → `404 "Post not found"`.

| Method & path | Notes |
|---|---|
| `GET /community/posts` | all users' posts, newest first, paginated |
| `POST /community/posts` | `{ content }` · 201 |
| `GET /community/posts/:id` | 200 · 404 |
| `PATCH /community/posts/:id` | `{ content }` · author only · 200 · 403 · 404 · 422 |
| `GET /community/posts/:id/comments` | oldest first, paginated · 404 |
| `POST /community/posts/:id/comments` | `{ content }` · 201 · 404 · 422 |
| `PUT /community/posts/:id/like` | **provisional "like" interaction**; idempotent (composite primary key, one like per user) · 204 · 404 |
| `DELETE /community/posts/:id/like` | idempotent · 204 · 404 |

## Cart (Wave C)

Authenticated; the cart is always the session user's (another user's lines are invisible and unreachable).
Prices and totals are **computed by the server** from current products; bodies accept only `productId` and
`quantity` (any price, total or user field → 422). Limits (provisional P29): 1–99 units per line (DB CHECK),
50 distinct products per cart.

`Cart`: `{ items: [{ product: { id, name, priceCents }, quantity, available, lineTotalCents }], currency, itemCount, subtotalCents, hasUnavailableItems }`.
A product deactivated after it was added stays in the cart with `available: false` and is excluded from
`itemCount`/`subtotalCents`.

| Method & path | Notes |
|---|---|
| `GET /cart` | 200 `{ data: { cart } }` |
| `POST /cart/items` | `{ productId, quantity? = 1 }` adds to the existing quantity (atomic) · 200 · 404 missing/inactive product · 409 `CART_QUANTITY_LIMIT` / `CART_FULL` · 422 |
| `PATCH /cart/items/:productId` | `{ quantity }` sets the quantity · 200 · 404 not in your cart · 422 |
| `DELETE /cart/items/:productId` | idempotent · 200 with the updated cart |

## Orders (Wave C, provisional — no payment)

**No payment is processed and no status means "paid".** `PLACED` means the order was recorded. No shipping,
tax, payment provider, stock reservation or customer cancellation (OR-1…OR-4).

`POST /orders` takes **no input** (`{}` or no body; anything else → 422). In one transaction it claims the
caller's cart rows, re-reads products, refuses with `409 PRODUCT_UNAVAILABLE` (`details.productIds`) if any is
inactive or `409 CART_EMPTY` if the cart is empty (the cart is left unchanged on any failure), snapshots each
line's product name and unit price, computes `totalCents`, and empties the cart. Concurrent checkouts of one
cart create exactly one order (the others get `409 CART_EMPTY`).

`Order`: `{ id, status, currency, totalCents, lineCount, createdAt, updatedAt, items? }`; detail adds
`items: [{ productId, productName, unitPriceCents, quantity, lineTotalCents }]` (snapshots; later catalogue
edits never change them). Admin views add `user: { id, name, email }`. Orders are never deleted.

| Method & path | Access | Notes |
|---|---|---|
| `POST /orders` | user | 201 `{ data: { order } }` · 409 · 422 |
| `GET /orders` | user | own orders only, newest first, paginated |
| `GET /orders/:id` | user | own only; others' / missing / malformed → identical 404 |
| `GET /admin/orders` | admin | all orders; filters `status`, `userId` |
| `GET /admin/orders/:id` | admin | with buyer |
| `PATCH /admin/orders/:id/status` | admin | `{ status }` (also notifies the buyer) under the **provisional** table PLACED→PROCESSING\|CANCELLED, PROCESSING→SHIPPED\|CANCELLED, SHIPPED→DELIVERED; otherwise 409 `INVALID_STATUS_TRANSITION`; a concurrent conflicting change → 409 `STATUS_CHANGED` |

## Notifications (Wave D, in-app only)

Authenticated; a user only ever sees their own notifications (another user's id, a missing id and a
malformed id all return the same `404`). Notifications are created **only** by real events, in the same
database transaction as the event (a failed checkout or rejected status change creates none), and a unique
`dedupeKey` makes a replayed event a no-op. Producers today:

| `type` | Recipient | When |
|---|---|---|
| `ORDER_PLACED` | buyer | `POST /orders` succeeds |
| `ORDER_STATUS_CHANGED` | buyer | an admin status change succeeds (one per reached status) |
| `POST_COMMENTED` | post author | another user comments (commenting on your own post is silent) |

No watering/care reminders (no approved schedule, PM-7), no email/SMS/push (N-1), no historical backfill.

`Notification`: `{ id, type, title, body, orderId | null, postId | null, readAt | null, createdAt }`.

| Method & path | Notes |
|---|---|
| `GET /notifications` | newest first, paginated; `unread=true` filter; `meta.unreadCount` always counts all unread |
| `PATCH /notifications/:id/read` | idempotent (keeps the first `readAt`) · 200 · 404 |
| `POST /notifications/read-all` | 200 `{ data: { updated } }`; only the caller's |

## Compatibility notes for clients

- The web app calls these through the Vite proxy (`/api` → `localhost:3001`), same-origin, so cookies just work.
- Cross-origin browsers need their origin in `CORS_ALLOWED_ORIGINS` and `credentials: "include"`.
- Mobile: store the bearer token in the OS secure store; send `X-Auth-Transport: bearer` only on register/login.
- The legacy unversioned `/api/auth/*` routes no longer exist (the only in-repo caller, `AuthPages.tsx`, was updated).
- Not yet in the API: `/api/photo-submissions` (called by `PlantCareAiPage.tsx`; still prototype-only).
