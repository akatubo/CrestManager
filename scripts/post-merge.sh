#!/usr/bin/env bash
set -euo pipefail

# Fail clearly before any release validation when the runtime is unavailable
# in the release environment.
if ! command -v node >/dev/null 2>&1; then
  printf 'post-merge: Node.js executable is required but was not found on PATH\n' >&2
  exit 1
fi

# npm is required for dependency reconciliation and release validation.
if ! command -v npm >/dev/null 2>&1; then
  printf 'post-merge: npm executable is required but was not found on PATH\n' >&2
  exit 1
fi

# npm ci and release validation both depend on the committed manifests. Fail
# here so a partial checkout does not produce a less actionable npm error.
for release_input in package.json package-lock.json; do
  if [[ ! -f "$release_input" ]]; then
    printf 'post-merge: %s is required for release setup but was not found in %s\n' \
      "$release_input" "$PWD" >&2
    exit 1
  fi
done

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
