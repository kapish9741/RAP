# 0004 — Redis (Upstash) holds ephemeral and coordination data only

- Status: Accepted
- Date: 2026-12-06

## Context
Redis is fast but, on a free serverless plan, it isn't a durable store, and Upstash bills per command (500k commands/month free).

## Decision
Redis is used only for: mechanic presence plus latest location (one string key per mechanic, 90 s TTL), the Socket.IO adapter pub/sub, rate-limit counters (auth/request/upload routes only), short caches (routing results, 60 s) and short locks. **Never** for bookings, offers, payments or jobs. Connected over TCP with `ioredis`. Command budget: one command per heartbeat, pipelined reads, TTLs on every key, in-memory per-socket rate limits.

## Consequences
- Losing Redis loses nothing permanent. Dispatch degrades to Postgres' last-known location (see the failure modes in architecture §13).
- Command volume has to be measured (Phase 6/10) against the free tier.

## Rejected alternatives
- **Postgres for presence:** a write every 25 s per mechanic is fine at pilot scale, but it would wake serverless Postgres constantly and doesn't scale.
- **In-memory presence:** breaks with 2 instances.
