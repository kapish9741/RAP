# 0016 — Cloud Run instance-based billing, scale to zero, one Cloud Scheduler job

- Status: Proposed
- Date: 2026-12-06

## Context
With request-based billing, Cloud Run throttles CPU outside active requests, which would stall the in-process pg-boss worker and dispatch timers. With min-instances=0, nothing runs while no traffic arrives.

## Decision
- Instance-based billing (CPU always allocated), **min 0 / max 2** instances, 1 vCPU / 512 MiB, 3600 s timeout, concurrency 250, session affinity on. In Tier 1 asia-south1, ~40 demo hours/month falls inside the free tier (240k vCPU-s, 450k GiB-s).
- Min instances = 1 only during scheduled demos (≈ $43/month if left on all month, which is why it isn't).
- Correctness never depends on timers firing on time: offer expiry is checked against the DB clock on accept, and overdue jobs run on the next start.
- **One Cloud Scheduler job** (free tier) calls `POST /internal/cron/daily` (OIDC-authenticated) at 03:00 IST, so retention, cleanup and reconciliation run at least daily.

## Rejected alternatives
- **Request-based billing:** the worker gets throttled between requests.
- **Always-on min instance:** ≈ $43/month for a demo pilot.
- **Frequent scheduler pings:** effectively always on, the same cost.
