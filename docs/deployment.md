# Deploying Roadside (staging → production)

Everything in this guide is **run by you**. The repository contains the files; no cloud resource has been created for you. Each step that can cost money is marked 💰 with the expected cost. Follow the steps in order: later steps use values from earlier ones.

**Placeholders:** `DOMAIN` is the domain you buy (e.g. `roadside.in`), and `PROJECT_ID` is your GCP project ID. Nothing here invents a value. Where a value comes from a dashboard, the step says which one.

## What runs where

| Piece | Service | Staging | Production |
|---|---|---|---|
| API + realtime + worker | Cloud Run `roadside-<env>` (asia-south1) | `api-staging.DOMAIN` | `api.DOMAIN` |
| Proxy in front of Cloud Run (ADR-0011) | Cloudflare Worker | `roadside-api-proxy-staging` | `roadside-api-proxy` |
| Apps | Cloudflare Pages `roadside-{customer,mechanic,admin}` | branch `staging` | branch `main` |
| Database | Neon Free (recommended) or Cloud SQL | separate DB/branch | separate DB |
| Redis | Upstash (Mumbai) | own database | own database |
| Files and map tiles | Cloudflare R2 | `roadside-staging-{private,public}` | `roadside-production-{private,public}` |
| Email | Resend | | |
| Errors | Sentry | | |

## 0. Accounts you need

Create these yourself. Free tiers are enough for the pilot.

| Account | Why | Where the value goes |
|---|---|---|
| Google Cloud, with billing linked 💰 | Cloud Run, Artifact Registry, Secret Manager, Scheduler | `setup.sh` inputs |
| Cloudflare | DNS, Worker, Pages, R2 | GitHub variables and secrets (below) |
| A domain registrar | `DOMAIN` | move its nameservers to Cloudflare |
| Neon **or** Cloud SQL | Postgres 17 + PostGIS | secret `<env>-database-url` |
| Upstash | Redis | secret `<env>-redis-url` (`rediss://…`) |
| Resend | email | secret `<env>-resend-api-key`, DNS records |
| OpenRouteService (optional) | road ETAs | secret `<env>-ors-api-key` |
| Sentry (optional) | errors | secret `<env>-sentry-dsn`, variable `VITE_SENTRY_DSN` |

## 1. Choose the database

The pilot recommendation is **Neon Free**, which costs $0 and scales to zero (architecture §12.4). Cloud SQL `db-f1-micro` costs about ₹1,050–1,250 a month 💰 and is the upgrade path.

**Neon:**
1. Create a project, picking an India region if one is offered and Singapore otherwise.
2. Create a database for each environment.
3. Run `CREATE EXTENSION postgis;` in the SQL editor for each database.
4. Copy the **pooled** connection string (it contains `-pooler` and ends in `?sslmode=require`).

**Cloud SQL:** create a Postgres 17 instance in asia-south1, enable PostGIS, and grant `roles/cloudsql.client` to `roadside-runtime`.

## 2. GCP project setup

```zsh
brew install --cask google-cloud-sdk
gcloud auth login
gcloud billing accounts list          # → BILLING_ACCOUNT
PROJECT_ID=<your-project> BILLING_ACCOUNT=<id> GITHUB_REPO=kapish9741/RAP zsh infrastructure/gcp/setup.sh
```

The script asks before it changes anything, and you can safely run it again. It does the following:
- Enables the APIs.
- Creates a **₹1,500/month budget** with alerts at 33%, 66% and 100%.
- Creates the Artifact Registry repository, keeping the newest 10 images (within the free 0.5 GB).
- Creates two service accounts (runtime and deployer).
- Sets up Workload Identity Federation, limited to your repository, so no JSON keys are needed.
- Creates empty secrets for both environments.

It creates no always-on resource. Cloud Run is created by the first deploy, with min instances 0.

