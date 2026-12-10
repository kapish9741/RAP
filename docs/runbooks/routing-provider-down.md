# Routing provider (OpenRouteService) down or out of quota

**Symptoms:** Logs show `routing provider failed; using approximation`. The apps show ETAs labelled "(approx)".

**Impact:** Dispatch keeps working on straight-line distance × 1.4 at 25 km/h (ADR-0010). After 3 consecutive failures the circuit breaker skips ORS for 60 s, so there's no added latency. Towing estimates are approximate.

**Actions:** Check the ORS dashboard (https://account.heigit.org) for the daily quota (Matrix 500/day, Directions 2,000/day on the free plan) and the key's validity. A 403 means the quota is used up; it resets 24 h after the first request. If quota is the recurring problem, reduce matrix calls (lower `routedCandidates` in dispatch settings) or apply for the collaborative plan.
