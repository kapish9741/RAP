# Cloudflare Worker proxy outage

**Symptoms:** `api.<domain>` unreachable while the Cloud Run `run.app` URL answers `/healthz`.

**Temporary workaround (minutes, reversible):**
1. In Cloud Run, unset `ORIGIN_AUTH_SECRET` and `CLIENT_IP_HEADER` (new revision). Note: this weakens the origin lock and IP-based rate limits.
2. Point the apps at the run.app URL (`VITE_API_URL`) and redeploy Pages. Cookies will be third-party: Safari users may need to sign in again, and guests keep working with their tokens.
3. Revert both once Cloudflare recovers.

**Follow-up:** if this recurs, consider the Global external Application Load Balancer (ADR-0011 upgrade path, ~$18/month).
