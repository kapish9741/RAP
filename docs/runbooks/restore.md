# Restore the database

Completed and tested once in Phase 11 for the chosen database host. Outline:
- **Neon:** Branches → restore to a point in time within the plan's history window, or restore the nightly `pg_dump` from the private R2 bucket with `pg_restore --no-owner -d $DATABASE_URL dump.sql`.
- **Cloud SQL:** Backups → restore, or point-in-time recovery to a new instance, then switch `DATABASE_URL`.
- After a restore, run `pnpm db:migrate` (a no-op if up to date) and check `/readyz`.
