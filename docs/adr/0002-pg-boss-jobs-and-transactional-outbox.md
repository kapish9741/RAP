# 0002 — pg-boss for background jobs and the transactional outbox

- Status: Accepted
- Date: 2026-12-06

## Context
Dispatch rounds, offer expiry, push, email and sweeps must survive restarts, and they must never fire for a state change that rolled back. BullMQ on Redis keeps polling Redis, which burns commands on Upstash's per-command billing, and its jobs can't commit atomically with Postgres writes.

## Decision
Use **pg-boss** (jobs stored in Postgres). Jobs are enqueued with the *same transaction* as the domain change (pg-boss `send(..., { db })` adapter over the Drizzle transaction client), which gives us a transactional outbox. Handlers are idempotent: state guards, `dedupe_key` uniqueness, `ON CONFLICT DO NOTHING`. Polling: 1 s for `dispatch.*`, 5–30 s elsewhere. Singleton keys stop duplicate dispatch rounds.

## Consequences
- Atomic "state change + side effect" without dual writes.
- Adds a little Postgres load and keeps the database awake while the worker runs. That matters for serverless Postgres compute hours (see ADR-0015).
- Latency is bounded by the polling interval, so time-critical socket emits also fire directly after commit (best effort), with the job as the guaranteed path.

## Rejected alternatives
- **BullMQ:** Redis polling cost on Upstash, and no transactional enqueue.
- **Cloud Tasks:** extra GCP service, not transactional with our database, and harder to run locally.
