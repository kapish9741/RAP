# 0012 — Pilot payments: cash/UPI recorded by mechanic, confirmed by customer

- Status: Proposed
- Date: 2026-12-06

## Context
Online collection with splitting and payouts to mechanics needs a payment provider's marketplace product, KYC for the platform and for each mechanic, and regulatory approval. None of that is feasible for a pilot.

## Decision
The customer pays the mechanic directly (cash or UPI). The mechanic records the method and amount, and the customer confirms or disputes it; disputes go to admin. Nothing is marked paid from a frontend signal alone. Platform commission (default 0 %) is posted to an append-only mechanic ledger, and admin records settlements. A `PaymentProvider` interface (intent, verified webhook, idempotent event processing) exists with a no-op implementation for a later Razorpay-style integration. **No fund-splitting or payouts** until provider KYC and marketplace approval are in place.

## Consequences
- Cancellation and unreachable fees can be shown and recorded, but not enforced.
- Payment truth for the pilot relies on two-party confirmation plus admin dispute handling.

## Rejected alternatives
- **Fake or test gateway in the pilot UI:** misleading, and a "paid" signal without real money.
- **Building payouts now:** blocked on KYC and regulatory approval.
