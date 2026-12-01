# Requirements traceability

Last updated: 2026-12-01 (sections A–D are the historical record from 2026-11-24; section E is current). **The original SRS and DFD files are not in the repository and have
not been reviewed.** "Source" therefore names where a statement comes from; where it says
"per brief" the product owner stated it in chat and the SRS section/figure is **still to be cited**.

Status values: **Implemented** (code + tests, evidence cited) · **Per brief — not implemented** ·
**Pending decision** · **Out of scope (separate capability)**.

## A. Authentication and account (Session 1)

| Req | Statement | Source | Implementation | Verification | Status |
|---|---|---|---|---|---|
| REQ-AU-01 | Register with name, email, password | Session 1 brief; sign-up form fields | `POST /auth/register` | e2e `auth.e2e-spec.ts` (CI run 45311513292) | Implemented |
| REQ-AU-02 | Login | Session 1 brief | `POST /auth/login` | e2e | Implemented |
| REQ-AU-03 | Logout | Session 1 brief | `POST /auth/logout` | e2e | Implemented |
| REQ-AU-04 | Retrieve current user | Session 1 brief | `GET /auth/me`, `GET /users/me` | e2e | Implemented |
| REQ-AU-05 | View/update basic profile (name only) | Session 1 brief; email change deferred | `PATCH /users/me` | e2e `users.e2e-spec.ts` | Implemented |
| REQ-AU-06 | Users cannot assign privileged roles | Session 1 brief | `role` not exposed or writable | e2e (422 on `role`) | Implemented |
| REQ-AU-07 | Email verification, password reset, OAuth, subscriptions, advanced RBAC | Session 1 brief: explicitly deferred | — | — | Pending decisions D1, D2, D3, D5, D6 |

## B. Plant Management (initial subset implemented in session 3; **not complete**)

Implementation and tests: `server/src/plants/` (`plants.schemas.spec.ts` unit; `plants.e2e-spec.ts`,
`plants-ownership.e2e-spec.ts` integration). Evidence: unit 79/79 and integration 114/114 run locally on
2026-11-24 and in GitHub Actions run
[45321864482](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/45321864482) (head `fa734fc`).
**Update:** fork PR #3 was merged into the fork's `development` on 2026-11-24 and CI run 45323131949 on the
merged head `fc09ce8` passed. The source
citation for REQ-PL-01..05 is still "per brief; SRS citation pending" (the SRS/DFD files are unavailable).
The field set is **provisionally accepted** (`name` required; `species`, `location`, `notes` optional) as an
engineering assumption, not a final product-owner-approved requirement.

| Req | Statement | Source | Endpoint | Verification | Status |
|---|---|---|---|---|---|
| REQ-PL-01 | Add a plant with basic information | Per brief; SRS citation pending | `POST /plants` | e2e: create, validation, mass-assignment; unit: schemas | **Implemented (provisional fields)** |
| REQ-PL-02 | View the user's plants | Per brief; SRS citation pending | `GET /plants` (`limit`, `offset`, `meta.total`) | e2e: own-only listing, ordering, pagination, query validation | **Implemented (provisional)** |
| REQ-PL-03 | View plant details | Per brief; SRS citation pending | `GET /plants/:id` | e2e: owned 200; foreign, missing and malformed id → identical 404 | **Implemented (provisional)** |
| REQ-PL-04 | Edit plant information | Per brief; SRS citation pending | `PATCH /plants/:id` | e2e: partial update, null clearing, empty body, forbidden fields, cross-user attempts | **Implemented (provisional)** |
| REQ-PL-05 | Delete a plant | Per brief; SRS citation pending | `DELETE /plants/:id`, `POST /plants/:id/restore`, `GET /plants?deleted=true` (added 2026-12-02) | `plants-deletion.e2e-spec.ts` (owner-only, repeat delete 404, care tasks hidden and preserved, restore, trash listing) | **Implemented as provisional soft delete** (P34); purge/retention pending (PM-6) |
| REQ-PL-06 | Users see/modify only their own plants | Engineering proposal (security baseline), consistent with REQ-AU-06 | all four | e2e: two-user isolation, ADMIN non-bypass, 401 matrix, DB foreign key `RESTRICT` and index | **Implemented**; needs product-owner confirmation |

