# 0010 — RoutingProvider: OpenRouteService with a labelled approximate fallback

- Status: Accepted
- Date: 2026-12-06

## Context
Ranking and the customer ETA need road travel time, and the pilot needs a free tier.

## Decision
A `RoutingProvider` interface in `packages/geospatial`. First implementation: the **OpenRouteService** hosted API. Official free Standard limits at the time of writing: Directions 2,000/day and 40/min, Matrix 500/day and 40/min. Re-check before Phase 3. It's called only for the top 5 straight-line candidates, as one matrix call, cached 60 s in Redis on rounded coordinates, with a 1.5 s timeout and a circuit breaker. **Fallback:** haversine × 1.4 road factor at 25 km/h, marked `APPROX` and displayed with "(approx)".

## Consequences
- Dispatch keeps working when the routing provider is down or out of quota.
- ORS has no two-wheeler profile, so bikes use `driving-car`, a slight overestimate in traffic.

## Rejected alternatives
- **Google Distance Matrix:** billed per element, and a key is needed.
- **Self-hosted OSRM/Valhalla:** an always-on VM, which isn't free.
