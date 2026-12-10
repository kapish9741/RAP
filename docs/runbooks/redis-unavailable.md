# Redis (Upstash) unavailable or out of quota

**Symptoms:** `/readyz` reports `redis: degraded`. Logs show `redis error` and `presence unavailable; dispatching on Postgres positions`. Upstash console: database down, or the monthly command limit reached (free: 500k).

**Impact (degraded, not down):**
- Dispatch uses mechanics' Postgres last-known positions (synced at most every 60 s, freshness limit 2 min).
- Presence writes are skipped. Mechanics' "online" state may look stale on the admin live map.
- Socket.IO falls back to single-instance delivery: correct with one instance, partial with two.
- Rate limits on auth, request creation and uploads fail closed: those requests error until Redis returns.

**Immediate actions**
1. Upstash console: check status and usage. If the free quota is exhausted, add a payment method (pay-as-you-go, about $0.20 per 100k commands) or wait for the monthly reset.
2. If it's a regional outage, consider scaling Cloud Run to 1 instance (`max-instances=1`) so socket delivery stays complete.

**Recovery:** Clients reconnect on their own and resync over REST. Mechanics' next heartbeat restores presence within 25 s.

**Follow-up:** Review command volume (Upstash metrics). The biggest consumers are mechanic heartbeats and the simulator. Shorten demo runs or raise the idle heartbeat interval if needed.
