#!/usr/bin/env bash
set -euo pipefail

# Release validation must use the least-privileged integration database role.
# Keep the local `npm run validate` fallback available, but fail closed here so
# a post-merge check can never point integration tests at live property data.
node scripts/validate-release-env.mjs
export APPLICATION_DATABASE_URL="${EXTERNAL_DATABASE_URL:-${DATABASE_URL:-}}"
export EXTERNAL_DATABASE_URL="$INTEGRATION_TEST_DATABASE_URL"

# Reconcile dependencies exactly from the committed lockfile.
npm ci --no-audit --no-fund

# Catch merged TypeScript, bundling, and integration regressions before workflows restart.
npm run validate:release
