# Security review — authentication (session 1 follow-up)

Scope: password hashing, account enumeration, authentication rate limits, cookie/CORS behaviour.
Method: code review plus tests that actually ran (results in the handoff). Sources the review could
**not** use: the original SRS/DFD documents are not in the repository and were **not** reviewed.
OWASP guidance referenced from the Password Storage Cheat Sheet (scrypt minimum configurations).

## 1. Password hashing

| | Before | After |
|---|---|---|
| Algorithm | scrypt, N=2^14, r=8, p=1 | scrypt, **N=2^16, r=8, p=2** |
| OWASP position | Below the cheat sheet's minimum equivalents (e.g. N=2^14 needs p=5) | One of the listed equivalent-strength settings |
| Measured cost (this Windows dev machine, one hash) | ~33 ms | ~255 ms, ~64 MiB |

Remediation implemented without breaking existing accounts:

- Hashes are self-describing (`scrypt$N$r$p$salt$key`). Verification now uses the parameters stored in
  the hash, so every existing account keeps working.
- `needsRehash()` flags weaker hashes; on the next **successful** login the hash is re-created with the
  current parameters (the plaintext is only available at that moment). No bulk migration, no forced reset.
- Stored parameters are bounded (N ≤ 2^17, r ≤ 16, p ≤ 16, ≤ 256 MiB, N a power of two) so a corrupt or
  hostile row cannot exhaust memory. Covered by a unit test.

Remaining risks / decisions (still **D10**):

- argon2id is OWASP's first choice; it needs a native dependency and a deployment decision, so it is deferred.
- Memory: ~64 MiB per in-flight hash. Node's thread pool runs 4 at a time, so ~256 MiB worst case
  under concurrent logins; size the host accordingly (**D11**). The rate limits below bound the abuse case.
- Not load-tested.

## 2. Account enumeration

| Surface | Status |
|---|---|
| Login: unknown email vs wrong password | Same 401 body and message. A dummy hash equalises work for unknown emails. |
| Login timing for **legacy** hashes | Found during review: after the parameter upgrade, a wrong password on an old (cheaper) hash would answer faster than an unknown email. Fixed by padding to equal work. Timing was **not** statistically measured beyond this reasoning. |
| Register: existing email | **Still reveals** the email (409 `EMAIL_IN_USE`). Unchanged by design: without email delivery (D1/D2) a generic response cannot tell the user what happened. Mitigated, not removed, by the rate limits. Decision **D9** stays open. |
| Register response time (existing vs new) | Existing emails return before hashing; this is moot while the 409 is explicit. |

## 3. Authentication rate limits

Finding: the previous limiter keyed on `email|ip` only, so one client could rotate emails and never
reach a limit (credential stuffing). A background security review flagged the same weakness.

Now, per handler (register and login), each over 15 minutes:

| Window | Key | Default | Purpose |
|---|---|---|---|
| `authIp` | client IP | 20 (`AUTH_RATE_LIMIT_IP`) | Caps stuffing from one client regardless of emails |
| `authPair` | email + IP | 5 | Caps hammering one account from one client |
| `authAccount` | email (all IPs) | 30 (`AUTH_RATE_LIMIT_ACCOUNT`) | Caps distributed guessing |

Trade-offs: the per-account window allows a determined attacker to lock a victim out of logging in
for part of a window (30 attempts needed); it is set well above the pair limit. Many users behind one
NAT share the IP window. Counters are in memory, per process, and reset on restart; multiple API
instances would each keep their own counts (needs a shared store — **D11**). Behind a reverse proxy,
`trust proxy` must be configured or every client appears as the proxy IP (**D11**).

Also fixed: a cookie with invalid percent-encoding made `/auth/me` and `/auth/logout` answer 500; they
now answer 401 and 204.

## 3b. Local development exposure (found during the documentation audit)

- `compose.yaml` publishes PostgreSQL as `"5434:5432"` without a host-address prefix, which by default
  listens on all network interfaces, and uses a simple local-only password. On a shared network that
  exposes the development database. **Fixed on 2026-12-01:** `compose.yaml` now publishes
  `"127.0.0.1:5434:5432"`; after recreating the container `docker port` reports `127.0.0.1:5434` only
  (data volume unchanged). Reachability from another machine was not tested.
- The Vite dev server listens on `0.0.0.0` unless `FIGMA_DEV_SERVER_HOST` is set (its startup log prints
  network URLs). That is intended for Figma Make but also exposes the dev app, and through its `/api`
  proxy the dev API, to the local network.

## 4. Cookie / CORS / browser behaviour (observed in a real browser)

See the handoff for the exact run. Summary: session cookie is `HttpOnly` (not visible to
`document.cookie`), `SameSite=Lax`; CORS is off unless `CORS_ALLOWED_ORIGINS` lists an origin; a
non-allowlisted origin gets no `Access-Control-Allow-Origin`; cross-site writes are rejected by the
Fetch-Metadata CSRF check (403) unless the origin is allowlisted.
`Secure` is only set when `NODE_ENV=production`, which was not exercised over HTTPS here.

## 5. Waves A–D review (2026-12-01)

