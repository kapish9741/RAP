# Roadmap — 10 days, ~150 commits

Day 1 = 2026-12-06. Every phase ends with the end-of-phase report and waits for approval before the next one starts.

**Commit policy.** Target ≈ 150–160 commits in total. Commits are made at real checkpoints, one logical change each, using Conventional Commits (`feat(dispatch): …`, `test(domain): …`, `docs: …`). We never pad with empty or trivial commits to hit the number. If a day runs over, the count follows the work. No `Co-Authored-By` lines.

**Branching.** One branch per phase, `phase-N/<slug>`, merged into `main` with `--no-ff` after you approve. Nothing is pushed without asking.

## Schedule

| Day | Phases | Target commits | Main deliverables | Accounts you need that day |
|---|---|---|---|---|
| 1 | **0** + start of **1** | ~12 | Architecture docs approved; Turborepo + pnpm, shared configs (TS, ESLint, Prettier, Tailwind preset), Docker Compose (PostGIS, Redis, Mailpit) | — |
| 2 | **1** (rest) | ~18 | Server with api/realtime/worker/main entries, env validation, Drizzle + first migrations, pg-boss, Pino, `/healthz` `/readyz`, Better Auth (verify + reset via Mailpit), permission layer, guest tokens, 3 app shells (shadcn, Geist, i18n en/hi, PWA manifest), GitHub Actions CI | GitHub repo (only when we push) |
| 3 | **2** | ~15 | Customer profile + vehicles; mechanic onboarding wizard (skills, equipment, vehicle types, radius, availability); document upload (local S3 store, magic bytes); admin verification queue; audit log | — |
| 4 | **3** | ~16 | Online/offline, socket location ingest + throttling + plausibility checks, Redis presence, PostGIS search, RoutingProvider (ORS + fallback), PMTiles map, retention job | **OpenRouteService** API key (free) |
| 5 | **4** | ~20 | Service requests (guest + registered), price preview, dispatch rounds, offers + expiry, **atomic accept + concurrency test**, booking state machine, start PIN, cancellations + re-dispatch, no-mechanic fallback, idempotency | — |
| 6 | **5** | ~15 | Socket.IO auth/rooms/validation/rate limits, reconnect + REST resync, live tracking, offer delivery UI, Web Push (VAPID), PWA install flow, wake lock, offer sound | — |
| 7 | **6** + **7a** | ~16 | Simulator (bot mechanics on real roads, DEMO badges, production guard), Sonipat seed; quotations with line items, approve/reject paths (visit fee / tow conversion) | — |
| 8 | **7b** + **9** | ~16 | Cash/UPI record + confirm, mechanic ledger, reviews, complaints, PaymentProvider interface; React Email templates (en/hi) sent from outbox jobs with retries and a delivery log | **Start now:** domain purchase, Cloudflare account + move DNS, GCP account + billing, Upstash, Resend (DNS verification takes hours) |
| 9 | **8** + **10a** | ~14 | Admin dashboard (overview, live map, booking timelines, manual assign/cancel, pricing editor, ledger, audit viewer, analytics); security review pass, error mapping, Sentry | **Sentry** (free) |
| 10 | **10b** + **11** | ~12 | Full Playwright golden path, Bruno collections, k6 runs with measured numbers, runbooks; **deployment** (budget alerts first, then Artifact Registry, Secret Manager, IAM, database, Cloud Run, Worker proxy, Upstash, R2, Pages ×3, Resend, VAPID, deploy workflows, restore test) | Everything above |
| | | **≈ 154** | | |

### Risks to the schedule (honest view)

- **Day 5 (dispatch) and Day 10 (hardening + deploy) are the heaviest.** If Day 5 overruns, Phase 6 (simulator) shifts into the morning of Day 7. Dispatch correctness is priority #3, so we don't trade its tests for time.
- **Phase 11 depends on you.** Account creation, billing, DNS propagation and Resend/SPF/DKIM verification can each take hours. Starting them on Day 8 keeps Day 10 feasible. Each billable step still waits for your OK, with the cost stated.
- **UI polish is the first thing to give** (priority #8). The flows will work and look clean, but some screens may be functional rather than fully polished by Day 10.
- k6 numbers come from local or staging runs on pilot-sized infrastructure. We report what we measure and claim nothing beyond it.

## Phase checklist

- [x] **Phase 0 — Architecture** (docs only): architecture, ADRs, roadmap, CLAUDE.md
- [x] **Phase 1 — Foundation** (PWA manifest + service worker moved to Phase 5, where push needs them)
- [x] **Phase 2 — Users and providers**
- [x] **Phase 3 — Geospatial and presence** (booking trail sampling lands with bookings in Phase 4; basemap needs `infrastructure/maps/build-tiles.sh`)
- [x] **Phase 4 — Dispatch and bookings** (UIs poll every 3–5 s until Phase 5 adds sockets and push)
- [x] **Phase 5 — Realtime and push** (push needs VAPID keys: `pnpm --filter @roadside/server vapid:generate`)
- [x] **Phase 6 — Demo simulator** (`pnpm sim:start -- --bots 8 --minutes 30 --customers-every 120`, or Admin → Simulator; routes follow real roads only when `ORS_API_KEY` is set)
- [x] **Phase 7 — Quotes, pricing and payments** (towing conversion ends the job with the visit fee and offers a new tow request; same-mechanic tow conversion is deferred)
- [x] **Phase 8 — Admin dashboard**
- [x] **Phase 9 — Email** (guests have no email address: they get push and the tracker instead)
- [x] **Phase 10 — Hardening** (golden path covers guest request → acceptance; k6 has local numbers only, staging runs pending; the Bruno collection hasn't been run through the Bruno CLI)
- [x] **Phase 11 — Deployment files** (image, workflows, Worker, Pages headers, GCP setup script, guide, restore drill done locally). **Going live is yours:** follow [deployment.md](deployment.md); no cloud resource exists yet, and the database choice (Neon recommended) is made when you create the accounts.

## Exit criteria per phase (summary)

| Phase | Done means |
|---|---|
| 1 | `pnpm i && docker compose up -d && pnpm db:migrate && pnpm dev` starts everything; sign-up → Mailpit verification works; lint/typecheck/test green locally and in CI |
| 2 | A mechanic can onboard and upload documents; an admin can approve or reject (audited); a customer can manage vehicles |
| 3 | A mechanic goes online, their location appears on the map, implausible points get flagged; a proximity query returns the expected mechanics in tests |
| 4 | Request → offers → accept → booking works end to end over REST; the concurrent-accept test proves exactly one winner; idempotency tests pass |
| 5 | Two browsers show offer delivery and live tracking; push arrives with the tab backgrounded; reconnect resyncs state |
| 6 | `pnpm sim:start --bots 8` shows bots driving on real roads in staging/local; it refuses to start with `APP_ENV=production` |
| 7 | Quote approve and reject paths, cash/UPI record → confirm, ledger balance, reviews and complaints all work, with unit + integration tests |
| 8 | Admin can watch the live map, manually assign and cancel (audited), and edit pricing (versioned) |
| 9 | Every listed email renders in en and hi in Mailpit; failures retry and get logged |
| 10 | Playwright golden path green; Bruno collection complete; k6 results written up; runbooks written |
| 11 | Staging and production live on the custom domain; budget alerts active; a backup restore has been tested once |
