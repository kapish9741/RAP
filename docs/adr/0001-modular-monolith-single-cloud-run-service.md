# 0001 — Modular monolith, one Cloud Run service, three entry points

- Status: Proposed
- Date: 2026-12-06

## Context
The pilot has 1–10 users, but the code must be able to scale horizontally later. Running several services multiplies cost, deploy steps and failure points for no benefit at this scale.

## Decision
One Node.js codebase (`apps/server`) with strict modules and four entry points: `api`, `realtime`, `worker`, and `main`, which starts all three in one process. The pilot deploys **one** Cloud Run service running `main`. ESLint `no-restricted-imports` enforces the boundaries: `api`/`realtime`/`worker` never import each other, and `modules` never import any of them. Cross-process socket emits go through `@socket.io/redis-emitter`, so splitting the service later needs no code changes.

## Consequences
- One image, one deploy, one log stream. Cheap.
- A CPU-heavy worker job could add latency to API requests in the same process. That's acceptable at pilot load, and the remedy is to deploy `worker.ts` as its own service.
- All shared state must live in Postgres or Redis, never in memory (which is also required for running 2 instances).

## Rejected alternatives
- **Microservices from day one:** operational cost and distributed transactions with no benefit at this scale.
- **Separate Cloud Run services now:** two or three times the cold starts and configuration, for nothing gained in the pilot.
