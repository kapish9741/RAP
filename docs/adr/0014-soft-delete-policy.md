# 0014 — Soft delete only where history depends on the row

- Status: Proposed
- Date: 2026-12-06

## Decision
- `users`: never hard-deleted while bookings reference them. On account deletion, PII is **anonymised** (`anonymised_at`; name/email/phone replaced) to satisfy DPDP erasure while keeping booking integrity.
- `vehicles`: `deleted_at`, because past bookings reference them.
- `service_categories`: an `is_active` flag (they're catalogue entries, not deleted).
- `mechanic_profiles`: lifecycle through `verification_status` (`SUSPENDED`), never deleted.
- `pricing_rules`: versioned with `effective_from/to`, never edited or deleted.
- Everything else is hard-deleted when appropriate, or append-only (events, audit, ledger).
- Location trails are hard-deleted by the retention job.

## Rejected alternatives
- **Global `deleted_at` on every table:** every query must remember the filter, partial unique indexes get complicated, and it hides real deletions needed for privacy.
