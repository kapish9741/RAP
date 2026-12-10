# Background jobs failing or piling up

**Symptoms:** Offers aren't sent, emails don't arrive, or requests stay SEARCHING far beyond 5 minutes.

**Diagnose**
```sql
SELECT name, state, count(*) FROM pgboss.job GROUP BY 1, 2 ORDER BY 1, 2;
SELECT name, output, retry_count FROM pgboss.job WHERE state = 'failed' ORDER BY completed_on DESC LIMIT 20;
```
Logs: look for `job queue error`, `email send failed`, `push delivery failed`.

**Common causes**
- **No instance running:** with min-instances 0 and no traffic, jobs wait. Any request wakes the service; the daily Cloud Scheduler call also does.
- **Handler error:** fix and redeploy. Handlers are idempotent, so retried jobs are safe.
- **Email:** provider rejects (unverified domain, bad address). See [email-failures.md](email-failures.md).

**Recovery:** Failed jobs within their retry limit retry automatically. For a stuck request, use admin "Needs help" to assign manually or let the customer retry.
