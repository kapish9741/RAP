# Roadside Assistance Platform

A roadside assistance marketplace that connects people whose car or bike has broken down with nearby verified mechanics. The pilot runs in Sonipat, Haryana, as three installable web apps (customer, mechanic, admin) in English and Hindi. It is not an emergency service: the request screen always links to 112.

## Run it locally

Needs Node 22, pnpm 10 and Docker (OrbStack on macOS).

```zsh
cp .env.example .env      # then set BETTER_AUTH_SECRET=$(openssl rand -base64 32)
pnpm install
pnpm infra:up             # Postgres+PostGIS, Redis, Mailpit (http://localhost:8025), SeaweedFS
pnpm db:migrate
pnpm dev                  # API :4000 · customer :5173 · mechanic :5174 · admin :5175
pnpm --filter @roadside/server admin:create --email you@example.com --name "You"
```

To watch the whole marketplace move, sign in to the admin app and use **Simulator → Start**. Simulated mechanics then drive around Sonipat and take jobs.

## Checks

```zsh
pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration && pnpm build
pnpm test:infra           # Cloudflare Worker + Pages headers
pnpm test:e2e             # Playwright golden path (see e2e/tests/golden-path.spec.ts for setup)
```

API docs: http://localhost:4000/docs. API requests for Bruno: `bruno/roadside`. Load tests: `load-tests/`.

## Docs

- Architecture: [docs/architecture.md](docs/architecture.md) · decisions: [docs/adr/](docs/adr/) · roadmap: [docs/roadmap.md](docs/roadmap.md)
- Deploying to staging and production: [docs/deployment.md](docs/deployment.md)
- Runbooks: [docs/runbooks/](docs/runbooks/) · security review: [docs/security-review.md](docs/security-review.md)
- Working rules for contributors and AI agents: [CLAUDE.md](CLAUDE.md)
