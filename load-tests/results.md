# Load-test results

Only measured numbers go here. A local run says nothing about Cloud Run capacity (different CPU, network, cold starts, Upstash latency); staging runs are still to do.

| Date | Target | Script | Load | p50 | p95 | Errors | Notes |
|---|---|---|---|---|---|---|---|
| 2026-12-06 | local dev (`pnpm dev`, tsx, one process; Docker PG/Redis; M3) | `health.js` | 20 VUs, 30 s, 332,591 requests (≈11k/s) | 1.4 ms | 3.6 ms | 0% | `/readyz` pings DB, Redis and pg-boss |
| 2026-12-06 | local dev, same | `location-ingest.js` | 15 mechanics, 5 s cadence, 1 min, 210 requests | 47 ms | 72 ms | 0% | 15, not 50: the auth limit allows 20 sign-ins/min per IP and the dev server wasn't restarted to raise it. Most fixes were THROTTLED by design (10 s minimum when idle). |

**Not yet run:** `request-creation.js` and `socket-connections.js`. Both create guest requests, which are limited to 10 per 10 minutes per IP, so a meaningful run needs staging with the limit raised (or several load generators).

**Concurrency correctness** (not throughput): 50 parallel accepts of one request yield exactly one booking. See `dispatch.int.test.ts`, run on every CI build.
