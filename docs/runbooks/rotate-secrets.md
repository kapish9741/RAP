# Rotate secrets

| Secret | Effect of rotating |
|---|---|
| `BETTER_AUTH_SECRET` | Signs everyone out. |
| `VAPID_*` | Invalidates every push subscription; apps re-subscribe on next open. |
| `ORIGIN_AUTH_SECRET` | Update the Worker and Cloud Run together, or the API rejects traffic. |
| `RESEND_API_KEY`, `ORS_API_KEY`, R2 keys, `SENTRY_DSN` | No user impact. |
| `CRON_SECRET` | Update the Cloud Scheduler job. |

Steps: add a new version in Secret Manager → deploy a new Cloud Run revision (it reads the latest version) → disable the old version.
