# Leaf & Root

Leaf & Root is a graduation-project web app for plant care: identify a plant, get care guidance,
keep routines, and browse a community and a small marketplace. This repository holds the React
frontend and the NestJS backend.

> **Status (2026-12-01, Cairo):** the frontend is mostly a static prototype. The backend implements
> accounts (incl. session management and password change), provisional plant management (incl. reversible
> soft delete), manual care tasks with history, minimal admin authorization with an append-only audit trail,
> a catalogue, blogs, community posts/comments/likes, a cart, orders **without payment**, and in-app
> notifications. **AI analysis, chatbot and IoT monitoring are not available** (the API answers an explicit
> `503 *_NOT_CONFIGURED`), there are no plant-care reminders, and **no frontend screen uses any API beyond
> login/sign-up**. The public frontend currently serves the prototype. A live API and database are pending
> provider setup. See [DEPLOYMENT.md](DEPLOYMENT.md).

## What exists today

| Area | State | Details |
|---|---|---|
| Frontend (`src/`) | Prototype, mostly static | Home, About, Plant Care & AI (+ identify/health/care/monitoring), Marketplace, Community, Blogs, Help/Privacy/Terms. Content comes from static data in `src/data/siteData.ts`. |
| Frontend ↔ backend | Login and sign-up only | `src/pages/AuthPages.tsx` calls `POST /api/v1/auth/login` and `/register`. The UI has no logout, profile or session-aware screens. `PlantCareAiPage.tsx` calls `POST /api/photo-submissions`, which **does not exist** on the backend. |
| Backend (`server/`) | See module status below | NestJS 12, Prisma 7, PostgreSQL 17, REST under `/api/v1`, Swagger at `/api/docs`. |
| CI and delivery | Fork validation at `c3fb7ab` [passed](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/runs/46584933164) (91 unit, 306 integration). Upstream PR #1 delivered Waves A–E. [Upstream PR #2](https://github.com/yasminekamel219-maker/Leaf-and-Root/pull/2) carries Waves 1–7 for maintainer review. | [Latest fork CI](https://github.com/abdalrahmansaqr1/Leaf-and-Root/actions/workflows/ci.yml?query=branch%3Adevelopment) · [CI details](server/docs/architecture.md#ci-github-actions) |

### Module status

| Module | Status |
|---|---|
| Authentication and sessions | **Completed** (register, login, logout, `GET /auth/me`) |
| User profile (`/users/me`, name only) | **Completed** |
| Health check (`GET /health`) | **Completed** |
| Plant management: add, list, view, edit | **Implemented, provisional** – fields and limits are engineering assumptions; merged into fork `development`, CI green |
| Plant deletion | **Provisional** – reversible soft delete + restore; hard deletion/retention still pending ([PM-6](server/docs/assumptions-and-pending-decisions.md)) |
| Plant care tasks (manual, with completion history) | **Implemented, provisional** – no recurrence, reminders or AI advice |
| Account security: list/revoke sessions, change password | **Implemented** – no email verification or password reset (no email provider) |
| Admin audit trail | **Implemented** – append-only (DB trigger), read-only admin route |
| Deployment (Docker image, Render/Vercel/Neon config, smoke test) | **Deployment-ready, not deployed** |
| Admin authorization (`/admin/*`, read-only user list) | **Implemented, minimal** – role checked per request; no admin creation/promotion API (pending C-5) |
| Catalogue: categories, products (public browse + admin CRUD) | **Implemented, provisional** – integer prices, one currency, no stock/images |
| Blogs (admin authoring, public published articles) | **Implemented, provisional** |
| Community: posts, comments, likes | **Implemented, provisional** – authenticated-only; "like" is an assumed interaction; no deletion/moderation |
| Cart and orders (+ admin order management) | **Implemented without payment/shipping** – provisional status transitions |
| In-app notifications (order and comment events) | **Implemented**; no email/push, no reminders |
| Care-task recurrence and watering reminders | Pending scheduling and notification rules (PM-3, PM-7, N-2) |
| Photo submission, AI analysis, chatbot | Blocked: no provider contract (D12, D14, AI-1) |
| IoT / sensors | Blocked: no device protocol or sample payloads (D14, IOT-1) |
| Email verification, password reset, OAuth, full RBAC | Pending decisions |

The original SRS/DFD documents are **not in this repository** and have not been reviewed. See
[requirements traceability](server/docs/requirements-traceability.md).

