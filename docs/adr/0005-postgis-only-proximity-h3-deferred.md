# 0005 — PostGIS-only proximity search; H3 deferred

- Status: Accepted
- Date: 2026-12-06

## Context
Pilot scale is tens of mechanics. H3 helps with zone analytics, heatmaps and surge pricing, none of which we need yet.

## Decision
Candidate search uses PostGIS `ST_DWithin` + KNN `<->` over a partial GiST index on approved mechanics' `last_location`, with adaptive radii 2 → 5 → 10 → 20 km. `packages/geospatial/zones.ts` defines a `ZoneIndex` interface with a no-op implementation, which is the seam for adding H3 later. No H3 dependency now.

## Consequences
- One source of truth for location queries. Simple and exact.
- Hot-path search reads the Postgres last-known location (written at most every 60 s), filtered by Redis presence.

## Rejected alternatives
- **Redis GEO:** would make Redis part of the dispatch truth and add commands per update.
- **H3 now:** a dependency and complexity with no pilot benefit.