When it finishes, it prints five values. Add them as **GitHub → Settings → Secrets and variables → Actions → Variables**: `GCP_PROJECT_ID`, `GCP_REGION`, `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `GCP_RUNTIME_SA`.

## 3. Cloudflare

1. **DNS:** add `DOMAIN` to Cloudflare (Free plan) and change the nameservers at your registrar. Propagation can take hours.
2. **R2:**
   - Create four buckets: `roadside-staging-private`, `roadside-staging-public`, `roadside-production-private`, `roadside-production-public`. Also create `roadside-backups` for the nightly dumps, with a lifecycle rule that deletes objects after 30 days.
   - Connect custom domains `assets-staging.DOMAIN` and `assets.DOMAIN` to the two public buckets.
   - Create an R2 API token with Object Read & Write on these buckets only. This gives you `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY`.
   - Copy your account ID (R2 overview page) into the GitHub variable `R2_ACCOUNT_ID`.
3. **Map tiles:** run `infrastructure/maps/build-tiles.sh` and upload the output to the public bucket (see its README). Then set the GitHub variables `VITE_TILES_URL` and `VITE_MAP_ASSETS_URL`.
4. **Pages:** create three projects named `roadside-customer`, `roadside-mechanic` and `roadside-admin` using "Direct upload". The workflow uploads to them. Then add custom domains:

   | Project | Production (`main` branch) | Staging (`staging` branch alias) |
   |---|---|---|
   | `roadside-customer` | `app.DOMAIN` | `app-staging.DOMAIN` |
   | `roadside-mechanic` | `mechanic.DOMAIN` | `mechanic-staging.DOMAIN` |
   | `roadside-admin` | `admin.DOMAIN` | `admin-staging.DOMAIN` |

   For the staging domains, add a CNAME to `staging.roadside-<app>.pages.dev`.
5. **API token for CI:** create a token with *Cloudflare Pages: Edit*. Save it as the GitHub **secret** `CLOUDFLARE_API_TOKEN`, and save the account ID as the variable `CLOUDFLARE_ACCOUNT_ID`.
6. **Worker proxy:** do this after the first Cloud Run deploy (step 6), because you need its URL.

## 4. Secrets (per environment)

Each secret was created empty by `setup.sh`. Add a value with:
```zsh
printf %s 'VALUE' | gcloud secrets versions add staging-database-url --data-file=-
```

| Secret (`staging-…` / `production-…`) | Value |
|---|---|
| `database-url` | Neon pooled URL (step 1) |
| `redis-url` | Upstash `rediss://` URL |
| `better-auth-secret` | `openssl rand -base64 32` |
| `origin-auth-secret` | `openssl rand -hex 32`. The same value goes into the Worker (step 6) |
| `cron-secret` | `openssl rand -hex 32` |
| `resend-api-key` | Resend → API Keys (`re_…`) |
| `storage-access-key-id`, `storage-secret-access-key` | the R2 token (step 3.2) |
| `vapid-public-key`, `vapid-private-key` | `pnpm --filter @roadside/server vapid:generate`. Use a **different pair per environment** |
| `ors-api-key` *(optional)* | openrouteservice.org dashboard |
| `sentry-dsn` *(optional)* | Sentry → server project → Client Keys |

The deploy refuses to continue if a required secret has no value. Optional ones are skipped until you set them.

## 5. GitHub settings

- **Variables:**
  - The five `GCP_*` values from step 2.
  - `DOMAIN`.
  - `EMAIL_FROM` (e.g. `help@DOMAIN`).
  - `R2_ACCOUNT_ID`, `CLOUDFLARE_ACCOUNT_ID`.
  - `VITE_TILES_URL`, `VITE_MAP_ASSETS_URL`, `VITE_SENTRY_DSN` (the Sentry DSN for the browser projects is public by design).
- **Secrets:** `CLOUDFLARE_API_TOKEN`.
- **Environments:** create `staging` and `production`. On `production`, add yourself as a **required reviewer**. Promotion then waits for your approval.

## 6. First deploy

1. Push `main`. Once CI passes, **Deploy** runs:
   - builds the image (tagged with the commit) and pushes it;
   - runs migrations as the Cloud Run Job `roadside-migrate-staging`;
   - deploys `roadside-staging` with 1 vCPU / 512 MiB, instance-based billing, min 0 / max 2 instances, a 3600 s timeout and concurrency 250;
   - deploys the three apps to their `staging` branches.

   The final smoke check fails on this first run, because the Worker doesn't exist yet.
