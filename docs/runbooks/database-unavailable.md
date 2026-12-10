# Database unavailable

**Symptoms:** `/readyz` returns 503 with `database: down`. Users see "Something went wrong" and mutations fail with `SERVICE_UNAVAILABLE`/`INTERNAL`. Logs show `postgres pool error` or connection timeouts.

**Impact:** Nothing can be created or changed. By design, writes fail closed (architecture §13.2): no booking or payment is ever "assumed done". Sockets stay connected but carry no new events. Jobs pause in Postgres and resume afterwards.

**Immediate actions**
1. Check the provider's status page (Neon or Cloud SQL) and the instance's state in its console.
2. Neon Free: check whether the 100 CU-hours or 1 GB storage quota is exhausted (Billing → Usage). Writes that grow storage fail when it is full.
3. Cloud SQL: check that the instance is running and not mid-maintenance, and its CPU/storage.
4. Confirm the service can reach the database: compare `DATABASE_URL` in Secret Manager with the current connection string (it changes if the database was recreated).

**Recovery:** Once the database answers, the pools reconnect on their own; no restart is needed. Check `/readyz` shows `database: up`. Dispatch rounds overdue during the outage run when the worker resumes. Requests that were SEARCHING may then time out to NO_MECHANIC_FOUND, which the admin "Needs help" page lists.

**Follow-up:** Note how long it lasted in the incident log. If a quota caused it, plan an upgrade (ADR-0015).
