# Deploy and roll back

Written in Phase 11 together with the deploy workflows. Outline:
- Every merge to `main` builds one image (tagged with the git SHA), runs migrations as a Cloud Run Job, and deploys it to staging.
- Production is promoted manually with the **same image digest**.
- **Rollback:** Cloud Run → Revisions → route 100% to the previous revision. Migrations are forward-only and backwards-compatible (expand → migrate → contract), so the previous revision runs on the new schema.