Frontend-only statements (**not** requirements): "Free for up to 10 plants" (`src/pages/AuthPages.tsx:228`),
sample `PlantSpecimen` fields and values (`src/types/index.ts`, `src/data/siteData.ts`), status/next-action text.

## C. Capabilities the brief lists as separate (not defined by this work)

| Capability | Status |
|---|---|
| AI plant analysis / identification | Out of scope (D14, D12) |
| IoT monitoring, device-to-plant mapping | Out of scope (D14, PM-8) |
| Chatbot | Out of scope |
| Marketplace | Out of scope (D13) |
| Community | Out of scope (D13) |
| Notifications and reminders | Out of scope (D16, PM-7) |
| Care scheduling and history | Undefined in requirements (PM-3, PM-4) |
| Plant photo storage and moderation | Undefined in requirements (PM-5, D12) |
| Species catalogue | Undefined in requirements (PM-2) |
| Deletion retention | Undefined in requirements (PM-6, D7). Until decided, `Plant.userId` is `ON DELETE RESTRICT` and there is no delete endpoint |

## D. Decision ledger

Open items stay in [assumptions-and-pending-decisions.md](assumptions-and-pending-decisions.md);
the Plant Management items PM-1…PM-8 are reviewed in
[04-plant-management-decision-review.md](04-plant-management-decision-review.md). **Resolved so far:**

| ID | Decision | Resolution | Evidence |
|---|---|---|---|
| D15 | CI runs PostgreSQL integration tests | Resolved on the feature branch (new `api-integration` job) | GitHub Actions run 45311513292, head `799da46`: `check` pass (30/30 unit tests), `API integration tests (PostgreSQL)` pass (51/51 e2e). Earlier failure of `check` (missing `DATABASE_URL` for `prisma generate`) fixed in `14f2ea7`. Fork PR #1 is still an unmerged draft, so **upstream `main`/`development` do not run this job until the work is merged.** |

## E. Backend expansion (Waves A–D, 2026-12-01)

Source column: the requirement IDs come from the product owner's requirements **handoff** (FR-U01…FR-U30 plus
the admin list). The original requirements document is **not in the repository and was not reviewed
directly**. "Provisional" = implemented with documented engineering assumptions (P21+ / C-*), not final
product approval. Test evidence is local (`pnpm test`, `pnpm test:e2e` against the isolated `_test`
PostgreSQL database) until the work is pushed and CI runs.

