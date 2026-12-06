# Architecture Decision Records

Each ADR records one decision: what we chose, why we chose it, and what we rejected. ADRs are immutable once accepted. To change a decision, write a new ADR that supersedes the old one.

| # | Decision | Status |
|---|---|---|
| [0001](0001-modular-monolith-single-cloud-run-service.md) | Modular monolith, one Cloud Run service, three entry points | Accepted |
| [0002](0002-pg-boss-jobs-and-transactional-outbox.md) | pg-boss for jobs and as the transactional outbox | Accepted |
| [0003](0003-postgres-postgis-drizzle.md) | PostgreSQL + PostGIS + Drizzle, UUID v7, timestamptz | Accepted |
| [0004](0004-redis-ephemeral-only.md) | Redis (Upstash) for ephemeral data only | Accepted |
| [0005](0005-postgis-only-proximity-h3-deferred.md) | PostGIS-only proximity search; H3 deferred | Accepted |
| [0006](0006-better-auth-and-guest-tokens.md) | Better Auth cookies + opaque guest tokens; one role per account | Accepted |
| [0007](0007-socketio-websocket-only-redis-adapter.md) | Socket.IO, WebSocket-only, Redis adapter + emitter | Accepted |
| [0008](0008-web-push-vapid-no-fcm.md) | Web Push with VAPID, no Firebase SDK | Accepted |
| [0009](0009-protomaps-pmtiles-on-r2.md) | Protomaps PMTiles hosted on R2 | Accepted |
| [0010](0010-routing-provider-ors-with-fallback.md) | RoutingProvider: OpenRouteService + labelled approximate fallback | Accepted |
| [0011](0011-cloudflare-worker-proxy-for-cloud-run.md) | Cloudflare Worker proxy for the API custom domain | Accepted |
| [0012](0012-cash-upi-pilot-payments.md) | Cash/UPI recorded payments; no gateway, no payouts | Accepted |
| [0013](0013-i18n-i18next.md) | i18next for English + Hindi | Accepted |
| [0014](0014-soft-delete-policy.md) | Soft delete only for users, vehicles, categories | Accepted |
| [0015](0015-hosted-database-deferred.md) | Hosted database choice deferred to Phase 11 | Accepted |
| [0016](0016-cloud-run-instance-billing-and-scheduler.md) | Cloud Run instance-based billing + one Cloud Scheduler job | Accepted |
| [0017](0017-three-state-machines-append-only-events.md) | Separate state machines with append-only event tables | Accepted |
| [0018](0018-money-as-integer-paise.md) | Money stored as integer paise | Accepted |

Template: [0000-template.md](0000-template.md). Status values: Proposed → Accepted → (Superseded by NNNN).
