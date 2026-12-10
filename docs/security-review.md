# Security review (Phase 10)

A self-review against architecture §5.4 and §12. "Test" names the automated test that proves the control.

## Controls in place

| Area | Control | Test |
|---|---|---|
| Input validation | Zod on every route body, params and query; socket events parsed with shared schemas | contracts + route tests; `realtime.int` VALIDATION case |
| SQL | Drizzle with parameterised `sql` templates only; no string-built SQL | (review) |
| AuthN | Better Auth sessions (HttpOnly, Secure on https, SameSite=Lax), email verification required, scrypt | `auth-flow.int` |
| AuthZ | `can()`/`assertCan()` everywhere; `role ===` banned by lint outside `packages/auth`; ownership scopes; strangers get 404 | `permissions.test`, `phase2.int` role boundaries |
| Roles | Server-assigned only; sign-up `role` ignored; admins only via CLI | `auth-flow.int` "never lets the client choose a role" |
| Guests | 256-bit opaque token, SHA-256 stored, scoped to one request, revocable, expiring | `guest-token.int`, dispatch "scoped to its own request" |
| CSRF | Cookie mutations need an allowed Origin + `X-Requested-With`; bearer requests exempt | `auth-flow.int` CSRF |
| WebSocket | Origin checked on handshake (CSWSH), auth at handshake, per-join authorisation, per-socket token bucket | `realtime.int`, `phase5.int` |
| CORS | Exact allowlist of the three app origins | smoke-tested preflight |
| Rate limits | Redis: auth 20/min, request create 10/10 min, estimate 30/min, uploads, complaints; PIN 10/min | `rate-limit.int` |
| Idempotency | Keys claimed in the mutation's transaction; reuse with a different body → 422 | `dispatch.int` |
| Uploads | Magic-byte type check, size caps, sha256, private bucket, 5-minute signed URLs, audited views | `validate.test`, `phase2.int` |
| Secrets | Validated env; never logged (pino redaction); `.env` git-ignored; no secrets in errors | `env.test` |
| Errors | Closed error-code enum; stack traces only in logs/Sentry | error-handler |
| Proxy lock | `X-Origin-Auth` required when configured (HTTP and socket upgrades); client IP trusted only with it | `origin-lock.int` |
| Audit | Admin views, verification decisions, manual assignment, cancels, pricing, ledger, disputes, simulator | `phase2.int`, `money.int`, `ops.int` |
| Privacy | ~500 m grid before acceptance, live location only during the booking, 30-day trail retention, Aadhaar masked, no PII in push or Sentry | `geo.test`, dispatch offer privacy, `presence.int` retention |
| Integrity | Partial unique indexes (one active booking per mechanic/request, one pending offer, one open quote, one live payment); append-only events, audit and ledger | `dispatch.int` (DB), 50-way concurrency test |
| Simulator | Refuses production in code and in env validation; production dispatch never matches simulated mechanics | `simulator.test`, `env.test` |

## Findings fixed during this pass
- Expired idempotency keys and auth verification tokens were never purged. Now handled by the daily maintenance job.
- The proxy origin lock wasn't applied to WebSocket upgrades, which skip Fastify's hooks, so a socket could be opened directly against `run.app`. Now checked in `allowRequest` (`origin-lock.int` test).
- A registered customer's saved phone wasn't used for requests (it isn't in the session). Now read from the database.

## Accepted risks / deferred (honest list)
- **Guest token in `localStorage`:** an XSS bug would expose it. Mitigations: React escaping, no `dangerouslySetInnerHTML`, a token scoped to one request that expires 24 h after the job. A strict CSP on Cloudflare Pages is planned in Phase 11 (`_headers`).
- **Guest phone numbers are unverified** (no SMS). Abuse is limited by rate limits, one live request per phone, and admin blocking.
- **GPS spoofing can't be detected in a browser.** Plausibility checks flag obvious cases only.
- **No 2FA for admins yet.** A Better Auth TOTP plugin is the planned follow-up.
- **Start PIN stored in plain text** (4 digits, 5-attempt lockout, shown only to the booking's customer).
- **No dependency/vulnerability scanning in CI yet.** Run `pnpm audit --prod` before deploys; consider Dependabot.
- **`pnpm audit --prod` (2026-12-06):** `ws` < 8.23 (high, pong-flood DoS) via `socket.io-client` was fixed with a pnpm override. Remaining: esbuild ≤ 0.24.2 (moderate) via `better-auth → drizzle-kit → @esbuild-kit`. It affects only esbuild's dev `serve` mode, which is never started there, so it's accepted until drizzle-kit drops `@esbuild-kit`.
