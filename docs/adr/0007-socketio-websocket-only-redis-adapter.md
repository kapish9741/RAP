# 0007 — Socket.IO over WebSocket only, Redis adapter and emitter from day one

- Status: Accepted
- Date: 2026-12-06

## Context
Live tracking and offers need push to the browser. Cloud Run cuts requests at 3600 s, Cloudflare closes idle connections after 100 s, and with long-polling, 2 instances would need sticky sessions.

## Decision
- Socket.IO with `transports: ['websocket']` on both client and server. No long-polling fallback.
- `@socket.io/redis-adapter` from day one, plus `@socket.io/redis-emitter`, so `api`/`worker` processes can emit to rooms.
- Handshake authentication (session cookie or guest token), authorisation on every room join, Zod validation of every inbound event, per-socket in-memory rate limits.
- Ping every 25 s. Clients reconnect with backoff and **re-fetch over REST**. Sockets are never the source of truth.

## Consequences
- No sticky-session dependency; works through the Cloudflare Worker proxy.
- Networks that block WebSockets (rare on mobile data) can't get live updates. The app falls back to polling REST every 10 s when the socket can't connect.

## Rejected alternatives
- **Server-Sent Events:** one-way only. Mechanics need to send location upstream, which would mean a second channel.
- **Long-polling enabled:** needs sticky sessions across instances and the proxy.
