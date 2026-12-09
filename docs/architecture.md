# Architecture — Roadside Assistance Marketplace

Status: **Approved 2026-12-06 (Phase 0).** This document is the source of truth. Any change to a decision recorded here needs an ADR in [`adr/`](adr/).

Contents

1. [System overview](#1-system-overview)
2. [Monorepo layout and module boundaries](#2-monorepo-layout-and-module-boundaries)
3. [Data model](#3-data-model)
4. [State machines](#4-state-machines)
5. [Auth and authorization](#5-auth-and-authorization)
6. [Presence, location and geospatial](#6-presence-location-and-geospatial)
7. [Dispatch engine](#7-dispatch-engine)
8. [Realtime and Web Push](#8-realtime-and-web-push)
9. [Pricing and payments](#9-pricing-and-payments)
10. [API conventions](#10-api-conventions)
11. [Frontend architecture](#11-frontend-architecture)
12. [Environments, deployment and cost](#12-environments-deployment-and-cost)
13. [Bottlenecks and failure modes](#13-bottlenecks-and-failure-modes)
14. [Dependencies needing approval](#14-dependencies-needing-approval)
15. [Resolved questions](#15-resolved-questions-defaults-adopted-2026-12-06)

---

## 1. System overview

```mermaid
flowchart LR
  subgraph Browsers["Browsers (installable PWAs)"]
    C["customer-web<br/>app.DOMAIN"]
    M["mechanic-web<br/>mechanic.DOMAIN"]
    A["admin-web<br/>admin.DOMAIN"]
  end

  subgraph CF["Cloudflare"]
    Pages["Pages ×3<br/>(static bundles)"]
    Proxy["Worker reverse proxy<br/>api.DOMAIN"]
    R2[("R2<br/>private: documents<br/>public: avatars, PMTiles, fonts")]
  end

  subgraph GCP["Google Cloud — asia-south1"]
    subgraph Run["Cloud Run service (1 container)"]
      API["api<br/>Fastify REST"]
      RT["realtime<br/>Socket.IO"]
      WK["worker<br/>pg-boss handlers"]
    end
    SM["Secret Manager"]
    SCH["Cloud Scheduler<br/>(daily wake-up)"]
  end

  PG[("PostgreSQL + PostGIS<br/>source of truth<br/>+ pg-boss schema")]
  RD[("Upstash Redis<br/>presence, latest location,<br/>socket adapter, rate limits")]
  ORS["OpenRouteService<br/>(routing / ETA)"]
  Resend["Resend (email)"]
  Push["Browser push services<br/>(FCM / APNs / Mozilla)"]
  Sentry["Sentry"]

  C & M & A --> Pages
  C & M & A -- "REST + WebSocket<br/>(cookies / guest token)" --> Proxy --> Run
  C & M & A -- "tiles, signed URLs" --> R2
  API & RT & WK --> PG
  API & RT & WK --> RD
  WK --> ORS
  API --> ORS
  WK --> Resend
  WK -- "VAPID" --> Push
  Run --> Sentry
  SCH --> API
  SM -.-> Run
```

**Key ideas**

- **Modular monolith, one deployable.** A single container image has three entry points (`api`, `realtime`, `worker`) plus `main` (all three in one process). In the pilot, Cloud Run runs `main`. Any entry point can later run as its own Cloud Run service from the same image by changing the start command ([ADR-0001](adr/0001-modular-monolith-single-cloud-run-service.md)).
- **Postgres is the only source of truth.** Bookings, offers, payments, jobs (pg-boss) and the event history all live in Postgres. Redis holds only data we can afford to lose: presence, latest location, pub/sub, counters ([ADR-0004](adr/0004-redis-ephemeral-only.md)).
- **Transactional outbox via pg-boss.** Side effects such as push, email and the next dispatch round are inserted as jobs in the *same transaction* as the state change. If the transaction rolls back, no notification goes out. If it commits, the job is guaranteed to exist ([ADR-0002](adr/0002-pg-boss-jobs-and-transactional-outbox.md)).
- **Sockets are a convenience, never the truth.** Clients always re-fetch state over REST after (re)connecting ([ADR-0007](adr/0007-socketio-websocket-only-redis-adapter.md)).

### 1.1 Request lifecycle (happy path, roadside)

```mermaid
sequenceDiagram
  autonumber
  participant Cu as Customer
  participant API as api
  participant DB as Postgres
  participant W as worker
  participant RT as realtime
  participant Me as Mechanic
  Cu->>API: POST /service-requests (Idempotency-Key)
  API->>DB: tx: insert request(CREATED) + event + job dispatch.round#1
  API-->>Cu: 201 {request, guestToken?}
  W->>DB: dispatch.round#1: candidates (PostGIS), rank, insert ≤3 offers, schedule round#2 @+32s
  W->>RT: (after commit) emit offer:new to mechanic:{id}
  W->>Me: Web Push (backgrounded tab)
  Me->>API: POST /offers/{id}/accept (Idempotency-Key)
  API->>DB: tx: request SEARCHING→ASSIGNED, offer→ACCEPTED, booking(ASSIGNED, PIN), others→SUPERSEDED
  API->>RT: emit booking:status to booking room / offer:revoked to losers
  Me->>API: EN_ROUTE, location stream (socket, ~5 s)
  RT-->>Cu: booking:location (throttled)
  Me->>API: ARRIVED, then IN_SERVICE with PIN read out by customer
  Me->>API: COMPLETED → payment PENDING → record CASH/UPI
  Cu->>API: confirm payment, review → booking CLOSED
```

---

## 2. Monorepo layout and module boundaries

The repository root is this folder (`RAP/`); the package name is `roadside-platform`.

```
.
├── apps/
│   ├── customer-web/          # Vite + React PWA (mobile first)
│   ├── mechanic-web/          # Vite + React PWA (push, wake lock, offer sound)
│   ├── admin-web/             # Vite + React PWA (desktop first)
│   └── server/
│       └── src/
│           ├── entry/         # api.ts, realtime.ts, worker.ts, main.ts
│           ├── api/           # Fastify app, plugins, routes/*.routes.ts
│           ├── realtime/      # Socket.IO server, handshake auth, handlers
│           ├── worker/        # pg-boss queue registration, job handlers
│           ├── modules/       # application services, one folder per bounded module
│           └── infra/         # db, redis, boss, logger, sentry, storage, mailer, publisher
├── packages/
│   ├── config/                # tsconfig bases, eslint, prettier, tailwind preset, env schema helpers
│   ├── contracts/             # Zod schemas for REST + socket events, error codes, shared types
│   ├── domain/                # pure: state machines, pricing, ranking, plausibility, PIN rules
│   ├── database/              # Drizzle schema, migrations, seed, db client factory
│   ├── auth/                  # Better Auth config, permission model, guest-token helpers
│   ├── geospatial/            # PostGIS query builders, RoutingProvider, geo validation, H3 seam
│   ├── notifications/         # channel abstraction, web push, React Email templates
│   ├── storage/               # S3-compatible client (R2 / local S3), signed URLs, magic-byte checks  (added)
│   ├── simulator/             # demo bots (staging only)
│   ├── ui/                    # shadcn-based components, map components, theme
│   └── i18n/                  # en + hi resources, formatting helpers (INR, Asia/Kolkata)
├── infrastructure/{docker,gcp,cloudflare}/
├── load-tests/                # k6
├── bruno/                     # API collections
├── e2e/                       # Playwright (added: spans multiple apps, so not inside one)
├── docs/{architecture.md,adr/,roadmap.md,runbooks/}
├── CLAUDE.md, turbo.json, pnpm-workspace.yaml, package.json
```

**Changes from the starting layout, with reasons**

- `packages/storage`: both the server (uploads, signed URLs) and the simulator (avatars) need file access. Keeping it separate stops `notifications` and `database` from picking up an S3 dependency.
- `e2e/` at the root: the golden-path Playwright test drives two apps at once, so it doesn't belong inside either one.

### 2.1 Server modules (inside `apps/server/src/modules`)

`identity` (users, roles, guest tokens) · `customers` · `mechanics` (onboarding, documents, verification) · `catalog` (categories, skills, equipment, pricing rules) · `presence` (online/offline, location ingest) · `dispatch` (requests, rounds, offers, accept) · `bookings` · `quotes` · `payments` · `ledger` · `reviews` · `complaints` · `notifications` · `audit` · `admin` (read models for the dashboard) · `simulator-control` (staging only).

**Import rules** (enforced with ESLint `no-restricted-imports`, so no extra dependency is needed):

| From ↓ may import → | `modules/*` | `infra/*` | `api/*` | `realtime/*` | `worker/*` | `packages/*` |
|---|---|---|---|---|---|---|
| `api/` | ✅ | ✅ | — | ❌ | ❌ | ✅ |
| `realtime/` | ✅ | ✅ | ❌ | — | ❌ | ✅ |
| `worker/` | ✅ | ✅ | ❌ | ❌ | — | ✅ |
| `modules/` | ✅ (public `index.ts` only) | ✅ | ❌ | ❌ | ❌ | ✅ |
| `packages/domain` | ❌ | ❌ | ❌ | ❌ | ❌ | `contracts` only (no I/O, ever) |

How does a module push a socket event without importing `realtime/`? Through a `RealtimePublisher` port in `infra/publisher`, implemented with `@socket.io/redis-emitter`. The emitter publishes onto the same Redis channel the Socket.IO adapter listens on. So `api` and `worker` can emit to rooms even after they are deployed as separate services that run no socket server.

### 2.2 Entry points

| Entry | Starts | Used when |
|---|---|---|
| `main.ts` | Fastify + Socket.IO (attached to the same HTTP server) + pg-boss workers | Pilot: the single Cloud Run service |
| `api.ts` | Fastify only (pg-boss in *send-only* mode) | Later: separate API service |
| `realtime.ts` | HTTP server + Socket.IO only | Later: separate socket service |
| `worker.ts` | pg-boss workers + a tiny `/healthz` HTTP listener (Cloud Run requires a port) | Later: separate worker service |

All entry points share graceful shutdown: on SIGTERM, flip `/readyz` to 503, stop accepting connections, tell sockets `server:draining`, stop pg-boss with an 8 s grace period, close the pools, then exit. Cloud Run allows 10 s.

---

## 3. Data model

### 3.1 Conventions

- **Primary keys:** UUID v7, generated in the application (time-ordered, so B-tree inserts stay cheap and IDs sort by creation). Generating them in code keeps us portable across Postgres 16/17 hosts, since native `uuidv7()` only exists in PG 18 ([ADR-0003](adr/0003-postgres-postgis-drizzle.md)).
- **Time:** every timestamp is `timestamptz`, stored in UTC. The `Asia/Kolkata` conversion happens only at display time and in pricing rules that need the local hour (night surcharge).
- **Money:** `bigint` **paise** (₹1 = 100 paise). Never floats ([ADR-0018](adr/0018-money-as-integer-paise.md)).
- **Statuses:** Postgres enums (Drizzle `pgEnum`). Adding a value is a one-line migration; removing one is deliberately hard.
- Every table has `created_at` and `updated_at` (`updated_at` maintained by a shared trigger).
- **Event and audit tables are append-only.** A trigger rejects `UPDATE` and `DELETE` on them, so a bug can't rewrite history.
- **Geography:** `geography(Point, 4326)` with GiST indexes.
- **Soft delete** only where an ADR justifies it ([ADR-0014](adr/0014-soft-delete-policy.md)): `users` (anonymised, never hard-deleted, because bookings reference them), `vehicles`, `service_categories` (an `is_active` flag). Mechanics are suspended through their status, never deleted.
- `is_simulated boolean NOT NULL DEFAULT false` on `users`, `mechanic_profiles`, `service_requests` and `bookings`. Production queries filter on it, and a CHECK in production migrations is not possible, so the simulator's env guard is the main defence (see §12.4).

### 3.2 Tables

Legend: **PK** primary key · **FK** foreign key · **UQ** unique · **PUQ** partial unique · **CK** check · **IX** index · **GiST** spatial index.

#### Identity and people

| Table | Key columns | Constraints and indexes |
|---|---|---|
| `users` (Better Auth) | id, name, email, email_verified, image, **role** (`CUSTOMER`/`MECHANIC`/`ADMIN`), phone_e164, preferred_locale (`en`/`hi`), is_simulated, banned_at, anonymised_at | UQ(lower(email)); CK phone matches `^\+91[6-9]\d{9}$`; IX(role) |
| `sessions` (Better Auth) | id, user_id FK, token, expires_at, ip_address, user_agent | UQ(token); IX(user_id) |
| `accounts` (Better Auth) | id, user_id FK, provider_id, account_id, password (scrypt hash) | UQ(provider_id, account_id) |
| `verifications` (Better Auth) | id, identifier, value, expires_at | IX(identifier) |
| `customer_profiles` | user_id PK/FK, consent_version, consent_at | — |
| `guest_contacts` | id, name, phone_e164, consent_version, consent_at, converted_user_id FK null, blocked_at | IX(phone_e164) |
| `guest_access_tokens` | id, service_request_id FK, token_hash (SHA-256), expires_at, revoked_at | UQ(token_hash) |
| `mechanic_profiles` | id, user_id FK, display_name, phone_e164, photo_key, **verification_status** (`DRAFT`/`SUBMITTED`/`APPROVED`/`REJECTED`/`SUSPENDED`), rejection_reason, aadhaar_masked, own_vehicle_desc, own_vehicle_reg, base_location geography null, service_radius_m, **last_location** geography, last_location_at, last_location_accuracy_m, rating_avg numeric(3,2), rating_count, last_assigned_at, is_flagged, is_simulated | UQ(user_id); CK service_radius_m BETWEEN 1000 AND 30000; CK aadhaar_masked ~ `^XXXX-XXXX-\d{4}$`; **GiST(last_location) WHERE verification_status='APPROVED'** |
| `mechanic_documents` | id, mechanic_id FK, kind (`ID_PROOF`/`DRIVING_LICENSE`/`VEHICLE_RC`/`SHOP_PHOTO`/`OTHER`), storage_key, mime_type, size_bytes, sha256, review_status, reviewed_by FK, reviewed_at | IX(mechanic_id); CK size_bytes ≤ 10 MB |
| `skills`, `equipment` | id, code, name_en, name_hi | UQ(code) |
| `mechanic_skills`, `mechanic_equipment` | mechanic_id FK, skill_id / equipment_id FK | PK(composite) |
| `mechanic_vehicle_types` | mechanic_id FK, vehicle_type (`BIKE`/`CAR`) | PK(composite) |
| `mechanic_availability` | id, mechanic_id FK, day_of_week 0–6, start_local time, end_local time | CK start < end. Informational only: being online is what makes a mechanic dispatchable |
| `mechanic_presence_sessions` | id, mechanic_id FK, online_at, offline_at, offline_reason (`MANUAL`/`TTL_EXPIRED`/`ADMIN`) | PUQ(mechanic_id) WHERE offline_at IS NULL |
| `mechanic_locations` (trail) | id, mechanic_id FK, booking_id FK, location, accuracy_m, speed_mps, heading, recorded_at, received_at | IX(booking_id, recorded_at); IX(recorded_at) for the retention job. **Sampled:** ≤ 1 point per 15 s or per 50 m moved, active bookings only |
| `mechanic_location_flags` | id, mechanic_id FK, kind (`TELEPORT`/`LOW_ACCURACY`/`OUT_OF_REGION`/`CLOCK_SKEW`), details jsonb, reviewed_by, reviewed_at | IX(mechanic_id, created_at) |
| `vehicles` | id, owner_user_id FK, vehicle_type, make, model, reg_number, colour, deleted_at | IX(owner_user_id) WHERE deleted_at IS NULL |

#### Catalog and pricing

| Table | Key columns | Constraints and indexes |
|---|---|---|
| `service_categories` | id, code, name_en, name_hi, description_en/hi, **is_roadside_completable**, **requires_towing**, is_active, sort_order | UQ(code); CK NOT (is_roadside_completable AND requires_towing) |
| `category_vehicle_types` | category_id, vehicle_type | PK(composite) |
| `category_required_skills`, `category_required_equipment` | category_id, skill_id / equipment_id | PK(composite) |
| `pricing_rules` | id, category_id FK, vehicle_type, base_fee_paise, visit_fee_paise, per_km_paise, included_km, night_surcharge_bps, night_start_local, night_end_local, cancellation_fee_paise, cancellation_grace_s, commission_bps, effective_from, effective_to, created_by | **PUQ(category_id, vehicle_type) WHERE effective_to IS NULL** (one live rule); CK all amounts ≥ 0; CK visit_fee ≤ base_fee. Rules are never edited: a price change closes the old row and inserts a new one |
| `platform_settings` | key PK, value jsonb, updated_by | Offer TTL, batch size, radii, freshness, default commission. Every change is audited |

#### Dispatch and bookings

| Table | Key columns | Constraints and indexes |
|---|---|---|
| `service_requests` | id, customer_user_id FK null, guest_contact_id FK null, contact_phone_e164, vehicle_type, vehicle_id FK null, category_id FK, description, **pickup_location**, pickup_accuracy_m, landmark, dropoff_location null, dropoff_label, **status**, **is_active**, dispatch_attempt int, current_radius_m, pricing_rule_id FK, price_estimate jsonb (snapshot), parent_booking_id FK null (tow conversion), is_simulated | CK num_nonnulls(customer_user_id, guest_contact_id)=1; CK (category requires towing) ⇒ dropoff_location NOT NULL (enforced in code plus a trigger); **PUQ(contact_phone_e164) WHERE is_active**; **PUQ(customer_user_id) WHERE is_active**; GiST(pickup_location); IX(status) |
| `service_request_events` | id, service_request_id FK, from_status, to_status, actor_type (`USER`/`GUEST`/`SYSTEM`/`ADMIN`), actor_id, reason, payload jsonb | append-only; IX(service_request_id, created_at) |
| `dispatch_rounds` | id, service_request_id FK, dispatch_attempt, round_no, radius_m, candidates_found, offers_made, started_at, ended_at, outcome | UQ(service_request_id, dispatch_attempt, round_no) |
| `dispatch_offers` | id, service_request_id FK, dispatch_round_id FK, mechanic_id FK, dispatch_attempt, **status**, rank, score, distance_m, eta_s, eta_source (`ROUTED`/`APPROX`), est_earnings_paise, offered_at, **expires_at**, responded_at, reject_reason | **UQ(service_request_id, dispatch_attempt, mechanic_id)** (never offer the same job twice in one attempt); **PUQ(mechanic_id) WHERE status='PENDING'** (one pending offer per mechanic); **PUQ(service_request_id, dispatch_attempt) WHERE status='ACCEPTED'**; IX(status, expires_at) |
| `bookings` | id, service_request_id FK, accepted_offer_id FK, mechanic_id FK, customer_user_id / guest_contact_id, **kind** (`ROADSIDE`/`TOWING`), **status**, start_pin char(4), pin_attempts, pin_locked_at, assigned_at … closed_at (one column per milestone), cancelled_reason, cancellation_fee_paise, is_simulated | **PUQ(service_request_id) WHERE status IN (active set)**; **PUQ(mechanic_id) WHERE status IN (active set)**; UQ(accepted_offer_id); CK start_pin ~ `^\d{4}$`; IX(mechanic_id, created_at) |
| `booking_events` | same shape as `service_request_events` | append-only |

The *active set* for bookings is `ASSIGNED, EN_ROUTE, ARRIVED, IN_SERVICE, VEHICLE_LOADED, IN_TRANSIT_TO_GARAGE, DELIVERED`. After `COMPLETED`, the mechanic is free for new jobs even while payment is still pending.

`service_requests.is_active` is set to true on creation. It becomes false when the request ends (`NO_MECHANIC_FOUND`, `CANCELLED_BY_CUSTOMER`) or when its booking reaches `COMPLETED` or a cancellation that doesn't re-dispatch. That one column lets two partial unique indexes guarantee that **a customer, guest or registered, never has two live requests**.

#### Quotes, payments, ledger, feedback

| Table | Key columns | Constraints and indexes |
|---|---|---|
| `quotations` | id, booking_id FK, version_no, kind (`REPAIR`/`TOWING_CONVERSION`), **status**, subtotal_paise, total_paise, note, expires_at, responded_at, rejection_outcome (`VISIT_FEE_ONLY`/`CONVERT_TO_TOWING`) | UQ(booking_id, version_no); **PUQ(booking_id) WHERE status='SUBMITTED'** |
| `quotation_items` | id, quotation_id FK, kind (`PART`/`LABOUR`/`OTHER`), description, quantity, unit_price_paise, line_total_paise | CK quantity > 0; CK line_total = quantity × unit_price |
| `payments` | id, booking_id FK, method (`CASH`/`UPI`/`ONLINE`), **status**, amount_paise, breakdown jsonb (snapshot of every line), upi_reference, recorded_at, confirmed_at, settled_at, auto_confirmed bool, provider, provider_payment_id | **PUQ(booking_id) WHERE status NOT IN ('FAILED','REFUNDED')**; UQ(provider, provider_payment_id) |
| `payment_events` | append-only, same shape as the other event tables | |
| `mechanic_ledger_entries` | id, mechanic_id FK, booking_id FK null, payment_id FK null, kind (`COMMISSION_DUE`/`CANCELLATION_FEE_SHARE`/`SETTLEMENT`/`ADJUSTMENT`), amount_paise (signed: + mechanic owes platform, − platform received), memo, created_by | append-only; **PUQ(payment_id, kind) WHERE kind='COMMISSION_DUE'** (idempotent); IX(mechanic_id, created_at). Balance = `SUM(amount_paise)` |
| `reviews` | id, booking_id FK, mechanic_id FK, author_user_id / author_guest_id, rating smallint, comment, hidden_at, hidden_by | UQ(booking_id); CK rating BETWEEN 1 AND 5 |
| `complaints` | id, booking_id FK null, raised_by_user_id / guest_id, category, description, status (`OPEN`/`IN_REVIEW`/`RESOLVED`/`REJECTED`), assigned_admin_id, resolution, resolved_at | IX(status) |

#### Platform

| Table | Key columns | Constraints and indexes |
|---|---|---|
| `push_subscriptions` | id, user_id / guest_contact_id, endpoint, p256dh, auth, user_agent, locale, last_success_at, failure_count, revoked_at | UQ(endpoint) |
| `notifications` (delivery log) | id, channel (`EMAIL`/`PUSH`), template, recipient ids, booking_id, status (`QUEUED`/`SENT`/`FAILED`/`SKIPPED`), attempts, provider_message_id, error_code, **dedupe_key** | UQ(dedupe_key): the same notification is never sent twice even when a job retries |
| `idempotency_keys` | id, scope (user id, guest token hash, or IP), key, request_hash, status (`IN_PROGRESS`/`DONE`), response_status, response_body jsonb, expires_at | UQ(scope, key); IX(expires_at) |
| `audit_logs` | id, actor_user_id, actor_role, action, entity_type, entity_id, before jsonb, after jsonb, ip, user_agent, request_id | append-only; IX(entity_type, entity_id); IX(actor_user_id, created_at) |
| `pgboss.*` | managed by pg-boss | — |

### 3.3 ER diagram (main relationships)

```mermaid
erDiagram
  users ||--o| customer_profiles : has
  users ||--o| mechanic_profiles : has
  users ||--o{ vehicles : owns
  users ||--o{ sessions : has
  mechanic_profiles ||--o{ mechanic_documents : uploads
  mechanic_profiles ||--o{ mechanic_skills : has
  mechanic_profiles ||--o{ mechanic_equipment : has
  mechanic_profiles ||--o{ mechanic_vehicle_types : serves
  mechanic_profiles ||--o{ mechanic_presence_sessions : logs
  service_categories ||--o{ pricing_rules : priced_by
  service_categories ||--o{ category_required_skills : needs
  service_categories ||--o{ service_requests : for
  guest_contacts ||--o{ service_requests : raises
  users ||--o{ service_requests : raises
  service_requests ||--o{ service_request_events : logs
  service_requests ||--o{ dispatch_rounds : runs
  dispatch_rounds ||--o{ dispatch_offers : makes
  mechanic_profiles ||--o{ dispatch_offers : receives
  service_requests ||--o{ bookings : "results in (≤1 active)"
  dispatch_offers ||--o| bookings : accepted_as
  mechanic_profiles ||--o{ bookings : works
  bookings ||--o{ booking_events : logs
  bookings ||--o{ mechanic_locations : trail
  bookings ||--o{ quotations : has
  quotations ||--o{ quotation_items : lists
  bookings ||--o{ payments : paid_by
  payments ||--o{ payment_events : logs
  payments ||--o{ mechanic_ledger_entries : creates
  mechanic_profiles ||--o{ mechanic_ledger_entries : owes
  bookings ||--o| reviews : rated_by
  bookings ||--o{ complaints : about
  bookings ||--o| service_requests : "tow conversion (parent)"
```

---

## 4. State machines

All transition tables below live in `packages/domain` as data plus pure guard functions. The server calls `transition(machine, current, event, context)`, which returns the next state and the list of side effects, or a typed error. Every transition happens in a transaction that:

1. updates the row conditionally (`… WHERE id = $1 AND status = $current`; zero rows updated means a conflict, mapped to `409 STATE_CONFLICT`),
2. inserts the event row (actor, from, to, reason, payload),
3. enqueues side-effect jobs,
4. commits, then fires best-effort socket emits.

### 4.1 Service request

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> SEARCHING : dispatch round 1 starts
  CREATED --> CANCELLED_BY_CUSTOMER
  SEARCHING --> ASSIGNED : offer accepted / admin manual assign
  SEARCHING --> NO_MECHANIC_FOUND : last radius exhausted
  SEARCHING --> CANCELLED_BY_CUSTOMER
  ASSIGNED --> SEARCHING : booking CANCELLED_BY_MECHANIC (re-dispatch)
  NO_MECHANIC_FOUND --> SEARCHING : customer retries
  NO_MECHANIC_FOUND --> ASSIGNED : admin manual assign
  NO_MECHANIC_FOUND --> CANCELLED_BY_CUSTOMER
  CANCELLED_BY_CUSTOMER --> [*]
```

| From | To | Actor | Guard | Side effects |
|---|---|---|---|---|
| — | CREATED | customer/guest | valid coords in service region; category supports vehicle type; no other active request for this phone/user; Idempotency-Key | event; job `dispatch.round` (attempt 1, round 1) |
| CREATED | SEARCHING | SYSTEM | — | `search_started_at` |
| SEARCHING | ASSIGNED | mechanic (accept) or ADMIN | see §7.4 | booking created; losing offers SUPERSEDED; notify |
| SEARCHING | NO_MECHANIC_FOUND | SYSTEM | radius 20 km exhausted or max duration reached | `is_active=false`; notify customer + admin room |
| CREATED / SEARCHING / NO_MECHANIC_FOUND | CANCELLED_BY_CUSTOMER | customer/guest | — | pending offers → SUPERSEDED; `is_active=false`; no fee |
| ASSIGNED | SEARCHING | SYSTEM | booking ended in CANCELLED_BY_MECHANIC (or admin chose re-dispatch) | `dispatch_attempt += 1`; the previous mechanic is excluded; round 1 job |
| NO_MECHANIC_FOUND | SEARCHING | customer | within 30 min; may change the category | `dispatch_attempt += 1`; `is_active=true` (fails if another live request exists) |
| NO_MECHANIC_FOUND | ASSIGNED | ADMIN | the mechanic is eligible (verified, no active booking) | audited; same accept transaction with a synthetic offer |

### 4.2 Dispatch offer

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> ACCEPTED : mechanic accepts in time and wins
  PENDING --> REJECTED : mechanic declines
  PENDING --> EXPIRED : expires_at passed
  PENDING --> SUPERSEDED : another mechanic won / request cancelled
```

Expiry is enforced **lazily and actively**. Accept checks `expires_at > now()` (using the database clock) regardless of whether a job ran, and the next `dispatch.round` job bulk-marks overdue offers `EXPIRED`. Correctness therefore never depends on a timer firing on time.

### 4.3 Booking

```mermaid
stateDiagram-v2
  [*] --> ASSIGNED
  ASSIGNED --> EN_ROUTE
  EN_ROUTE --> ARRIVED
  ARRIVED --> IN_SERVICE : start PIN ✓ (roadside)
  ARRIVED --> VEHICLE_LOADED : start PIN ✓ (towing)
  IN_SERVICE --> VEHICLE_LOADED : tow-conversion quote approved
  IN_SERVICE --> COMPLETED
  VEHICLE_LOADED --> IN_TRANSIT_TO_GARAGE
  IN_TRANSIT_TO_GARAGE --> DELIVERED
  DELIVERED --> COMPLETED
  COMPLETED --> CLOSED : payment confirmed/settled
  COMPLETED --> DISPUTED
  DISPUTED --> CLOSED : admin resolves
  ASSIGNED --> CANCELLED_BY_CUSTOMER
  EN_ROUTE --> CANCELLED_BY_CUSTOMER
  ARRIVED --> CANCELLED_BY_CUSTOMER
  ASSIGNED --> CANCELLED_BY_MECHANIC
  EN_ROUTE --> CANCELLED_BY_MECHANIC
  ARRIVED --> CANCELLED_BY_MECHANIC
  ARRIVED --> CUSTOMER_UNREACHABLE
  note right of CANCELLED_BY_ADMIN : reachable from any non-terminal state
```

| From | To | Actor | Guard | Side effects |
|---|---|---|---|---|
| ASSIGNED | EN_ROUTE | mechanic | own booking | client location cadence → 5 s; job `booking.watchdog` |
| EN_ROUTE | ARRIVED | mechanic | last fix within 300 m of pickup. If GPS accuracy is poor, allowed with a `geo_unverified` flag | notify customer: "Mechanic has arrived; read them your PIN" |
| ARRIVED | IN_SERVICE / VEHICLE_LOADED | mechanic | PIN matches; fewer than 5 failed attempts. The 5th failure locks the PIN and alerts admin | `pin_verified_at` |
| IN_SERVICE | COMPLETED | mechanic | no `SUBMITTED` quote outstanding | payment `PENDING` created with the full breakdown |
| IN_SERVICE | VEHICLE_LOADED | SYSTEM | a `TOWING_CONVERSION` quote was approved | `kind=TOWING`; dropoff required |
| VEHICLE_LOADED → IN_TRANSIT_TO_GARAGE → DELIVERED → COMPLETED | | mechanic | DELIVERED: within 300 m of dropoff (soft, flagged as above) | tow distance from the route trail feeds the per-km price |
| COMPLETED | CLOSED | SYSTEM | payment `CONFIRMED_BY_CUSTOMER` or `SETTLED` (see 4.5 on auto-confirm) | ledger entry; review prompt; live location sharing stops |
| COMPLETED | DISPUTED | customer or mechanic | within 7 days | complaint created; admin room alert |
| DISPUTED | CLOSED | ADMIN | resolution note | audited |
| ASSIGNED / EN_ROUTE / ARRIVED | CANCELLED_BY_CUSTOMER | customer | reason | fee owed if `now > assigned_at + grace` **and** status ≥ EN_ROUTE |
| ASSIGNED / EN_ROUTE / ARRIVED | CANCELLED_BY_MECHANIC | mechanic | reason required | request ASSIGNED → SEARCHING (re-dispatch, mechanic excluded); counts against mechanic reliability |
| any non-terminal | CANCELLED_BY_ADMIN | ADMIN | reason | audited; optional re-dispatch |
| ARRIVED | CUSTOMER_UNREACHABLE | mechanic | `now ≥ arrived_at + 10 min` | visit fee owed (shown, not enforceable in the pilot); admin room alert |

Terminal states: `CLOSED`, `CANCELLED_BY_*`, `CUSTOMER_UNREACHABLE`. A customer can't cancel from `IN_SERVICE`. To stop at that point, they reject the quote (see 4.4).

### 4.4 Quotation

```mermaid
stateDiagram-v2
  [*] --> SUBMITTED : mechanic (booking IN_SERVICE)
  SUBMITTED --> APPROVED : customer
  SUBMITTED --> REJECTED : customer
  SUBMITTED --> EXPIRED : 15 min, no answer
  SUBMITTED --> WITHDRAWN : mechanic
```

**What happens after a rejection** (the customer must choose one of two outcomes, and the UI shows both prices side by side):

1. **"Pay visit fee and end"** (`VISIT_FEE_ONLY`): booking → COMPLETED and the payment amount is the visit fee only. Any earlier approved quotes stay payable.
2. **"I need towing"** (`CONVERT_TO_TOWING`):
   - **If the same mechanic has `TOW_EQUIPMENT` and a towing price rule exists for the vehicle type:** the mechanic sends a `TOWING_CONVERSION` quote (per-km estimate to a dropoff the customer picks). If it's approved, the booking becomes `kind=TOWING` and moves IN_SERVICE → VEHICLE_LOADED. If that quote is also rejected, outcome 1 applies.
   - **Otherwise:** the booking completes with the visit fee, and a new towing `service_request` is created, pre-filled with the pickup location and `parent_booking_id`, then dispatched normally. The customer confirms the towing price breakdown before dispatch starts.

An `EXPIRED` quote counts as a rejection and offers the same two choices. A booking holds at most one `SUBMITTED` quote at a time (partial unique index).

### 4.5 Payment

```mermaid
stateDiagram-v2
  [*] --> PENDING : booking COMPLETED
  PENDING --> RECORDED_BY_MECHANIC : mechanic records CASH/UPI + amount
  RECORDED_BY_MECHANIC --> CONFIRMED_BY_CUSTOMER : customer confirms
  RECORDED_BY_MECHANIC --> DISPUTED : customer disputes
  CONFIRMED_BY_CUSTOMER --> SETTLED : commission posted to ledger
  DISPUTED --> SETTLED : admin resolves (amount may change)
  DISPUTED --> PENDING : admin asks mechanic to re-record
  state "later: online" as Online {
    [*] --> PROCESSING
    PROCESSING --> SUCCEEDED : verified webhook
    PROCESSING --> FAILED : verified webhook
    SUCCEEDED --> REFUNDED : verified webhook
  }
```

- The amount the mechanic records must equal the booking total. If they differ, the payment goes straight to `DISPUTED`.
- Nothing becomes "paid" from a frontend signal alone. `CONFIRMED_BY_CUSTOMER` requires the customer's authenticated action. If the customer stays silent for 24 h, the payment is auto-confirmed (`auto_confirmed=true`) and remains disputable for 7 days (§15).
- `SETTLED` means the commission ledger entry has been written. With 0 % commission this happens immediately after confirmation.

---

## 5. Auth and authorization

### 5.1 Mechanisms

- **Better Auth** with the Drizzle adapter: email + password, email verification (Mailpit locally, Resend later), password reset, server-side sessions. Session cookie: `HttpOnly; Secure; SameSite=Lax; Domain=.DOMAIN` (cross-subdomain cookies). Locally everything runs on `localhost` ports, and since ports don't affect same-site rules, cookies just work.
- **Roles live on `users.role`**, set by the server only. One role per account for the pilot ([ADR-0006](adr/0006-better-auth-and-guest-tokens.md); §15).
- **Admins** are never created through sign-up. A CLI seed command (`pnpm --filter server admin:create`) creates them, and it's audited.
- **Guest access token:** 256-bit random, shown to the guest once, stored only as a SHA-256 hash, scoped to **one** service request (and its booking), expires 24 h after the booking reaches a terminal state, and revocable. Sent as `Authorization: Bearer` for REST and in `auth.guestToken` for the socket handshake. The browser keeps it in `localStorage` so a refresh doesn't lose the booking. Not a cookie: that avoids CSRF and keeps it scoped.

### 5.2 Flows

```mermaid
sequenceDiagram
  title Guest request and later conversion
  participant G as Guest browser
  participant API
  G->>API: POST /service-requests {name, phone, consent, …}
  API-->>G: 201 {request, guestToken (once)}
  G->>API: GET /service-requests/:id (Bearer guestToken)
  Note over G,API: … booking lifecycle …
  G->>API: POST /auth/sign-up {email, password, guestToken}
  API->>API: create user, verify email, then attach guest_contact.converted_user_id and re-point requests/bookings/reviews
```

- **Registered customer:** sign up → verification email → verified → sessions. Requests require a verified email *or* the guest path. We never block someone at the roadside behind email verification: an unverified user is offered the guest flow pre-filled.
- **Mechanic onboarding:** sign up (role MECHANIC) → verify email → profile wizard (photo, phone, own vehicle, skills, equipment, vehicle types, base location, radius) → upload documents (private R2) → **SUBMITTED** → admin reviews with signed URLs → **APPROVED** (can go online) or **REJECTED** (with a reason, can resubmit). **SUSPENDED** is admin-only and forces the mechanic offline immediately.
- **Admin:** created by CLI; same login page on `admin.DOMAIN`; every admin mutation is written to `audit_logs`. (Optional later: TOTP 2FA through a Better Auth plugin.)

### 5.3 Permission model

`packages/auth` exports `can(principal, action, resource?) → boolean` plus `assertCan(...)`, which throws `403 FORBIDDEN`.

- **Principal** = `{ kind: 'user', userId, role } | { kind: 'guest', serviceRequestId, guestContactId } | { kind: 'system' }`.
- **Actions** are strings such as `request:create`, `request:cancel`, `booking:read`, `booking:transition`, `offer:accept`, `quote:submit`, `quote:respond`, `payment:record`, `payment:confirm`, `mechanic:verify`, `booking:assign_manual`, `pricing:edit`, `ledger:settle`, `audit:read`.
- **Role → action grants** come from a single table. **Resource policies** check ownership: is this the booking's mechanic, the booking's customer, or the guest whose token covers this request?
- Route handlers never contain `if (role === …)`. ESLint bans `role ===` outside `packages/auth`.

### 5.4 Web security

- **CORS:** an exact allowlist of the three app origins, with credentials.
- **CSRF:** `SameSite=Lax` plus a strict `Origin`/`Referer` check on every cookie-authenticated mutation (Better Auth's `trustedOrigins` covers auth routes, and our own hook covers the rest), plus a required `X-Requested-With` header that forces a CORS preflight.
- **Headers:** `@fastify/helmet`.
- **Rate limits:** Redis-backed for auth, request creation and uploads. Socket and location limits are per-connection and in memory, to save Redis commands.
- **Origin lock:** the Cloudflare Worker adds a secret `X-Origin-Auth` header. The API rejects requests without it in staging and production, so `*.run.app` can't be hit directly (except `/healthz`). Client IP comes from `CF-Connecting-IP`, trusted **only** when the origin secret is valid.

---

## 6. Presence, location and geospatial

### 6.1 Presence (Redis)

| Key | Value | TTL | Written |
|---|---|---|---|
| `p:{mechanicId}` | `lat,lng,accuracy,deviceTs,serverTs,status` (one string) | 90 s | every heartbeat / location update (1 command) |
| `rl:*` | rate-limit counters | window | auth, request-create, upload routes |
| `route:{hash}` | cached ORS result | 60 s | routing calls |
| `lock:*` | short locks (simulator control, etc.) | ≤ 30 s | rare |
| socket.io adapter channels | pub/sub | — | per broadcast |

Online/offline is the existence of `p:{id}`. Going offline deletes the key and closes the `mechanic_presence_sessions` row. When the TTL lapses, the mechanic is treated as offline, and a sweep (whenever the worker runs) closes stale session rows in Postgres with reason `TTL_EXPIRED`.

**Postgres sync:** `mechanic_profiles.last_location(_at)` is written at most once every 60 s per mechanic, or immediately on going online. The PostGIS candidate search reads this, so a 2-minute freshness threshold is consistent with it.

### 6.2 Location cadence

| Mechanic state | Client sends | Server accepts at most |
|---|---|---|
| offline | nothing | — |
| online, idle | every 25 s (doubles as the heartbeat) | 1 per 10 s |
| booking EN_ROUTE / towing in transit | every 5 s | 1 per 3 s |
| other booking states | every 25 s | 1 per 10 s |

Location goes over the **socket** (`location:update` with an ack). That keeps it off the HTTP rate limiter and costs no Worker-proxy requests. REST `POST /mechanic/location` is a fallback when the socket is down.

### 6.3 Plausibility checks (pure functions in `domain`, unit-tested)

1. Coordinates in range, inside the **service region bounding box** (initially Sonipat district plus margin, configured in `platform_settings`).
2. `accuracy_m ≤ 100` to count for dispatch. Up to 500 is stored but marked `LOW_ACCURACY`. Above 500 is rejected.
3. Timestamp sanity: device time within −120 s/+10 s of server time, and newer than the last accepted point.
4. Implied speed from the previous point > 150 km/h → `TELEPORT`. The point is dropped and a flag written. Three flags in 24 h → `is_flagged=true`, which the admin sees and dispatch deprioritises.

**Honest limitation:** a browser cannot detect mocked GPS (developer options or spoofing apps on Android). These checks are heuristics. The docs and the admin UI say so.

### 6.4 Proximity search (PostGIS)

```sql
-- sketch; the real query is built in packages/geospatial
SELECT mp.id, ST_Distance(mp.last_location, $pickup) AS distance_m
FROM mechanic_profiles mp
WHERE mp.verification_status = 'APPROVED'
  AND mp.is_simulated = $allowSimulated          -- always false in production
  AND mp.last_location_at > now() - interval '2 minutes'
  AND ST_DWithin(mp.last_location, $pickup, $radius_m)
  AND ST_DWithin(coalesce(mp.base_location, mp.last_location), $pickup, mp.service_radius_m)
  AND EXISTS (SELECT 1 FROM mechanic_vehicle_types v WHERE v.mechanic_id = mp.id AND v.vehicle_type = $vt)
  AND NOT EXISTS (SELECT 1 FROM category_required_skills r WHERE r.category_id = $cat
                  AND NOT EXISTS (SELECT 1 FROM mechanic_skills s WHERE s.mechanic_id = mp.id AND s.skill_id = r.skill_id))
  AND NOT EXISTS (/* same for equipment */)
  AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.mechanic_id = mp.id AND b.status IN (/* active set */))
  AND NOT EXISTS (SELECT 1 FROM dispatch_offers o WHERE o.mechanic_id = mp.id AND o.status = 'PENDING')
  AND NOT EXISTS (SELECT 1 FROM dispatch_offers o WHERE o.service_request_id = $req
                  AND o.dispatch_attempt = $attempt AND o.mechanic_id = mp.id)
  AND mp.id <> ALL($excludedMechanicIds)
ORDER BY mp.last_location <-> $pickup           -- KNN using the GiST index
LIMIT 20;
```

**H3 seam:** `packages/geospatial/zones.ts` defines a `ZoneIndex` interface (`cellFor(point)`, `neighbours(cell, k)`), with a no-op implementation for now. Heatmaps and surge pricing will plug in there later. No H3 dependency yet ([ADR-0005](adr/0005-postgis-only-proximity-h3-deferred.md)).

### 6.5 Routing and ETA

`RoutingProvider` interface: `eta(origins[], destination) → {durationS, distanceM, source: 'ROUTED'|'APPROX'}[]` and `route(a, b) → geometry` (used by the simulator and the towing distance).

- **Implementation 1: OpenRouteService** hosted API. Official free Standard key limits as of this writing: **Directions 2,000/day, 40/min; Matrix 500/day, 40/min** (re-check on the dashboard before Phase 3). Profiles: `driving-car` for both cars and bikes, since a two-wheeler profile isn't available.
- Called **only for the top N = 5** straight-line candidates, as **one** matrix request (5 origins → 1 destination).
- Cached in Redis for 60 s, keyed on coordinates rounded to ~100 m.
- **Fallback** on timeout (1.5 s), 403/429 or any error: `haversine × 1.4` road factor at 25 km/h average urban speed, `source='APPROX'`. The UI then shows "≈ 7 min (approx)". Straight-line distance is never labelled as driving distance.
- A circuit breaker opens for 60 s after 3 consecutive failures, so a quota outage doesn't add latency to every dispatch round.

### 6.6 Map tiles

- A Protomaps **PMTiles** extract (bbox: Haryana + NCR) produced with the `pmtiles extract` CLI from the Protomaps daily build. Hosted on R2 (public path, HTTP range requests). The fonts (glyphs) and sprites it needs are also self-hosted on R2.
- MapLibre GL JS with the `pmtiles` protocol handler and the Protomaps basemap style (light and dark flavours, `hi`/`en` label language).
- Local dev serves the same file from the local S3-compatible store. Size estimate: low hundreds of MB, to be measured in Phase 3.
- Public OSM tile servers are never used.

### 6.7 Privacy-preserving location

- **Before accept:** the mechanic sees the pickup **snapped to a ~500 m grid** (deterministic snapping, not random noise, which can be averaged away) plus distance rounded to 0.5 km. Exact pickup and landmark are revealed only to the assigned mechanic.
- Live mechanic location is broadcast only to `booking:{id}`, and only while the booking is in the active set. It stops at COMPLETED or cancellation.
- **Retention:** `mechanic_locations` older than `LOCATION_RETENTION_DAYS` (default 30) is deleted by a daily job. Service-request pickup coordinates are kept, since they're part of the booking record. Coarsening them is revisited before real public use (§15).

---

## 7. Dispatch engine

### 7.1 Parameters (in `platform_settings`, defaults shown)

| Setting | Default |
|---|---|
| radii | 2, 5, 10, 20 km |
| batch size | 3 |
| offer TTL | 30 s |
| batches per radius | 2 |
| location freshness | 120 s |
| routed candidates (top N) | 5 |
| max search duration | 5 min |
| re-dispatch attempts after mechanic cancel | 2 |

### 7.2 Round algorithm (`dispatch.round` job, singleton key `dispatch:{requestId}:{attempt}:{round}`)

```
BEGIN
  SELECT request FOR UPDATE; if status ∉ {CREATED, SEARCHING} → COMMIT, stop
  if CREATED → SEARCHING (+event)
  UPDATE offers SET EXPIRED WHERE request=… AND status=PENDING AND expires_at <= now()
  if elapsed > max duration → NO_MECHANIC_FOUND, notify, stop
  radius := current radius; if the batches used at this radius ≥ 2 → widen
  loop:
    candidates := PostGIS query (§6.4) at radius
    filter by Redis presence (one pipelined MGET of p:{id}; if Redis is down → skip this filter, rely on PG freshness)
    if none → widen radius (no waiting); after 20 km → NO_MECHANIC_FOUND, stop
    else break
  top5 := ETA via RoutingProvider (cached / fallback)
  ranked := domain.rankCandidates(candidates, top5 ETAs, stats, now)   -- pure
  INSERT ≤3 offers (expires_at = now()+30s) ON CONFLICT DO NOTHING    -- pending-unique protects races
  INSERT dispatch_round row
  enqueue dispatch.round(next) startAfter 32 s
  enqueue push.offer for each new offer (dedupe key = offer id)
COMMIT
after commit: emit offer:new → room mechanic:{id} (best effort; the push job is the backup)
```

**Accept early-exit:** when an offer is accepted, the next round job finds the request ASSIGNED and exits. When every offer in a batch is *rejected* before the expiry, the reject handler enqueues the next round immediately, so the customer doesn't wait out the 30 s.

### 7.3 Ranking (pure, `domain/dispatch/rank.ts`)

`score = 0.55·etaNorm + 0.15·(1 − rating/5) + 0.15·(1 − acceptanceRate₃₀d) + 0.15·fairness`, where

- `etaNorm = min(eta_s / 1800, 1)`. Approximate ETAs get a +10 % penalty, so a routed ETA wins ties.
- `rating` uses a Bayesian prior (4.5 weighted as 5 reviews), so new mechanics aren't punished or over-rewarded.
- `fairness = min(assignmentsLast24h / 5, 1)`, recency-weighted by `last_assigned_at`.
- Flagged mechanics get +0.2.

Lower score is better. Ties break by distance, then mechanic id (deterministic, which makes it testable). Weights live in settings.

### 7.4 Atomic accept

```sql
BEGIN;
-- 1. serialise on the request row; only one transaction can win this
UPDATE service_requests SET status='ASSIGNED', updated_at=now()
 WHERE id=$req AND status='SEARCHING' RETURNING id;          -- 0 rows → 409 OFFER_UNAVAILABLE
-- 2. the offer must be mine, pending and unexpired (DB clock)
UPDATE dispatch_offers SET status='ACCEPTED', responded_at=now()
 WHERE id=$offer AND mechanic_id=$me AND status='PENDING' AND expires_at > now() RETURNING id;  -- 0 rows → 410 OFFER_EXPIRED
-- 3. booking; the partial unique indexes reject a second active booking per request/mechanic
INSERT INTO bookings (... start_pin = random 4 digits ...);   -- unique violation → 409 MECHANIC_BUSY
UPDATE dispatch_offers SET status='SUPERSEDED' WHERE service_request_id=$req AND status='PENDING';
INSERT events (request, booking); enqueue notify jobs;
COMMIT;
```

Any failure rolls back everything. The **concurrency test** (Phase 4) runs 50 parallel accepts across 3 offers plus a concurrent customer cancel and asserts: exactly one booking, exactly one ACCEPTED offer, the others SUPERSEDED or 409/410, and consistent event rows. It runs against a real PostGIS container.

### 7.5 Timeline (typical, Sonipat city with 4 mechanics online)

| t | Event |
|---|---|
| 0 s | request committed; round-1 job queued |
| ≤ 1–2 s | worker picks up the job (pg-boss polling interval set to 1 s for the `dispatch.*` queues) |
| ~2–3 s | PostGIS query (< 20 ms at pilot scale) + ORS matrix (~300–800 ms, or a cache hit) → offers inserted; socket `offer:new` + push |
| 3–33 s | offer visible on the mechanic's screen with a countdown (server-authoritative `expires_at`) |
| ~33 s | round 2 (next batch or wider radius) if nobody accepted |
| ≤ 5 min | hard stop → NO_MECHANIC_FOUND fallback screen (retry · change problem · call 112 if unsafe · admin notified) |

These are design targets, not measurements. Phase 10 measures them with k6 and reports the real numbers.

### 7.6 Idempotency

- Required `Idempotency-Key` (UUID) on: create request, accept/reject offer, booking transitions, submit/respond quote, record/confirm payment, admin manual assign/cancel. Optional on other mutations.
- Stored in `idempotency_keys`, scoped per principal. The row is inserted `IN_PROGRESS` **in the same transaction** as the mutation; the response is stored on commit.
- Same key + same body → the stored response is replayed. Same key + different body → `422 IDEMPOTENCY_KEY_REUSED`. Same key still in progress → `409` with `Retry-After: 1`. Keys expire after 24 h (cleanup job).

### 7.7 Implementation notes (Phase 4)

- **Round jobs carry `afterRound`.** A round job is ignored if another job has already run a later round. That makes the "everyone rejected, go now" shortcut and the scheduled expiry job safe to race: whichever runs first does the work, and the other exits.
- **Accept is its own transaction**, separate from the idempotency-key transaction. Its outcome, the booking or a 409, is what gets stored against the key.
- **Wrong PIN attempts are committed before the error is returned**, and the PIN endpoint is deliberately not idempotency-wrapped, so a retry always counts.
- **Concurrency test** (`apps/server/src/modules/dispatch/dispatch.int.test.ts`): 50 parallel accepts across 3 offers plus a racing customer cancel. It asserts exactly one booking and one accepted offer with the rest superseded, or a clean cancellation with no booking. Stable over repeated runs.
- **Simulated mechanics** can serve any request outside production (`allowSimulated`), so a real customer demo request can be served by bots.

---

## 8. Realtime and Web Push

### 8.1 Socket.IO

- Mounted at `api.DOMAIN/socket.io`. **Transport: WebSocket only** (`transports: ['websocket']`). That removes the need for sticky long-polling sessions through the Cloudflare proxy and across 2 Cloud Run instances. Every target browser (mid-range Android Chrome, iOS Safari 16.4+) supports WebSocket ([ADR-0007](adr/0007-socketio-websocket-only-redis-adapter.md)).
- **Handshake auth:** the session cookie (sent automatically, same site) or `auth.guestToken`. Resolved into a `Principal` and stored on `socket.data`. Unauthenticated sockets are rejected.
- **Rooms:** `user:{userId}` (auto-joined), `mechanic:{mechanicId}` (auto-joined for mechanics), `booking:{bookingId}` (joined explicitly; checked with `can(principal,'booking:read',booking)` on every `room:join`), `admin` (admins only).
- **Validation:** every inbound event is parsed with its Zod schema from `contracts`. Invalid → ack `{ok:false, code:'VALIDATION'}`, and repeated abuse disconnects the socket. Per-socket token-bucket rate limits (in memory).

| Direction | Event | Payload (summary) |
|---|---|---|
| S→C | `offer:new` / `offer:revoked` | offer id, approx location, distance, ETA (source), category, est. earnings, `expiresAt` / reason |
| S→C | `request:status`, `booking:status` | id, status, version, timestamp. **The client must refetch** if `version` skipped |
| S→C | `booking:location` | lat, lng, heading, ts, eta (throttled to 1 per 3 s) |
| S→C | `quote:updated`, `payment:updated` | ids + status |
| S→C | `admin:snapshot` | aggregated map deltas, ≤ 1 per 5 s |
| S→C | `server:draining` | reconnect hint |
| C→S | `presence:heartbeat`, `location:update` | lat, lng, accuracy, deviceTs, speed, heading |
| C→S | `room:join` / `room:leave` | room name |

- **Reconnect:** exponential backoff with jitter, 1 s up to 30 s. On `connect`, the client invalidates its TanStack Query caches for the current request/booking, so authoritative state comes from REST. The UI shows a connection indicator (connected / reconnecting / offline).
- **Keep-alive:** Socket.IO ping every 25 s (under Cloudflare's 100 s idle timeout). The Cloud Run request timeout is 3600 s, so every socket is cut at least hourly, and clients just reconnect.
- **Redis adapter** from day one; `api` and `worker` emit through `@socket.io/redis-emitter`.

### 8.2 Web Push (VAPID)

- `web-push` library in the worker; VAPID keys come from env. The service worker handles `push` and `notificationclick` (opens or focuses the offer screen). No Firebase SDK; the browser's own push service is used through the standard Push API.
- **Subscriptions** are managed per device (`POST/DELETE /push/subscriptions`). A `404`/`410` from the push service revokes the subscription.
- **Offers:** `TTL=30`, `Urgency: high`, `topic=offer-{requestId}` (collapses duplicates). The payload carries no PII ("New job ~2 km away — tap to view").
- **Customer key statuses:** assigned, arrived, quote received, completed.
- **iOS:** push works only for PWAs installed to the Home Screen (iOS 16.4+). The mechanic onboarding detects iOS Safari and shows "Add to Home Screen" steps before asking for notification permission.
- **Mechanic app while online:** Screen Wake Lock (re-acquired on `visibilitychange`), a loud offer sound (audio unlocked by the user's tap on "Go online"), a vibration pattern, and a persistent banner: *"Keep this app open or installed to receive jobs."* The service worker can't play custom sounds, so background offers use the system notification sound.

### 8.3 Implementation notes (Phase 5)

- **Rooms:** `user:{id}` (auto), `request:{id}` (guests auto-join theirs), `booking:{id}` (joined explicitly, authorised with the same loader the REST endpoints use) and `admin`.
- **Location** travels over `location:update` with an ack, using the same `ingestLocation` as the REST fallback. Accepted fixes during a booking are re-broadcast to `booking:{id}` as `booking:location`. Admins see positions by polling `/v1/admin/live/mechanics` every 10 s, rather than every mechanic socket streaming to the admin room, which keeps Redis pub/sub small.
- **Per-socket token bucket:** 20-event burst, refilling 2 per second, kept in memory.
- **Clients poll as a safety net:** every 3–5 s when the socket is down, and every 15–30 s when it is connected.
- **Push** is enqueued with pg-boss `singletonKey` = dedupe key in the same transaction as the change. The per-message delivery log (`notifications` table) is still Phase 9.
- **PWA:** `vite-plugin-pwa` in injectManifest mode, with a shared SW core (`@roadside/ui/sw`) for push and notification clicks. Icons are generated by `tools/generate-icons.mjs`, which has no dependencies. The map chunk and the Devanagari font are excluded from precache.
- **Booking watchdog** (`booking.watchdog` job), from EN_ROUTE onwards, re-arming every minute: no fix for more than 3 min warns the customer (socket + one push); more than 10 min raises an admin alert.

---

## 9. Pricing and payments

- **Price estimate** (pure, `domain/pricing`): `base_fee + night_surcharge(base_fee, local time in Asia/Kolkata) + towing ? per_km × max(0, route_km − included_km) : 0`. Returned as itemised lines and snapshotted onto the request. The customer sees the breakdown and must confirm it before dispatch.
- **Final amount** = base fee (or the visit fee alone if the quote was rejected per §4.4) + approved quote lines + towing distance from the actual route + night surcharge. Stored as `payments.breakdown`.
- **Cancellation fee:** computed and shown per §4.3. In the pilot it's *recorded as owed*. Cash can't be enforced, especially from guests, and the UI says so honestly. (§15)
- **Commission:** `commission_bps` from the pricing rule (default 0). At `SETTLED`, a `COMMISSION_DUE` ledger entry is posted. Admin records `SETTLEMENT` entries when a mechanic pays the platform. The mechanic app shows earnings and the amount owed.
- **`PaymentProvider` interface:** `createIntent`, `verifyWebhook(rawBody, signature)`, `parseEvent`. Only a no-op implementation now. Webhooks must be signature-verified and processed idempotently (UQ on `provider_payment_id`, plus the `notifications`-style dedupe). No fund-splitting or payouts ([ADR-0012](adr/0012-cash-upi-pilot-payments.md)).
- **GST/invoicing** is out of scope for the pilot (§15).

---

## 10. API conventions

- REST under `/v1`. Zod schemas in `contracts` generate the Fastify validation and the OpenAPI spec (`fastify-type-provider-zod`), with Swagger UI at `/docs` outside production.
- **Error shape:** `{ "error": { "code": "OFFER_EXPIRED", "message": "…", "requestId": "…" } }`. Codes are a closed enum in `contracts`, translated on the client. Stack traces are never returned; they are logged with the `requestId`.
- **Pagination:** cursor-based (`?cursor=&limit=`), because UUID v7 sorts by time.
- `GET /healthz` checks the process only. `GET /readyz` checks Postgres (`SELECT 1`), Redis (`PING`, degraded but still 200 when Redis is down) and pg-boss started. It returns 503 while draining.
- **Logs:** Pino JSON with request id, principal id (never PII such as phone numbers), route and latency. Redaction paths cover `authorization`, `cookie`, `phone`, `password`, `token`, and the token fields.

Main resource groups (full list in OpenAPI and Bruno): `auth/*` (Better Auth) · `me` · `customers/vehicles` · `catalog/categories` · `pricing/estimate` · `service-requests` · `offers/:id/{accept,reject}` · `bookings/:id` + `/transitions` + `/pin` · `bookings/:id/quotes` · `payments/:id/{record,confirm,dispute}` · `reviews` · `complaints` · `mechanic/{profile,documents,presence,location,earnings,ledger}` · `push/subscriptions` · `uploads/sign` · `admin/*` · `internal/cron/:task` (Cloud Scheduler with OIDC).

---

## 11. Frontend architecture

- **Shared:** `packages/ui` (shadcn components, theme tokens, `MapView`, `StatusTimeline`, `PriceBreakdown`, `ConnectionIndicator`), `packages/contracts` (types + Zod for forms), `packages/i18n`.
- **State:** TanStack Query owns server state (the socket handlers only invalidate or patch query caches). Zustand holds UI and device state (online toggle, wake lock, audio unlocked, guest token).
- **Forms:** React Hook Form + Zod resolvers using the same schemas as the server.
- **i18n:** i18next + react-i18next. Namespaces per app plus `common`, with English as the fallback. Numbers and currency go through `Intl.NumberFormat('en-IN'|'hi-IN', {currency:'INR'})`; dates through `Intl.DateTimeFormat` with `timeZone: 'Asia/Kolkata'` ([ADR-0013](adr/0013-i18n-i18next.md)).
- **Fonts:** Geist has no Devanagari glyphs, so the stack is `Geist, "Noto Sans Devanagari", system-ui`, with Noto Sans Devanagari self-hosted (subset) and loaded only when the locale is `hi`.
- **PWA:** `vite-plugin-pwa` in `injectManifest` mode (we need our own service worker code for push). Caching: precache the app shell; runtime cache tiles, glyphs and sprites with a size cap; **never** cache API responses that contain booking state.
- **Performance budget (customer app):** ≤ 200 KB gzipped JS before the map chunk (measured: ~146–149 KB per app at Phase 3). MapLibre + PMTiles is a separate ~316 KB gzipped chunk (`@roadside/ui/map`), loaded only on screens that show a map. The first screen is static ("Get help" + the 112 notice) and usable on 3G.
- **Design:** neutral palette, light and dark themes, Geist, subtle borders, no gradients or emoji. Large tap targets (≥ 48 px) on the customer and mechanic apps.
- **Local HTTPS on a real phone:** geolocation and push need a secure context. On a laptop `localhost` qualifies, but on a phone it doesn't, so we'll use a free Cloudflare Tunnel (`cloudflared`) when testing on a device (Phase 3/5).

---

## 12. Environments, deployment and cost

### 12.1 Environments

| | local | staging/demo | production |
|---|---|---|---|
| Postgres | Docker PostGIS (PG 17) | hosted (Phase 11 choice), separate DB/branch | hosted |
| Redis | Docker `redis:7` | Upstash (separate DB) | Upstash |
| Email | Mailpit (`:8025`) | Resend (test domain) | Resend (verified domain) |
| Files | SeaweedFS 4.55 (S3 API on :8333) | R2 `-staging` buckets | R2 |
| Push | real VAPID (dev keys) | real | real |
| Simulator | allowed | allowed | **refuses to start** (`APP_ENV=production` hard guard + `is_simulated` excluded in queries) |
| Swagger UI | on | on | off |

`APP_ENV` and every variable are validated at boot with Zod (`packages/config/env`). A missing or invalid variable crashes startup with a clear message. `.env.example` files are kept in sync, and CI fails if a variable used in the schema is missing from `.env.example`.

### 12.2 Cloud Run settings (pilot)

| Setting | Value | Why |
|---|---|---|
| Region | **asia-south1 (Mumbai)** | Tier 1 pricing (asia-south2 Delhi is Tier 2, more expensive); close to Upstash Mumbai |
| CPU / memory | 1 vCPU / 512 MiB | enough for the pilot; measured in Phase 10 |
| **Billing** | **instance-based ("CPU always allocated")** | the pg-boss worker and timers must run between requests. Request-based billing throttles CPU outside requests, which would stall dispatch rounds ([ADR-0016](adr/0016-cloud-run-instance-billing-and-scheduler.md)) |
| Min / max instances | 0 (1 during scheduled demos) / **2** | cost cap |
| Request timeout | 3600 s | WebSockets |
| Concurrency | 250 | WebSocket connections count toward concurrency |
| Session affinity | on | harmless; WebSocket-only makes it non-critical |
| Ingress | all (fronted by the Cloudflare Worker with the origin secret) | |
| Service account | dedicated; `secretmanager.secretAccessor` on named secrets only, `logging.logWriter`, `cloudsql.client` (only if Cloud SQL) | least privilege |

**Scale-to-zero caveat:** when no traffic arrives, the instance stops, and so does pg-boss. Consequences and mitigations:

- Dispatch is fine: a searching customer keeps the instance alive, and rounds finish within 5 min.
- Overdue jobs simply run on the next start (they're stored in Postgres).
- One **Cloud Scheduler** job (free tier: 3 jobs per billing account) calls `POST /internal/cron/daily` at 03:00 IST to guarantee that retention, cleanup and reconciliation run at least daily.

### 12.3 Custom domain: Cloud Run domain mapping isn't available in asia-south1/2

The current Cloud Run docs list domain mapping only for asia-east1, asia-northeast1, asia-southeast1, europe-north1, europe-west1/4, us-central1, us-east1/4 and us-west1. The options:

| Option | Monthly cost | Verdict |
|---|---|---|
| **Cloudflare Worker reverse proxy** on `api.DOMAIN` → `*.run.app`, WebSockets supported | $0 (free tier: 100k requests/day; one WebSocket = one request) | **Chosen** ([ADR-0011](adr/0011-cloudflare-worker-proxy-for-cloud-run.md)) |
| Global external Application Load Balancer + serverless NEG | ≈ $18+ (forwarding rule) | Rejected for the pilot; the upgrade path if Cloudflare is unsuitable |
| Cloudflare proxied CNAME + Origin Rule Host override | Host override is Enterprise-only | Not possible on the free plan |
| Firebase Hosting rewrite | free | Rejected: no WebSocket support through rewrites |
| Deploy in asia-southeast1 (Singapore) with domain mapping | — | Rejected: domain mapping is in preview, adds latency, and the data would sit outside India |

This means the domain's DNS must be on Cloudflare (a free zone), which also suits Pages and R2.

### 12.4 Monthly cost estimate (pilot: 1–10 users, demos)

Prices checked Dec 2026 from the providers' pages, rounded. Conversion at ~₹88/US$. **Re-verified in Phase 11 before anything is created.**

**Shared by both database options**

| Item | Assumption | Est. / month |
|---|---|---|
| Cloud Run (instance-based, asia-south1) | ~40 instance-hours/month of demos. The free tier is 240k vCPU-s + 450k GiB-s (~66 h of 1 vCPU) | **$0** |
| ↳ if min-instances=1 all month (not planned) | 2.63M vCPU-s × $0.000018 after the free tier | ≈ $43 (≈ ₹3,800). **This is why min=0** |
| Artifact Registry | < 0.5 GB with a cleanup policy (keep the last 5 images) | $0–0.10 |
| Secret Manager | ~12 secrets (6 versions free, then $0.06/version) | ≈ $0.40 |
| Cloud Scheduler | 1 job (3 free) | $0 |
| Cloud Logging / Monitoring | well under the 50 GiB free tier; budget and uptime alerts | $0 |
| Upstash Redis (Mumbai) | free tier: 500k commands/month, 256 MB. See the budget in §13 | $0 (overage $0.20 per 100k) |
| Cloudflare Pages ×3, Worker proxy, DNS | free plans | $0 |
| Cloudflare R2 | < 10 GB (PMTiles + documents); free 1M Class A / 10M Class B ops | $0 |
| Resend | free: 3,000/month, 100/day | $0 |
| Sentry | free Developer plan (5k errors) | $0 |
| OpenRouteService | free Standard key | $0 |
| Domain (.in) | ~₹600–900/year | ≈ ₹60–75 |

**Database options**

| | (a) Cloud SQL Enterprise `db-f1-micro`, asia-south1 | (b) Neon Free | (b′) Supabase Free |
|---|---|---|---|
| Instance | ≈ $9 (third-party listing, July 2026; verify) | $0: 100 CU-hours/month, scales to zero | $0 |
| Storage | 10 GB SSD ≈ $1.9 | 1 GB per project included | 0.5 GB |
| Backups / PITR | automated daily + PITR, ≈ $0.5–1 | limited history-restore window on free (verify) | daily backups, no PITR on free |
| Behaviour | always on; shared core **has no SLA** | cold start ~0.5–1 s after idle | **paused after 7 days without activity** |
| PostGIS | supported | supported (`CREATE EXTENSION postgis`) | supported (install into the `extensions` schema) |
| India region | Mumbai | verify an India region exists in Phase 11 (otherwise Singapore) | Mumbai available |
| **Total incl. shared** | **≈ $12–14/month (≈ ₹1,050–1,250)** | **≈ $0.5/month (≈ ₹45) + domain** | **≈ $0.5/month + domain** |

**Budget guardrails (Phase 11, before anything bills):** a GCP budget of ₹1,500/month with alerts at ₹500 (≈ 33 %), ₹1,000 and ₹1,500; max instances 2; min instances 0; and a checklist confirming no always-on resource exists except an approved database. Note: with Cloud SQL, the ₹500 alert will fire every month by design.

**Current leaning for the pilot:** Neon Free, with Cloud SQL as the documented upgrade path. Decision deferred to Phase 11 as agreed. The code is portable to either: plain `pg` driver, standard extensions only, no provider SDKs.

### 12.5 CI/CD

- **GitHub Actions on every PR:** install (pnpm cache) → lint → typecheck → unit → integration (service containers: PostGIS + Redis) → build.
- **Deploy (Phase 11):** build the image once, push to Artifact Registry, deploy to staging, run smoke tests, then a manual approval promotes **the same image digest** to production. Frontends deploy to Pages per environment with Wrangler. Workload Identity Federation from GitHub means no JSON service-account keys.
- Migrations run as a separate step before traffic shifts (`drizzle-kit migrate` via a Cloud Run Job), and they are forward-only and backwards-compatible (expand → migrate → contract).

### 12.6 Backups

Cloud SQL: automated daily backups with 7 retained, plus PITR. Neon: history restore within the plan's window, plus a **nightly `pg_dump` to a private R2 bucket** (scheduled GitHub Action, free) as our own safety net. The runbook `docs/runbooks/restore.md` is written and tested once in Phase 11.

### 12.7 Uploads (decided in Phase 2)

Uploads go **through the API**, not via presigned PUT URLs. The API streams the multipart body with a byte limit (10 MB documents, 5 MB photos), validates the magic bytes, hashes the file and only then writes it to the bucket. That rejects disguised files before they reach storage, at pilot-scale bandwidth cost. Private documents are read only through 5-minute signed URLs that an admin requests, and each request writes an `admin.document.viewed` audit record. Locally, SeaweedFS stands in for R2 (`minio/minio` is no longer published on Docker Hub).

---

## 13. Bottlenecks and failure modes

### 13.1 Expected bottlenecks (pilot) and budgets

| Resource | Budget / limit | Our usage model | Mitigation |
|---|---|---|---|
| Upstash commands (500k/month free) | | 1 command per heartbeat (25 s): **10 mechanics × 8 h/day online ≈ 350k/month**. En-route 5 s updates add ~720/h per active booking. Adapter publishes are ~1 per broadcast | single-string presence value; in-memory socket rate limits; pipelines; simulator bots auto-stop after 30 min and use 25 s idle cadence. Command count measured and reported in Phase 6/10 |
| ORS quota (500 matrix/day) | | 1 matrix call per dispatch round (top 5), 60 s cache | fallback + circuit breaker; simulator route geometries cached per OD pair |
| Neon compute (100 CU-h/month free) | | only while Cloud Run is up (pg-boss polls ~1 s per dispatch queue, slower elsewhere) | polling intervals tuned: 1 s for `dispatch.*`, 5–30 s for the rest |
| Postgres connections | Neon/Cloud SQL micro: tens | pool 10 per instance (app) + 4 (pg-boss), 2 instances max | small pools; PgBouncer not needed at this scale |
| Cloud Run instance lifetime | 3600 s socket cut | | reconnect + resync |
| Cloud Run cost with min=1 | ~$43/month | | min=1 only during demos, set in a demo runbook |

### 13.2 Failure modes (each gets a runbook in Phase 10)

| Failure | Behaviour |
|---|---|
| **Postgres unavailable** | Writes fail closed with `503 SERVICE_UNAVAILABLE` and a clear UI message; `/readyz` 503. Nothing is "assumed done". pg-boss reconnects. |
| **Redis unavailable** | Dispatch uses the Postgres last-known location with the 2-minute freshness rule. Presence writes are skipped (logged). Socket.IO falls back to single-instance delivery (correct with one instance, degraded with two). Rate limits fail **open** for location and **closed** for auth. Sockets reconnect. |
| **Upstash quota exhausted** | Same as Redis down, plus an alert; the runbook covers switching to pay-as-you-go. |
| **Worker crash mid-job** | pg-boss retries with backoff. Handlers are idempotent (state guards + dedupe keys + `ON CONFLICT`). |
| **Process killed mid-dispatch** | Round jobs are in Postgres and resume on the next start; the stale-search sweep re-enqueues requests SEARCHING with no pending round. |
| **Routing provider down / quota** | APPROX ETA labelled as such; the circuit breaker avoids latency. |
| **Mechanic disconnects mid-booking** | The `booking.watchdog` job checks location age. Over 3 min, the customer sees "Mechanic's connection lost — you can call them". Over 10 min, an admin alert with a manual reassign option. |
| **Customer disconnects** | Nothing lost; state is server-side and the guest token survives a refresh. |
| **Missed payment webhook (future)** | Reconciliation job polls the provider for PROCESSING payments older than 15 min. |
| **Email failure** | Retries with exponential backoff (5 attempts), logged in `notifications`; never time-critical. |
| **Push failure / stale subscription** | 410 → revoked; the in-app socket remains the primary channel while the app is open. |
| **No mechanics** | NO_MECHANIC_FOUND fallback screen + admin alert + manual assignment. |
| **Duplicate taps / retries** | Idempotency keys; conditional updates. |
| **Clock skew** | Server and DB clocks are authoritative; the client countdown is derived from `expiresAt − serverNow` offset by the response time. |
| **Cloudflare Worker / proxy outage** | API unreachable (single point). The runbook covers temporarily pointing the apps at the `run.app` URL (requires turning off the origin lock). |
| **GPS spoofing** | Heuristic flags only; this is disclosed. |

---

## 13a. Demo simulator (Phase 6)

- Bots are real users and mechanic profiles (`bot-N@sim.roadside.invalid`, `is_simulated = true`, approved) that act **only through the public API**, as the mechanic app does. Each run gets a fresh in-memory password.
- **Loop:** poll offers, decide after a delay (accepting with probability *p*), drive the routed path at a set speed sending fixes, arrive, enter the PIN (looked up in the database, standing in for the customer), work or tow, complete.
- **Demo customers** are created through the guest API, then marked `is_simulated`.
- **Guards:** `assertSimulatorAllowed` refuses `APP_ENV=production`, env validation rejects `SIMULATOR_ENABLED=true` in production, and production dispatch never matches simulated mechanics (`allowSimulated`). Runs auto-stop after their duration (cost guard).
- **Honest limits:** without an ORS key, "roads" are straight lines; bots poll rather than use sockets.

## 14. Dependencies needing approval

These are not named in the stack but are needed. **Nothing is installed until you approve.**

| Package | Purpose | Alternative if rejected |
|---|---|---|
| `i18next`, `react-i18next` | i18n (you asked for a proposal) | Lingui (needs a compile step) |
| `vite-plugin-pwa` (+ `workbox-*`) | manifest + service worker build with our own push code | hand-written SW + manual precache list |
| `web-push` | VAPID signing/encryption for Web Push | implement RFC 8291 by hand (not advisable) |
| `@socket.io/redis-adapter`, `@socket.io/redis-emitter`, `ioredis` | adapter (in the spec), emitter for api/worker emits | route all emits through the realtime process |
| `fastify-type-provider-zod`, `@fastify/swagger`, `@fastify/swagger-ui`, `@fastify/cors`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/cookie`, `@fastify/multipart` | Fastify ecosystem plugins | none sensible |
| `pg` | Postgres driver shared by Drizzle and pg-boss | `postgres` (pg-boss needs `pg` anyway) |
| `uuid` (v7) | UUID v7 generation | a 20-line local implementation |
| `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` | R2 / local S3 store (S3 API) | `aws4fetch` (smaller) |
| `file-type` | magic-byte detection for uploads | hand-rolled signatures for JPEG/PNG/PDF/WebP |
| `pmtiles`, `@protomaps/basemaps` | PMTiles protocol + basemap style for MapLibre | write the style JSON by hand |
| `@fontsource/geist-sans`, `@fontsource/noto-sans-devanagari` | self-hosted fonts | Google Fonts CDN |
| `testcontainers` | integration tests against a real PostGIS | Docker Compose services in CI and locally |
| `libphonenumber-js` (min) | Indian phone validation/normalisation | regex only |
| `resend`, `@react-email/components` | email (in the spec) | — |
| `@sentry/node`, `@sentry/react` | Sentry (in the spec) | — |

**Dev-only tools added in Phase 1** (approved with the Day 2 go-ahead): `tsx` (run TS in dev), `tsdown` (bundle the server), `pino-pretty` (local log formatting), `socket.io-client` (socket integration tests), `eslint-plugin-react-hooks` and `eslint-plugin-react-refresh`. Pinned versions: TypeScript 6.0 (typescript-eslint does not support 7 yet) and ioredis 6.1.0.

Docker images (verified 2026-12-06): `imresamu/postgis:17-3.5` (multi-arch; the official `postgis/postgis` image is amd64-only), `redis:7-alpine`, `axllent/mailpit`. **`minio/minio` is no longer pulled from Docker Hub (access denied)**, so the local R2 stand-in will be SeaweedFS or Garage (both arm64), chosen in Phase 2. Local ports: Postgres 54320, Redis 63790, Mailpit 1025/8025, API 4000 (5432/6379/3000 are taken on the dev machine).

---

## 15. Resolved questions (defaults adopted 2026-12-06)

The owner approved Phase 0 without answering the open questions, so the recommended defaults below apply. Any of them can be changed later through an ADR.

1. **Guest token:** an opaque random token stored hashed, scoped to one request (ADR-0006).
2. **One role per account.** A mechanic who breaks down uses the guest flow.
3. **Payment auto-confirm:** if the customer is silent for 24 h after the mechanic records payment, it is auto-confirmed with `auto_confirmed=true`. The customer can still dispute within 7 days.
4. **Cancellation and unreachable fees** are shown and recorded as owed, not enforced.
5. **Commission** defaults to 0 %. **GST invoicing** is out of scope for the pilot.
6. **Pickup coordinates** on closed requests are kept for now. Coarsening them is revisited before real public use.
7. **Node 22 LTS** (already installed; EOL April 2027): `engines >=22.12`, `.nvmrc` = 22, `node:22` image, CI on 22.
8. **The §14 dependency list is approved.** Anything new still needs asking.
9. **Accounts:** ORS key on Day 4, Sentry on Day 9, domain/Cloudflare/GCP/Upstash/Resend started on Day 8.
