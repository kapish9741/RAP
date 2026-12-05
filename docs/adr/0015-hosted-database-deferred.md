# 0015 — Hosted Postgres choice deferred to Phase 11

- Status: Proposed
- Date: 2026-12-06

## Context
Options (prices to re-verify in Phase 11):
- (a) **Cloud SQL Enterprise `db-f1-micro`, asia-south1:** ≈ $12–14/month including storage and backups; always on; shared core with no SLA; automated backups + PITR.
- (b) **Neon Free:** $0, 100 CU-hours/month and 1 GB per project, scales to zero, PostGIS available. Need to confirm an India region and the history-restore window.
- (b′) **Supabase Free:** $0, 0.5 GB, Mumbai region, PostGIS available, **paused after 7 days without activity**, no PITR on free.

## Decision
Defer the choice. Keep the code portable: plain `pg` driver, standard extensions only (`postgis`), no provider SDKs, migrations through drizzle-kit, connection string from env. Current leaning: Neon Free for the pilot, Cloud SQL as the upgrade path. Add a nightly `pg_dump` to private R2 whichever we choose.

## Consequences
Phase 11 includes a short comparison with re-checked prices before anything is created.