Scope: admin authorization, catalogue, blogs, community, cart, orders, notifications. Evidence is the local
unit and PostgreSQL integration suites ([server README](../README.md#tests)); CI run [46569118248](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/46569118248) on `2a8056b` passed.

| Area | Control | Verified by |
|---|---|---|
| Admin authorization | `AdminGuard` re-reads `role` per request; 401 without session, 403 for users on every `/admin/*` route; no API grants ADMIN; `role` rejected in register/profile bodies | `catalog.e2e-spec.ts` (401/403 matrix, demotion takes effect immediately, role injection) |
| Ownership | Cart, orders, notifications, plants scoped by session user id inside queries; foreign ids → identical 404; post edit author-only (403) incl. admins | `orders.e2e-spec.ts`, `notifications.e2e-spec.ts`, `community.e2e-spec.ts` |
| Mass assignment | Every body is a strict Zod schema; `authorId`, `userId`, `priceCents`/`totalCents` in cart/checkout, `status`, `publishedAt`, ids → 422 | all new e2e specs, `catalog.schemas.spec.ts`, `order-status.spec.ts` |
| Money | Integer minor units only; totals computed server-side from current prices; line/price snapshots; DB CHECKs (`price > 0`, `quantity 1–99`, `lineTotal = unitPrice × quantity`, `total > 0`); order total cap | `orders.e2e-spec.ts` |
| Concurrency | Atomic cart increment (`INSERT … ON CONFLICT … WHERE`), checkout claims cart rows with `DELETE … RETURNING` in a transaction, optimistic status update, composite keys for likes | parallel-request tests in `orders.e2e-spec.ts`, `community.e2e-spec.ts` |
| SQL injection | Prisma query builder; the two raw statements use tagged-template parameters (`$queryRaw`), never string concatenation | code review (`cart.service.ts`, `orders.service.ts`) |
| Resource exhaustion | Pagination `limit` ≤ 100 on every list, bounded text lengths (also DB CHECKs for posts/comments), cart ≤ 50 lines (soft) and ≤ 99 units/line | e2e validation tests |
| Data exposure | Other users appear only as `{ id, name }`; admin user list never selects password hashes or sessions; buyer email only in admin order views | e2e JSON inspections |
| Deletion | No destructive cascades on history or user content; category/product deletes return 409 while referenced | `catalog.e2e-spec.ts`, `orders.e2e-spec.ts` |
| CSRF / CORS | Fetch-Metadata CSRF blocks cross-site PUT/DELETE/POST/PATCH on new routes before auth; **fixed:** CORS `methods` lacked `PUT` (cross-origin likes would fail preflight) | `app.e2e-spec.ts` (regression test failed before the fix, passes after) |
| Notifications | Created only inside the event's transaction; dedupe key; owner-only reads | `notifications.e2e-spec.ts` |

Still open (unchanged by this work; no production change made): in-memory rate-limit counters, unset
`trust proxy` (D11), production HTTPS validation, argon2id decision (D10), retention policies (D7, CM-2,
N-3), admin promotion policy and audit trail (C-5). Admin actions are not audit-logged yet.

## 6. Account security additions (2026-12-02)

- Session management: list/revoke own sessions and revoke-others; ids only, never tokens or hashes; scoped by
  user id in the delete query (another user's id → 404). Evidence: `account-security.e2e-spec.ts`.
- Password change: verifies the current password with the existing scrypt verifier (legacy-parameter hashes
  still verify), stores a new hash with the current parameters, and revokes every other session in the same
  transaction. A dedicated per-IP throttle (`passwordChange`, limit `AUTH_RATE_LIMIT_IP` per 15 min) bounds
  current-password guessing from a stolen session; tested to return 429 after the limit.
- Not changed: scrypt remains (argon2id decision D10 open; switching would need a dual-verify migration path).
- Not implemented on purpose: password reset and email verification (no email provider; nothing pretends to send).

## 7. Admin audit trail and follow-up hardening (2026-12-02)

- `AuditLog` rows are written inside the admin change's transaction (catalogue, blogs, order status), contain
  only business metadata (no passwords, tokens or emails), are readable only by admins, and cannot be updated
  or deleted: there is no route, and a PostgreSQL trigger rejects `UPDATE`/`DELETE`. Evidence: `audit.e2e-spec.ts`.
- An automated review flagged that the password-change throttle was per-IP only (a stolen session plus IP
  rotation could keep guessing). **Fixed:** a second fixed window of 5 attempts per 15 minutes keyed on the
  session-token hash; `auth-hardening.e2e-spec.ts` shows `403×5` then `429` with the IP limit raised to 1000.
- Still open: audit-log retention period, user-management actions (none exist), moderation (CM-2).

## 8. Deployment configuration hardening (2026-12-02)

- `TRUST_PROXY` (default `0`): client IPs come from `X-Forwarded-For` only for an explicit, bounded number of
  hops; at `0` a forged header cannot dodge or poison rate limits (tested in `deployment-routing.e2e-spec.ts`).
- Production boot refuses a remote `DATABASE_URL` without `sslmode=require`/`verify-full`; validation errors
  name the key, never the value (unit-tested).
- Same-origin rewrite verified locally: host-only `HttpOnly` cookie survives the proxy, logout clears it, and
  cross-site or unlisted origins still get `403`. CORS stays an explicit allowlist (no wildcard added).
- Container: non-root user, production dependencies only, no `.env*` in the build context.
- The local production image returned `404` for Swagger and passed the CSRF and session checks in the
  smoke suite. The live frontend's API health route still returns `404`, so browser cookie handling,
  logout invalidation, and the trusted proxy chain remain unverified on the public stack.
