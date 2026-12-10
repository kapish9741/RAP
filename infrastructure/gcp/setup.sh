#!/usr/bin/env zsh
# One-time GCP setup for Roadside (Phase 11). YOU run this; nothing here runs automatically.
# Re-runnable: each step checks before creating. It creates NO always-on billable resource;
# Cloud Run itself is created by the first deploy (min instances 0).
#
# Prerequisites: `brew install --cask google-cloud-sdk`, `gcloud auth login`, a project with billing linked.
# Usage:
#   PROJECT_ID=<your-project> BILLING_ACCOUNT=<XXXXXX-XXXXXX-XXXXXX> GITHUB_REPO=<owner/repo> \
#     zsh infrastructure/gcp/setup.sh
set -euo pipefail

: "${PROJECT_ID:?set PROJECT_ID (gcloud projects list)}"
: "${BILLING_ACCOUNT:?set BILLING_ACCOUNT (gcloud billing accounts list)}"
: "${GITHUB_REPO:?set GITHUB_REPO, e.g. kapish9741/RAP}"
REGION="${REGION:-asia-south1}"
REPO="${REPO:-roadside}"
BUDGET_INR="${BUDGET_INR:-1500}"

RUNTIME_SA="roadside-runtime@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOY_SA="roadside-deployer@${PROJECT_ID}.iam.gserviceaccount.com"
POOL="github"
PROVIDER="github-oidc"

echo "Project ${PROJECT_ID}, region ${REGION}, repo ${GITHUB_REPO}"
read "ok?Continue? This enables APIs and creates IAM, Artifact Registry, secrets and a budget. [y/N] "
[[ "$ok" == "y" ]] || exit 1

gcloud config set project "$PROJECT_ID" >/dev/null
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')

echo "→ APIs"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com cloudscheduler.googleapis.com \
  billingbudgets.googleapis.com cloudbilling.googleapis.com

echo "→ Budget: ₹${BUDGET_INR}/month, alerts at 33%, 66%, 100% (architecture §12.6)"
if ! gcloud billing budgets list --billing-account="$BILLING_ACCOUNT" --format='value(displayName)' | grep -qx "roadside-monthly"; then
  gcloud billing budgets create --billing-account="$BILLING_ACCOUNT" --display-name="roadside-monthly" \
    --budget-amount="${BUDGET_INR}INR" --filter-projects="projects/${PROJECT_ID}" \
    --threshold-rule=percent=0.33 --threshold-rule=percent=0.66 --threshold-rule=percent=1.0
fi

echo "→ Artifact Registry (${REPO}); keeps only the 10 newest images to stay in the free 0.5 GB"
if ! gcloud artifacts repositories describe "$REPO" --location="$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$REPO" --repository-format=docker --location="$REGION"
fi
cat > /tmp/roadside-ar-policy.json <<'JSON'
[{"name":"keep-10","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":10}},
 {"name":"delete-rest","action":{"type":"Delete"},"condition":{"tagState":"any"}}]
JSON
gcloud artifacts repositories set-cleanup-policies "$REPO" --location="$REGION" \
  --policy=/tmp/roadside-ar-policy.json --no-dry-run >/dev/null

echo "→ Service accounts"
for sa in roadside-runtime roadside-deployer; do
  gcloud iam service-accounts describe "${sa}@${PROJECT_ID}.iam.gserviceaccount.com" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "$sa" --display-name="$sa"
done
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${RUNTIME_SA}" \
  --role=roles/logging.logWriter --condition=None >/dev/null
# secretmanager.viewer reads secret metadata only (which versions exist), never the values.
for role in roles/run.admin roles/artifactregistry.writer roles/secretmanager.viewer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${DEPLOY_SA}" \
    --role="$role" --condition=None >/dev/null
done
# The deployer may deploy revisions that run as the runtime account, and nothing else.
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
  --member="serviceAccount:${DEPLOY_SA}" --role=roles/iam.serviceAccountUser >/dev/null

echo "→ Workload Identity Federation for GitHub Actions (no JSON keys)"
gcloud iam workload-identity-pools describe "$POOL" --location=global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "$POOL" --location=global --display-name="GitHub"
gcloud iam workload-identity-pools providers describe "$PROVIDER" --location=global \
  --workload-identity-pool="$POOL" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --location=global \
    --workload-identity-pool="$POOL" --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition="assertion.repository == '${GITHUB_REPO}'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${GITHUB_REPO}" >/dev/null

echo "→ Secrets (created empty; add values with: printf %s 'VALUE' | gcloud secrets versions add NAME --data-file=-)"
SECRETS=(DATABASE_URL REDIS_URL BETTER_AUTH_SECRET ORIGIN_AUTH_SECRET CRON_SECRET RESEND_API_KEY
  VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY ORS_API_KEY STORAGE_ACCESS_KEY_ID STORAGE_SECRET_ACCESS_KEY SENTRY_DSN)
for env in staging production; do
  for name in $SECRETS; do
    id="${env}-${name//_/-}"
    id="${id:l}"
    gcloud secrets describe "$id" >/dev/null 2>&1 ||
      gcloud secrets create "$id" --replication-policy=user-managed --locations="$REGION" >/dev/null
    gcloud secrets add-iam-policy-binding "$id" --member="serviceAccount:${RUNTIME_SA}" \
      --role=roles/secretmanager.secretAccessor >/dev/null
  done
done

cat <<OUT

Done. Set these in GitHub → Settings → Secrets and variables → Actions → Variables:
  GCP_PROJECT_ID   = ${PROJECT_ID}
  GCP_REGION       = ${REGION}
  GCP_WIF_PROVIDER = projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}
  GCP_DEPLOY_SA    = ${DEPLOY_SA}
  GCP_RUNTIME_SA   = ${RUNTIME_SA}
Next: docs/deployment.md, step 4 (fill the secrets).
OUT
