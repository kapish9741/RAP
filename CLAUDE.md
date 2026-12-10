# CLAUDE.md — Roadside Platform

Roadside assistance marketplace ("Uber for mechanics"). Customers whose car or bike has broken down are matched with nearby verified mechanics. The pilot runs in **Sonipat, Haryana** with 1–10 users, as three installable web apps (customer, mechanic, admin) in English and Hindi. It is **not** an emergency service: the request screen always shows a one-tap link to dial **112**.

Source of truth: [`docs/architecture.md`](docs/architecture.md) · decisions: [`docs/adr/`](docs/adr/) · plan: [`docs/roadmap.md`](docs/roadmap.md) · runbooks: [`docs/runbooks/`](docs/runbooks/) · deploy: [`docs/deployment.md`](docs/deployment.md).

## Commands
Node 22 (`.nvmrc`), pnpm 10 (`packageManager`). Docker runs through OrbStack (`open -a OrbStack`).
```bash
cp .env.example .env  # then set BETTER_AUTH_SECRET=$(openssl rand -base64 32)
pnpm install
pnpm infra:up         # PostGIS :54320 (dbs roadside + roadside_test), Redis :63790, Mailpit SMTP :1025 / UI http://localhost:8025
pnpm db:migrate       # apply migrations to DATABASE_URL
pnpm dev              # API+realtime+worker :4000, customer :5173, mechanic :5174, admin :5175
pnpm lint && pnpm typecheck && pnpm test
pnpm test:integration # needs infra up; wipes roadside_test only
pnpm test:infra       # Cloudflare Worker + Pages headers (node --test)
pnpm test:e2e         # Playwright golden path; needs `pnpm dev` + a seeded mechanic (LOADTEST_PASSWORD)
pnpm build
pnpm format           # prettier --write
pnpm db:generate      # new migration from schema changes (packages/database)
pnpm --filter @roadside/server admin:create --email <email> --name "<name>"
pnpm infra:down       # stop containers, keep data
pnpm infra:reset      # stop and DELETE local volumes (local data only)
```
Swagger UI: http://localhost:4000/docs · Health: `/healthz`, `/readyz`.

Gotchas:
- In zsh, quote workspace specs: `pnpm add '@roadside/x@workspace:*'`.
- Import Drizzle operators (`eq`, `sql`, …) from `@roadside/database`, never from `drizzle-orm`, so there is one Drizzle instance.
- Browser code imports codes and roles from `@roadside/contracts/codes` (no zod) to keep first-load bundles small.
- Every new table with `updated_at` needs a `set_updated_at` trigger in its migration (a test enforces it).

## Stack (fixed; change only via ADR after asking)
- **Frontend:** React, Vite, TS, Tailwind, shadcn/ui, Lucide, Geist (+ Noto Sans Devanagari for Hindi), React Router, TanStack Query, Zustand, React Hook Form, Zod, MapLibre + PMTiles, Turf, i18next. All three apps are PWAs.
- **Backend:** Node LTS, TS, Fastify (REST + OpenAPI), Socket.IO (WebSocket only, Redis adapter), Pino, Zod shared with the frontend. A modular monolith with `api`/`realtime`/`worker` entry points plus `main` (all-in-one), deployed as **one** Cloud Run service.
- **Data:** Postgres 17 + PostGIS via Drizzle, the only source of truth. **pg-boss** for jobs (enqueued in the same transaction = outbox). Upstash Redis via ioredis for ephemeral data only.
- **Auth:** Better Auth (HttpOnly cookies on the parent domain, scrypt). Guest = opaque hashed token scoped to one request.
- **Other:** Web Push (VAPID, no FCM), Resend + React Email, Cloudflare R2 (private docs / public tiles + avatars), Sentry. OpenRouteService behind `RoutingProvider` with a labelled "approx" fallback.
- **Tooling:** Turborepo, pnpm, Docker, GitHub Actions, Vitest, Playwright, Bruno, k6, ESLint, Prettier.

## Conventions
- **Layout:** `apps/{customer-web,mechanic-web,admin-web,server}`, `packages/{config,contracts,domain,database,auth,geospatial,notifications,storage,simulator,ui,i18n}`, `e2e/`, `infrastructure/{docker,maps,cloudflare,gcp}`.
- **Business rules** (state machines, pricing, ranking, plausibility) live **only** in `packages/domain` as pure functions, never in route handlers or the frontend.
- **Server imports:** `api/`, `realtime/` and `worker/` never import each other; `modules/` never imports any of them. Emits go through the `RealtimePublisher` (redis-emitter).
- **Authorization** goes through `can(principal, action, resource)` from `packages/auth`. No `role ===` checks anywhere else.
- **IDs and data:** UUID v7 (app-generated). `timestamptz` in UTC (display Asia/Kolkata). Money in integer **paise**, percentages in **bps**.
- **State changes:** conditional `UPDATE … WHERE status = $current`, event row, jobs, all in one transaction. Event and audit tables are append-only.
- **Mutating endpoints** accept `Idempotency-Key`. Errors return `{ error: { code, message, requestId } }`, never stack traces.
- **Git:** branch per phase `phase-N/<slug>`, merged into `main` with `--no-ff` after approval. Conventional Commits.
- **Commit messages and PR bodies contain no `Co-Authored-By` or any Claude/AI attribution.** Commits are authored by the repo owner's git identity only.

## Rules you must follow
1. **One phase at a time.** Plan at the start, stop and report at the end (what was built, files, commands, env vars, manual verification, done/deferred/limitations), then wait for "go".
2. **Ask before:** adding a dependency not listed in the stack or approved in architecture §14, changing a stack decision, creating any cloud resource, enabling anything that can bill, or any irreversible action (dropping data, force-push, deleting resources). **Never push** without asking.
3. **Never invent** API keys, account or project IDs, domains or credentials. Tell the user exactly where to get a value and which env var it goes in.
4. **Never claim it works without running it.** Run lint, typecheck and tests before calling a phase done. Say plainly what is stubbed. No TODOs hidden behind "implemented".
5. **Secrets:** never hardcode them, never commit `.env*` (except `.env.example`, which must stay in sync).
6. **The user is on macOS (M3, zsh):** Homebrew commands, arm64 Docker images.
7. **Explain** backend and infra concepts when they first come up.
8. **Security:** Zod on every input; parameterised queries only; strict CORS allowlist; CSRF (SameSite=Lax + Origin check + `X-Requested-With`); Redis rate limits on auth, request creation and uploads; helmet; upload type/size/magic-byte checks; never expose hashes, private documents, secrets or stack traces.
9. **Privacy (DPDP):** consent at sign-up and request time; mechanics see only a ~500 m snapped location before accepting; live location sharing stops when the booking ends; location trails are deleted after 30 days; admin data access is audited; **never store full Aadhaar numbers** (masked only, images in the private bucket).
10. **Audit** every admin action, verification decision, manual assignment, price change and payment confirmation.
11. **Reliability:** sockets are never the source of truth (resync over REST); job handlers are idempotent; graceful shutdown; `/healthz` and `/readyz`; failure modes are documented in runbooks.
12. **Simulator:** staging and local only. It must refuse to start when `APP_ENV=production`, and production queries exclude `is_simulated`.
13. **Never claim capacity numbers that haven't been load-tested.** Never present straight-line distance as driving distance.
14. **Priorities when they conflict:** correctness > security/privacy/integrity > atomic dispatch > realtime UX > maintainability > low cost > performance > UX polish.
