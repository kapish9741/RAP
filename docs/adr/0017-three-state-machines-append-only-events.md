# 0017 — Separate state machines, pure transition tables, append-only events

- Status: Accepted
- Date: 2026-12-06

## Decision
Separate machines for service request, dispatch offer, booking (with towing steps), quotation and payment, linked by IDs. Transition tables and guards are pure data and functions in `packages/domain`, unit-tested to high coverage, and never duplicated in the frontend or route handlers. The frontends read allowed next actions from the API. Each transition is a conditional `UPDATE … WHERE status = $current`, plus an insert into the matching `*_events` table (actor type and id, from, to, reason, payload, UTC timestamp), plus enqueued side effects, all in one transaction. Event tables are append-only (enforced by a trigger).

## Consequences
- Race conditions become `409 STATE_CONFLICT` instead of corrupt state.
- A full audit trail for the admin timelines and dispute handling.

## Rejected alternatives
- **One mega-status on bookings:** mixes dispatch, booking and payment concerns, and makes re-dispatch awkward.
- **Event sourcing as the system of record:** too heavy for the pilot. Current-state rows plus an event log give most of the benefit.
