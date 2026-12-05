# 0006 — Better Auth sessions; opaque guest tokens; one role per account

- Status: Proposed (guest token format and single role are open questions for approval)
- Date: 2026-12-06

## Context
Registered users need secure sessions. A stranded customer must be able to request help without an account.

## Decision
- **Better Auth** with the Drizzle adapter: email + password (default scrypt), email verification, password reset, database sessions. Cookie: `HttpOnly; Secure; SameSite=Lax`, scoped to the parent domain so `app.`, `mechanic.`, `admin.` and `api.` share it. The API and the frontends **must** share one registrable domain, or browsers treat the cookie as third-party.
- **Role on `users.role`**, set only by the server. One role per account in the pilot. Admins are created only through a CLI command.
- **Guest token:** 256-bit random, returned once, stored as a SHA-256 hash in `guest_access_tokens`, scoped to one service request and its booking, expiring 24 h after the booking ends, revocable. Sent as a Bearer header (not a cookie, so there's no CSRF surface). Conversion to an account re-points the guest's records to the new user.
- **Authorization** goes through `can(principal, action, resource)` in `packages/auth`. `role ===` checks are banned elsewhere by lint.

## Consequences
- Revocation and scoping are trivial: delete or expire the hash.
- The guest phone number is unverified (no SMS in this version). Abuse is limited by rate limits, one active request per phone, and admin blocking.

## Rejected alternatives
- **Signed JWT guest token:** can't be revoked without a denylist, and needs key rotation. The spec said "signed". The opaque hashed token is proposed as an equivalent-or-better substitute, pending approval.
- **Multiple roles per user:** more complex permission resolution and UI switching, with no pilot need.
- **argon2:** native bindings complicate the arm64/Cloud Run builds; scrypt is the Better Auth default.
