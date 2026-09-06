#!/usr/bin/env bash
set -euo pipefail

# Release validation must use the least-privileged integration database role.
# Keep the local `npm run validate` fallback available, but fail closed here so
# a post-merge check can never point integration tests at live property data.
: "${INTEGRATION_TEST_DATABASE_URL:?INTEGRATION_TEST_DATABASE_URL must point to the dedicated integration database for release validation}"

# Reconcile dependencies exactly from the committed lockfile.
npm ci --no-audit --no-fund

# Catch merged TypeScript, bundling, and integration regressions before workflows restart.
npm run validate:release
