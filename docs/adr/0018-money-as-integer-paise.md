# 0018 — Money as integer paise

- Status: Proposed
- Date: 2026-12-06

## Decision
All amounts are `bigint` paise in Postgres and `number` integers (safe below 2^53) in TypeScript, with names suffixed `_paise`/`Paise`. Percentages are basis points (`_bps`). Rounding happens once per line, half-up, inside `packages/domain/pricing`. Display uses `Intl.NumberFormat(locale, { style: 'currency', currency: 'INR' })`. Only INR in this version.

## Rejected alternatives
- **`numeric(12,2)` rupees:** works in SQL, but the JS side then needs a decimal library or string handling.
- **Floats:** rounding errors.
