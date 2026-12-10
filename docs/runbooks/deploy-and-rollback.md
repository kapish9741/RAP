# Deploy and roll back

## Normal flow
1. Merge to `main`. **CI** runs the checks. On success, **Deploy** builds one image tagged with the commit, runs the staging migrations, deploys `roadside-staging`, deploys the three apps to the Pages `staging` branch, and smoke-checks through the Worker.
2. Test on staging (golden path, plus anything the change touched).
3. **Actions → Promote to production** with the commit SHA from the Deploy summary. After approval, it runs the same digest through production migrations and deploy, then the apps and a smoke check.

## Roll back the API (seconds, no rebuild)
```zsh
gcloud run revisions list --service roadside-production --region asia-south1
gcloud run services update-traffic roadside-production --region asia-south1 --to-revisions <previous-revision>=100
```
Migrations are forward-only and backwards-compatible (expand → migrate → contract), so the previous revision runs on the new schema. **Never** roll a migration back by hand. If a migration is wrong, fix it forward with a new migration.

After a traffic rollback, later deploys send 100% to the newest revision again (the workflow uses `gcloud run deploy`).

## Roll back an app
Cloudflare Pages → project → Deployments → pick the previous production deployment → **Rollback**.

## A failed deploy
- **Migration job failed:** nothing was deployed, and the old revision keeps serving. Read the job logs (`gcloud run jobs executions list --job roadside-migrate-<env>`), fix, then merge again.
- **Smoke check failed:** the new revision is live. Roll back as above, then investigate with `gcloud run services logs read roadside-<env>`.