| Req (handoff) | Capability | Implementation | Tests | Status |
|---|---|---|---|---|
| Admin (all) | Admin-only operations, 403 for users, no self-promotion | `auth/admin.guard.ts`, `@AdminOnly()` | `catalog.e2e-spec.ts` (401/403 matrix, demotion, role injection) | **Implemented** (minimal; RBAC model pending C-5) |
| Admin: view/manage users | View user accounts | `GET /admin/users` (read-only) | `catalog.e2e-spec.ts` | **Partial**: view only; manage/suspend blocked (D7, C-5) |
| Admin: add/edit admins | Promote/demote admins | — | — | **Blocked**: permission policy not approved (C-5); operator DB update only |
| Admin: category CRUD | Create/update/delete categories | `/admin/categories*` | `catalog.e2e-spec.ts` | **Implemented (provisional)**; delete only when unused (P24) |
| Admin: product CRUD | Create/read/update/delete products | `/admin/products*` | `catalog.e2e-spec.ts`, `catalog.schemas.spec.ts` | **Implemented (provisional)**; hard delete only if never ordered (P24) |
| FR-U20/21 | Browse products, product details | `GET /products`, `GET /products/:id`, `GET /categories*` | `catalog.e2e-spec.ts` | **Implemented (provisional fields)** |
| Admin: blog create/edit; public view | Articles | `/admin/blogs*`, `GET /blogs*` | `blogs.e2e-spec.ts` | **Implemented (provisional publishing rules, P26)** |
| FR-U25/26/27 | View posts (own and others'), create posts, comment | `/community/posts*` | `community.e2e-spec.ts` (two-user isolation, author-only edit, private-field exposure, validation, pagination, FK integrity) | **Implemented (provisional visibility, P28)** |
| FR-U28 | Interact with posts | `PUT/DELETE /community/posts/:id/like` | `community.e2e-spec.ts` (idempotency, concurrent duplicates, per-user isolation) | **Provisional**: "like" is an engineering assumption, not an approved interaction type (CM-1) |
| FR-U22 | Cart add / update / remove | `/cart*` | `orders.e2e-spec.ts` (server totals, price-manipulation attempts, quantity limits incl. concurrency, unavailable products, two-user isolation) | **Implemented (provisional limits P29)** |
| FR-U23 | Create order | `POST /orders` | `orders.e2e-spec.ts` (snapshots, rollback, concurrent checkout, empty cart, client-total rejection, DB money CHECKs) | **Implemented without payment** (OR-2, OR-3 blocked) |
| FR-U24 | View and track orders | `GET /orders*` | `orders.e2e-spec.ts` (ownership 404, tracking after admin changes) | **Implemented** |
| Admin: manage orders, update status | `/admin/orders*` | `orders.e2e-spec.ts`, `order-status.spec.ts` (403, filters, valid/invalid/concurrent transitions) | **Implemented with provisional transitions** (OR-1) |
| FR-U29/30 | Receive and view notifications | `/notifications*` + producers in `orders/` and `community/` | `notifications.e2e-spec.ts` (real-event creation, rollback = no notification, owner isolation, read/unread, dedupe) | **Implemented for order and comment events**; plant/watering reminders blocked (N-2); push/email blocked (N-1) |
| FR-U05–08 (delete) | Delete a plant | `DELETE /plants/:id` + restore | `plants-deletion.e2e-spec.ts` | **Provisional soft delete** (P34); irreversible purge blocked (PM-6) |
| FR-U09–13 | Plant image submission, validation, toxicity/disease assessment, results | `POST /plant-analyses` (503), `GET /integrations/status` | `integrations.e2e-spec.ts` (503, no fabricated fields) | **Blocked**: no AI provider (AI-1); proposed contract documented |
| FR-U14–16 | Temperature, humidity, light monitoring | — | — | **Blocked**: no device protocol/payloads (IOT-1); automated water-pump control is **out of scope** per the handoff |
| FR-U17–19 | Chatbot questions, responses, history | `POST /chatbot/messages` (validates, then 503) | `integrations.e2e-spec.ts` | **Blocked** (AI-1); nothing stored |

Evidence for section E (2026-12-01, local only): `pnpm check` exit 0; unit 87/87 (10 files); integration
249/249 (11 files) against the isolated `_test` database **and** against a freshly created database with all
7 migrations applied; `prisma migrate diff` (fresh database → schema) empty. GitHub Actions run [46569118248](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/46569118248) on `2a8056b`: passed (87 unit, 249 integration).
| Plant care (manual tasks, care history) | Create/list/view/edit/complete tasks for own plants | `/care-tasks`, `/plants/:plantId/care-tasks*` | `care-tasks.e2e-spec.ts` (two users + admin isolation, validation, complete-once incl. concurrency, history ordering, FK/CHECK) | **Implemented (provisional, P33)**; recurrence and reminders blocked (CARE-1, N-2) |
| FR-U01–04 (hardening) | Session list/revoke, revoke others, password change | `/auth/sessions*`, `POST /auth/password` | `account-security.e2e-spec.ts` (isolation, expired sessions, no token exposure, cookie clearing, atomic revocation, wrong password), `auth-hardening.e2e-spec.ts` (429 window) | **Implemented** (P35, P36); email verification/reset blocked (D1, D2) |
| Admin (all, audit) | Accountability for sensitive admin changes | `GET /admin/audit-logs` + transactional recording | `audit.e2e-spec.ts` (admin-only, read-only, rollback = no record, metadata safety, DB append-only trigger) | **Implemented** (P37); role-change auditing pending C-5; community moderation still pending (CM-2) |

Evidence for the 2026-12-02 completion batch (local): unit 91/91, integration 306/306 on the isolated test
database and on a fresh database with all 10 migrations, drift check empty, production Docker image smoke test
37/37. CI run [46580586301](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/46580586301) on `0b2fea1` passed (91 unit, 306 integration).

Closure evidence on 2026-12-01 (Cairo): [fork CI](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/46584933164)
at `c3fb7ab` passed 91 unit / 306 integration tests. The local production image passed 37 smoke checks on
fresh PostgreSQL 17 with 10 applied migrations. Public API and database acceptance checks are pending.
