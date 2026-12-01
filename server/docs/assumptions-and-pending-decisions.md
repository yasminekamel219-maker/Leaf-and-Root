# Assumptions and pending decisions

No SRS/PRD exists in the repository (see the assessment), so requirements are classified explicitly.

## A. Confirmed requirements
Confirmed by the session brief and/or visible in the frontend UI:

1. Register, login, logout, retrieve current user, view/update basic profile.
2. Email + password sign-in as the current frontend flow; sign-up fields are name, email, password.
3. User model: id, email, password hash, name, created/updated timestamps, internal role.
4. Users cannot assign their own privileged roles.
5. Stack: NestJS, TypeScript, PostgreSQL, Prisma, REST, OpenAPI, Docker Compose for dev DB, `/api/v1`.
6. Backend only: no frontend/Flutter/AI/IoT work; no deployment, no production DB changes, no push/merge.
7. Per the product owner's later brief (SRS citation **pending**, file unavailable): users can add a plant with
   basic information, view their plants, view plant details, edit a plant, and delete a plant. Add, list,
   view and edit are implemented provisionally; delete is blocked (PM-6). See
   [04-plant-management-decision-review.md](04-plant-management-decision-review.md).
8. Per the requirements handoff (FR-U01…FR-U30 and the admin list; original document **not reviewed**):
   products, categories, cart, orders, order tracking and admin order management; community posts,
   comments and interactions; notifications; admin blogs; admin user management. Implemented portions and
   their provisional rules: P21–P32 below and [traceability section E](requirements-traceability.md).

## B. Provisional assumptions (implemented, easy to change)

