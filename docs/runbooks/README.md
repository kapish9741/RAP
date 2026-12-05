# Runbooks

These are written and tested in Phase 10 (and the deploy and restore runbooks in Phase 11). Each runbook follows the same layout: **symptoms → impact → immediate actions → recovery → follow-up**.

| Runbook | Scenario | Phase |
|---|---|---|
| `database-unavailable.md` | Postgres down or unreachable; writes fail closed | 10 |
| `redis-unavailable.md` | Upstash down or out of quota; dispatch degrades to the Postgres last-known location | 10 |
| `worker-stuck.md` | pg-boss jobs failing or piling up; stale SEARCHING requests | 10 |
| `routing-provider-down.md` | ORS errors or quota; approximate ETAs | 10 |
| `mechanic-disconnected.md` | Mechanic lost mid-booking; manual reassignment | 10 |
| `no-mechanics.md` | NO_MECHANIC_FOUND spikes; manual assignment | 10 |
| `email-failures.md` | Resend errors, bounces, domain verification | 10 |
| `proxy-outage.md` | Cloudflare Worker proxy down; temporary run.app fallback | 10 |
| `payment-dispute.md` | Customer disputes a cash/UPI payment | 10 |
| `demo-day.md` | Before a demo: min-instances 1, simulator start/stop, afterwards min-instances 0 | 11 |
| `deploy-and-rollback.md` | Promote an image digest, roll back, run migrations | 11 |
| `restore.md` | Restore the database from backup or PITR (tested once) | 11 |
| `rotate-secrets.md` | Rotate VAPID, auth secret, origin secret, API keys | 11 |
