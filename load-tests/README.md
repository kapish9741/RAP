# Load tests (k6)

Scripts for the scenarios in the brief. **No numbers are claimed until they've been run;** record measured results in [results.md](results.md).

| Script | Measures | Notes |
|---|---|---|
| `health.js` | baseline latency through the stack | |
| `request-creation.js` | estimate → create → cancel | per-IP rate limit is 10 creates/10 min: raise it on the target or spread load generators |
| `location-ingest.js` | mechanic location ingestion at the 5 s cadence | seed mechanics first (below); one IP can sign in only 20 mechanics/min unless `AUTH_RATE_LIMIT_PER_MINUTE` is raised on the target |
| `socket-connections.js` | concurrent Socket.IO connections held open | guest-token auth |

Concurrent acceptance is proven for correctness by the 50-way integration test (`apps/server/src/modules/dispatch/dispatch.int.test.ts`) rather than by k6.

## Run

```zsh
brew install k6                                   # once
LOADTEST_PASSWORD='choose-a-long-password' pnpm --filter @roadside/server loadtest:seed -- --count 50
k6 run load-tests/health.js
k6 run -e LOADTEST_PASSWORD='choose-a-long-password' -e MECHANICS=50 load-tests/location-ingest.js
k6 run -e SOCKETS=100 load-tests/socket-connections.js
```

Against staging: add `-e BASE_URL=https://api.<domain> -e CUSTOMER_ORIGIN=https://app.<domain> -e MECHANIC_ORIGIN=https://mechanic.<domain>`. Requests then go through the Cloudflare Worker, as production traffic does. Watch the Upstash command count and Cloud Run instance count while running: load tests cost real money on paid tiers.