| # | Assumption | Where | Change cost |
|---|---|---|---|
| P1 | Email + password is the initial method, **not** a final decision | `auth/` | Low |
| P2 | Password length 10–128 (the sign-up form already enforces min 10) | `auth.schemas.ts` | Low |
| P3 | Name 2–80 chars (matches the form's `minLength/maxLength`) | schemas | Low |
| P4 | Session lifetime 30 days, absolute (not sliding) | `SESSION_TTL_DAYS` | Config |
| P5 | Opaque DB-backed sessions rather than JWT | `docs/architecture.md` | Medium |
| P6 | Bearer transport for native clients via `X-Auth-Transport: bearer` | `auth.controller.ts` | Low |
| P7 | Only `name` is user-editable; email change deferred | `users.schemas.ts` | Low |
| P8 | `role` ∈ {USER, ADMIN}; ADMIN only grantable by operators in the DB | `schema.prisma` | Low |
| P9 | `role` is not exposed in API responses | `publicUserSelect` | Low |
| P10 | Register returns 409 `EMAIL_IN_USE` (reveals that an email exists) | `auth.service.ts` | Low |
| P11 | Logout is idempotent (204 even without a valid session) | `auth.controller.ts` | Low |
| P12 | Swagger on by default outside production | `env.ts` | Config |
| P13 | Web app is a same-origin client via the Vite proxy; CORS off by default | `create-app.ts` | Config |
| P14 | Auth rate limits per 15 min: 5 per email+IP (fixed), 20 per IP and 30 per email (configurable) | `auth-rate-limit.ts`, `env.ts` | Config |
| P15 | scrypt N=2^16, r=8, p=2 with rehash-on-login (argon2id still pending, D10) | `password.ts` | Low |
| P16 | Plant fields: `name` required; `species`, `location`, `notes` optional (provisionally accepted as "basic information"; not final product approval) | `schema.prisma`, `plants.schemas.ts` | Low (add/rename column) |
| P17 | Plant length limits: name ≤ 80, species ≤ 120, location ≤ 80, notes ≤ 1000 (notes limit enforced by validation, column is `text`); text trimmed; empty string invalid, `null` = no value / clears | `plants.schemas.ts` | Low |
| P18 | Plant list: `limit` 1–100 (default 50), `offset` ≥ 0, newest first (`createdAt` desc, `id` asc), `meta.total` | `plants.schemas.ts`, `plants.service.ts` | Low |
| P19 | A missing plant, another user's plant and a malformed id all return the same 404; `ADMIN` has no ownership bypass | `plants.service.ts` | Low |
| P20 | `Plant.userId` is `ON DELETE RESTRICT` (not `CASCADE`) and plant deletion is a reversible soft delete (`deletedAt`, P34), until PM-6 and D7 are decided | `schema.prisma`, migration `add_plant` | Low–medium |

| P21 | Admin = stored `role = ADMIN`, re-checked from the database on every admin request; admins are created only by an operator database update (no API) | `auth/admin.guard.ts` | Low |
| P22 | Single store currency `USD`; prices are integer minor units (`priceCents`); no tax, shipping or discounts | `common/query.ts` (`STORE_CURRENCY`), `catalog/` | Low–medium (multi-currency needs a column) |
| P23 | Product availability = `isActive` only (no stock counts, no reservation) | `schema.prisma` | Medium (inventory is decision C-2) |
| P24 | Category delete only when unused (409 otherwise); product hard delete only when never ordered (409 otherwise; deactivate instead) | `catalog.service.ts`, FK `RESTRICT` | Low |
| P25 | Category names unique and case-sensitive; product search is a case-insensitive name `contains` | `catalog/` | Low |
| P26 | Blog: admin-chosen kebab-case slug; DRAFT/PUBLISHED; `publishedAt` set on publish, cleared on unpublish; public sees PUBLISHED only; no blog deletion | `blogs/` | Low |
| P27 | Shared pagination for new modules: `limit` 1–100 default 20, `offset` ≥ 0 (plants keep default 50) | `common/query.ts` | Low |
| P28 | Community: authenticated-only reading of all posts/comments; author shown as `{ id, name }`; author-only post edit; no deletion; "like" is the provisional interaction (idempotent, one per user) | `community/` | Low |
| P29 | Cart: 1–99 units per line, ≤ 50 distinct products (soft limit under concurrency), totals computed server-side from current prices, deactivated items flagged and excluded | `cart/` | Low |
| P30 | Checkout takes no client input, snapshots name and unit price per line, totals ≤ 2,000,000,000 minor units, empties the cart in the same transaction; orders are never deleted | `orders/orders.service.ts` | Low |
| P31 | Order lifecycle PLACED→PROCESSING→SHIPPED→DELIVERED, CANCELLED from PLACED/PROCESSING; admin-only changes; no status implies payment | `orders/order-status.ts` | Low (one constant) |
| P32 | Notifications are in-app only, created transactionally from order-placed, order-status-changed and post-commented events, deduplicated by key, never fabricated or backfilled; read state per notification | `notifications/` | Low |
| P33 | Care tasks are manual and user-entered: provisional type list, user-given `dueAt` (explicit offset, stored UTC), complete-once, completed tasks immutable (the care history), no recurrence/reminders/AI advice | `care/` | Low |
| P34 | Plant delete = owner-only soft delete (`deletedAt`); hidden from all plant and care-task routes; listed via `GET /plants?deleted=true`; restorable; care tasks kept; no purge | `plants/`, migration `plant_soft_delete` | Low (reversible) |
| P35 | Password change requires the current password, reuses the 10–128 rule, must differ, revokes all other sessions atomically, keeps the caller's session; wrong current password = 403; throttled per IP with `AUTH_RATE_LIMIT_IP` per 15 min | `auth/account-security.controller.ts` | Low |
| P36 | Session list shows only id/createdAt/expiresAt/current (no device or IP metadata is stored) | `auth.service.ts` | Low (adding device labels needs a migration and a privacy decision) |
| P37 | Admin audit trail covers catalogue, blog and order-status changes; metadata = business fields only; kept indefinitely (no retention rule yet); append-only via DB trigger | `audit/`, migration `add_audit_log` | Low |
| P38 | Password change also has a fixed per-session window (5 per 15 min, keyed on the session-token hash) besides the per-IP window | `auth-rate-limit.ts` | Low |

## C. Pending decisions (need product/owner input; **not implemented**)

| # | Decision | Notes |
|---|---|---|
| D1 | Email verification | Blocks safe email change and trust in `email` |
| D2 | Password recovery / reset | Needs an email provider decision |
| D3 | OAuth / social login | Providers unspecified |
| D4 | Final auth method for mobile (password vs OTP vs social) | Affects Flutter |
| D5 | Roles and RBAC (what ADMIN can do, other roles e.g. moderator/seller) | Only a stored enum exists |
| D6 | Subscriptions / billing | Out of scope |
| D7 | Account deletion, data export, retention | Privacy requirements unknown |
| D8 | Multi-device session management (list/revoke), session lifetime policy, refresh tokens | |
| D9 | Email-enumeration policy (generic register response vs 409) | Trade-off UX vs privacy |
| D10 | Move to argon2id | scrypt was raised to N=2^16,r=8,p=2 with rehash-on-login (see 02-security-review.md); argon2id still pending |
| D11 | Deployment topology: reverse proxy (`trust proxy` for correct client IP in rate limiting), TLS, hosting, backups, migration ownership | Rate limiting uses the socket IP until configured |
| D12 | Photo-submission contract, storage, limits, privacy | Frontend already calls `POST /api/photo-submissions` |
| D13 | Marketplace (real commerce vs demo), community moderation, blogs; plant care tasks | Currently static frontend data. **Plant CRUD** (add/list/view/edit/delete) is per the product owner's brief; its open questions are tracked as PM-1…PM-8 below |
| D14 | AI provider/model-service integration; IoT protocol/auth (device identity differs from user sessions) | |
| ~~D15~~ | ~~CI: add a PostgreSQL service so `test:e2e` runs on pull requests~~ | **RESOLVED (verified) on the feature branch:** Actions run 45311513292 (head `799da46`): `check` pass 30/30, `API integration tests (PostgreSQL)` pass 51/51. Merged into fork `development` on 2026-11-24; CI run 45323131949 on `fc09ce8` passed. Upstream `main` does not have it yet |
| D16 | Flutter specifics: deep links, push notification tokens | |

## C2. Plant Management decisions (Session 2; full review in 04-plant-management-decision-review.md)

None of these is approved as a final product decision. "Blocks CRUD" = what must be settled before the
corresponding Plant operation can be implemented.

| # | Decision | Classification | Engineering recommendation | Blocks CRUD |
|---|---|---|---|---|
| PM-1 | Plant limit ("up to 10") | Frontend-only marketing copy | No limit; optional config cap later | No |
| PM-2 | Species catalogue / plant identity | Undefined in requirements | Free-text `species`, no catalogue | No |
| PM-3 | Care tasks and scheduling | Undefined in requirements | Defer; no schedule fields on `Plant` | No |
| PM-4 | Care history and retention | Undefined; depends on PM-3, D7 | Defer | No |
| PM-5 | Plant photos | Undefined; see D12 | No image field; no arbitrary URLs | No |
| PM-6 | Deletion semantics (hard vs soft; retention) | Operation per brief; semantics **not approved** | **Provisional reversible soft delete implemented (P34)**; hard deletion, purge timing and account-level retention still need product approval | No longer blocks the operation; blocks any irreversible purge |
| PM-7 | Notifications / reminders | Separate capability | Out of scope | No |
| PM-8 | Device-to-plant mapping | Separate capability; undefined | Out of scope; stable `Plant.id` | No |
| PM-F | Definition of "basic information" (Plant fields) | Undefined in requirements. **Provisionally accepted by the team** as an engineering assumption: `name` required; `species`, `location`, `notes` optional. Not final product-owner approval | Implemented provisionally (P16, P17); final confirmation pending | No |

## C3. Commerce and administration decisions (new modules; none approved)

| # | Decision | Current safe behaviour |
|---|---|---|
| C-1 | Store currency(ies), tax, shipping fees | One currency, item subtotal only (P22) |
| C-2 | Inventory / stock reservation | Not modelled; `isActive` only (P23) |
| C-3 | Product images (upload vs URL, storage, moderation) | No image field; no remote fetching |
| C-4 | Product variants (size/colour) | Not modelled |
| C-5 | Admin permission model: who may create/promote admins, audit trail, moderator roles | No API; operator DB update only (P21) |
| C-6 | Blog deletion / archival, scheduled publishing | Not implemented |
| CM-1 | Community interaction types beyond the provisional like (reactions, shares, follows) | Like only |
| CM-2 | Post/comment deletion, retention and moderation/reporting | No deletion; FK RESTRICT keeps comments and likes intact |
| CM-3 | Public (anonymous) read access to community content; media in posts | Authenticated only; text only |
| OR-1 | Approved order statuses and transitions (who may cancel, refunds, returns) | Provisional table P31, admin-only |
| OR-2 | Payment method/provider and when an order counts as paid | **Not implemented**; nothing is marked paid |
| OR-3 | Shipping address, delivery method, fees, tracking numbers | **Not implemented** |
| OR-4 | Stock reservation at checkout | **Not implemented** (C-2) |
| N-1 | Delivery channels (email, SMS, push/FCM), provider and opt-out preferences | In-app only |
| N-2 | Plant-care / watering reminder rules and timing | **Not implemented** (PM-7) |
| N-3 | Notification retention/cleanup | Kept indefinitely; no delete endpoint |

## C4. AI and IoT (Wave E assessment, 2026-12-01; not implemented)

| # | Decision / missing input | Why nothing was built |
|---|---|---|
| AI-1 | AI provider or model service, request/response contract, sync vs async, photo storage and limits, chatbot answer policy and retention | Storing analysis requests or chat messages without a real answering service would only produce empty or fabricated results. The API now exposes honest `503 *_NOT_CONFIGURED` routes and a status endpoint; the proposed contract is in [ai-iot-integration-contracts.md](ai-iot-integration-contracts.md) |
| IOT-1 | Device protocol, device identity/authentication, sample payloads, units, sampling rate, retention | No device or sample payload exists in the repository; a **proposed** contract (per-device secret, device↔plant mapping, payload, units, ranges, retention) is in [ai-iot-integration-contracts.md](ai-iot-integration-contracts.md) for the IoT team to confirm |
| CARE-1 | Care-task types, recurrence and scheduling rules | Manual tasks and completion history are implemented with provisional types. Recurrence and reminder scheduling need product approval (PM-3, PM-4, N-2). |

Frontend work remains open for the authenticated session lifecycle and wiring plant care, community and
commerce views to `/api/v1`. Flutter still needs to implement the bearer session lifecycle and map the
versioned API models and errors. See [API contracts](api-contracts.md).

## D. Unavailable sources
SRS/PRD, Flutter app spec, AI service spec, IoT/hardware spec, any API design docs, any Figma
backend annotations. Marked unavailable rather than guessed.