## How the applications relate

```
Browser ──▶ Vite dev server :8443 (React app)
                │  proxies /api/*
                ▼
            NestJS API :3001  ──▶  PostgreSQL :5434 (Docker, local)
            /api/v1/...            Swagger: /api/docs
```

The web app calls the API same-origin through the Vite proxy (`vite.config.ts`), so the session
cookie needs no CORS. Mobile (Flutter) clients are expected to use the bearer-token transport
described in [API contracts](server/docs/api-contracts.md); no mobile client exists in this repo.

## Quick start

Prerequisites: Node.js 22+, pnpm 10, Docker (for PostgreSQL). Commands run from the repository root
and work in PowerShell and bash.

```bash
pnpm install --frozen-lockfile
docker compose up -d postgres
cp server/.env.example server/.env
pnpm --dir server db:deploy
pnpm --dir server prisma:generate
```

Run the API and the web app in separate terminals:

```bash
pnpm dev:api    # API on http://localhost:3001
pnpm dev        # web on http://localhost:8443 (proxies /api to the API)
```

Check it works: `http://localhost:3001/api/v1/health` returns `{"data":{"status":"ok","database":"up"}}`,
and the same URL works through `http://localhost:8443/api/v1/health`. The web app uses `HashRouter`, so
pages live at `http://localhost:8443/#/signup` and `/#/login`.

Quality checks (generate, unit tests, typecheck web + API, build web + API):

```bash
pnpm check
```

With PostgreSQL running, also run the API integration tests (they use a separate `*_test` database
and never touch your development data):

```bash
pnpm --dir server test:e2e
```

Full backend setup, environment variables, migrations and troubleshooting: [server/README.md](server/README.md).

## Documentation map

| Topic | Canonical document |
|---|---|
| Backend setup, env vars, migrations, tests, layout | [server/README.md](server/README.md) |
| Zero-cost deployment (Vercel Hobby + Render Free + Neon Free); deployment-ready, **not deployed** | [DEPLOYMENT.md](DEPLOYMENT.md) |
| AI and IoT integration contracts (proposal) | [server/docs/ai-iot-integration-contracts.md](server/docs/ai-iot-integration-contracts.md) |
| Architecture, auth/session flow, ownership, security controls, data model, CI, deployment prerequisites, AI/IoT boundaries | [server/docs/architecture.md](server/docs/architecture.md) |
| Endpoints and error contract (Swagger is the machine-readable source) | [server/docs/api-contracts.md](server/docs/api-contracts.md) |
| Security review and known risks | [server/docs/02-security-review.md](server/docs/02-security-review.md) |
| Confirmed requirements, assumptions, pending decisions (D1–D16, PM-*) | [server/docs/assumptions-and-pending-decisions.md](server/docs/assumptions-and-pending-decisions.md) |
| Requirements traceability | [server/docs/requirements-traceability.md](server/docs/requirements-traceability.md) |
| Plant Management scope and decisions | [server/docs/04-plant-management-decision-review.md](server/docs/04-plant-management-decision-review.md) |
| Progress and session handoffs | [server/docs/session-01-handoff.md](server/docs/session-01-handoff.md) |
| Historical repository assessment | [server/docs/01-repository-assessment.md](server/docs/01-repository-assessment.md) |

## Project map

- `src/` React frontend (`main.tsx`, `App.tsx` routes, `pages/`, `components/`, `data/` static content).
- `server/` NestJS API, Prisma schema and migrations, tests, backend documentation.
- `compose.yaml` local PostgreSQL service.
- `.github/workflows/ci.yml` CI.
- `.figma/` Figma Make runtime configuration (generated; do not edit by hand).
- `plans/` historical frontend design plan.

## Contribution workflow

The canonical repository is [`yasminekamel219-maker/Leaf-and-Root`](https://github.com/yasminekamel219-maker/Leaf-and-Root).
Contributors without direct write access work from a fork. This project uses one long-lived
`development` branch for active work:

1. Sync `development` with `upstream/main` before starting the next change.
2. Keep the next pull request focused and commit it to `development`.
3. Open a pull request from the fork's `development` branch to `upstream/main`.
4. After merge, sync the same branch again instead of creating another branch.

The CI workflow runs on pull requests and on pushes to `main` and `development` only; a push to any
other branch does not start it until a pull request is open.

Do not commit secrets, generated builds, dependencies, or local agent/plugin state.
