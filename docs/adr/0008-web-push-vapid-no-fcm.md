# 0008 — Web Push via VAPID, no Firebase SDK

- Status: Proposed
- Date: 2026-12-06

## Context
Mechanics must receive offers while the tab is in the background. We have no native apps.

## Decision
The standard Push API through each app's service worker, signed with VAPID using the `web-push` library in the worker. Offers use TTL 30 s, high urgency, a topic per request, and no PII in the payload. 404/410 responses revoke the subscription. iOS supports push only for Home-Screen-installed PWAs (16.4+); the mechanic onboarding explains this and guides installation.

## Consequences
- No Google SDK or account in the frontend; works on Chrome, Firefox, Edge and installed iOS PWAs.
- Background delivery isn't guaranteed (Android battery savers, iOS limits), so the UI tells mechanics to keep the app open. Wake Lock and the in-app sound cover the foreground case.

## Rejected alternatives
- **Firebase Cloud Messaging SDK:** extra dependency and vendor coupling for the same underlying channel.
- **SMS/WhatsApp:** out of scope for this version. The notification module stays channel-agnostic.