2. Get the Cloud Run URL: `gcloud run services describe roadside-staging --region asia-south1 --format='value(status.url)'`.
3. Deploy the Worker:
   ```zsh
   cd infrastructure/cloudflare/api-proxy
   sed -i '' "s/DOMAIN/<your domain>/g" wrangler.toml
   pnpm dlx wrangler@4.166.0 login
   pnpm dlx wrangler@4.166.0 secret put ORIGIN_URL --env staging            # the run.app URL
   pnpm dlx wrangler@4.166.0 secret put ORIGIN_AUTH_SECRET --env staging    # same as staging-origin-auth-secret
   pnpm dlx wrangler@4.166.0 deploy --env staging
   ```
4. Check it: `curl https://api-staging.DOMAIN/readyz` should return `"status":"ready"`, and `curl <run.app URL>/readyz` should return 403 (direct access is locked).
5. Create the first admin from your machine against the staging database:
   ```zsh
   DATABASE_URL='<staging url>' pnpm --filter @roadside/server admin:create --email you@DOMAIN --name "Your Name"
   ```
6. Re-run the failed Deploy job; the smoke check now passes.

## 7. Resend (email)

In Resend, add `DOMAIN` and copy the SPF, DKIM and (recommended) DMARC records into Cloudflare DNS, set to DNS-only (not proxied). Wait for "Verified". Until then, sends fail with 403 and are logged in `notifications` (see [runbooks/email-failures.md](runbooks/email-failures.md)).

## 8. Daily maintenance (Cloud Scheduler)

The first three jobs per billing account are free. This one wakes the service once a day so retention and cleanup always run (ADR-0016).
```zsh
gcloud scheduler jobs create http roadside-daily-staging --location asia-south1 \
  --schedule '30 21 * * *' --time-zone 'Etc/UTC' --http-method POST \
  --uri 'https://api-staging.DOMAIN/internal/cron/daily' \
  --headers "x-cron-secret=$(gcloud secrets versions access latest --secret staging-cron-secret)"
```
Create the same job for production with `api.DOMAIN` and `production-cron-secret`. The call goes through the Worker, which adds the origin secret.

## 9. Promote to production

Repeat step 3.6 (the Worker) and step 8 (Scheduler) for production, using the production secrets and no `--env`.

Then go to **Actions → Promote to production → Run workflow** and enter the full commit SHA shown in the staging Deploy summary. After your approval, it:
- deploys the **same image digest** that ran on staging,
- runs the production migrations,
- deploys the apps to their `main` branches,
- runs a smoke check.

## 10. Nightly backups

Add the following, then trigger **Nightly database backup** once by hand and check that the file appears in R2:
- Secrets: `BACKUP_DATABASE_URL` (production, **direct** non-pooled URL), `BACKUP_PASSPHRASE` (`openssl rand -hex 32`; also store it in your password manager, since without it backups can't be read), and `BACKUP_R2_ACCESS_KEY_ID` / `BACKUP_R2_SECRET_ACCESS_KEY` (a token limited to `roadside-backups`).
- Variables: `BACKUP_BUCKET=roadside-backups` and `BACKUP_ENABLED=true`.

Restore steps: [runbooks/restore.md](runbooks/restore.md).

## Cost checklist (before and after going live)

- [ ] Budget alert exists (₹1,500, with 33/66/100% thresholds). 💰
- [ ] Cloud Run: min instances **0** and max **2** on both services. Raise min to 1 only during demos ([runbooks/demo-day.md](runbooks/demo-day.md)).
- [ ] No Cloud SQL instance, unless you chose it (≈ ₹1,050–1,250/month). 💰
- [ ] Artifact Registry cleanup policy is active (10 images).
- [ ] Upstash, Neon, Resend, Sentry and R2 are on free plans with no payment method, or with spend caps.
- [ ] `SIMULATOR_ENABLED=false` in production (enforced by env validation, which refuses to start otherwise).

## Rolling back

See [runbooks/deploy-and-rollback.md](runbooks/deploy-and-rollback.md).
