# 0003 — PostgreSQL + PostGIS + Drizzle; UUID v7 keys; timestamptz

- Status: Proposed
- Date: 2026-12-06

## Context
Dispatch correctness depends on transactions, row locks and partial unique indexes, and proximity search needs spatial indexes.

## Decision
- **PostgreSQL 17 + PostGIS 3.5** (works on Cloud SQL, Neon and Supabase), `geography(Point,4326)` with GiST indexes.
- **Drizzle ORM** + drizzle-kit migrations. These are forward-only, follow expand/contract, and get reviewed SQL. Raw SQL through Drizzle's `sql` template (always parameterised) for PostGIS.
- **UUID v7 primary keys generated in the app** (time-ordered, index-friendly). Native `uuidv7()` exists only in PG 18, so app generation keeps us portable.
- **`timestamptz` everywhere, stored in UTC.** Asia/Kolkata is applied only for display and local-hour pricing rules.
- Status columns use Postgres enums. Event and audit tables are protected by a trigger that rejects UPDATE/DELETE.

## Consequences
- Constraints in the database (partial unique indexes, CHECKs) back up the application logic. Even buggy code can't create two active bookings for one mechanic.
- Drizzle's PostGIS support is thin, so geography columns use a small custom type plus raw SQL helpers in `packages/geospatial`.

## Rejected alternatives
- **Prisma:** weaker raw-SQL ergonomics for PostGIS, heavier engine.
- **Serial integer IDs:** guessable IDs, harder to generate on the client for idempotency.
- **Random UUID v4:** scattered index inserts, no natural time ordering.
