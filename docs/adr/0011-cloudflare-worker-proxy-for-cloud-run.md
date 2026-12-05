# 0011 — Cloudflare Worker reverse proxy in front of Cloud Run

- Status: Proposed
- Date: 2026-12-06

## Context
Auth cookies require the API on a subdomain of the same registrable domain as the apps. Per the current Cloud Run docs, **domain mapping isn't available in asia-south1 or asia-south2**. On the free plan, Cloudflare's Host-header override (Origin Rules) is Enterprise-only, so a plain proxied CNAME to `*.run.app` gets rejected.

## Decision
A small Cloudflare Worker bound to `api.DOMAIN` forwards HTTP and WebSocket upgrade requests to the Cloud Run `run.app` URL. It sets the correct Host, adds a secret `X-Origin-Auth` header, and passes `CF-Connecting-IP` through. The API rejects requests without the origin secret in staging and production (except `/healthz`) and trusts `CF-Connecting-IP` only when the secret is valid. The domain's DNS moves to Cloudflare.

## Consequences
- $0 on the free tier: 100k requests/day, and each WebSocket counts as one request. Location updates travel over the socket, so they don't use up requests.
- The Worker is a single point of failure. A runbook covers temporarily pointing the apps at `run.app`.

## Rejected alternatives
- **Global external Application Load Balancer + serverless NEG:** ≈ $18+/month for the forwarding rule. Kept as the upgrade path.
- **Firebase Hosting rewrites:** no WebSocket support.
- **Deploying in asia-southeast1 for domain mapping:** the feature is in preview, adds latency, and keeps data outside India.
