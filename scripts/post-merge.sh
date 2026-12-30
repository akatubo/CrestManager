#!/usr/bin/env bash
set -euo pipefail

# Resolve the checkout from this wrapper's location rather than from the
# caller's working directory. Release hooks may be invoked from elsewhere.
release_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd -- "$release_root"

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

# Keep these minimums aligned with the package engines. Check versions before
# reading manifests, validating the environment, or installing dependencies so
# an unsupported release runtime cannot leave behind a partial setup.
release_version_at_least() {
  local actual="$1"
  local required="$2"
  local actual_major actual_minor actual_patch
  local required_major required_minor required_patch

  actual="${actual#v}"
  IFS=. read -r actual_major actual_minor actual_patch _ <<< "$actual"
  IFS=. read -r required_major required_minor required_patch _ <<< "$required"

  [[ "$actual_major" =~ ^[0-9]+$ ]] &&
    [[ "$actual_minor" =~ ^[0-9]+$ ]] &&
    [[ "$actual_patch" =~ ^[0-9]+$ ]] || return 1

  if (( actual_major != required_major )); then
    (( actual_major > required_major ))
    return
  fi
  if (( actual_minor != required_minor )); then
    (( actual_minor > required_minor ))
    return
  fi
  (( actual_patch >= required_patch ))
}

release_node_version="$(node --version 2>/dev/null || true)"
if ! release_version_at_least "$release_node_version" "20.0.0"; then
  printf 'post-merge: Node.js %s is unsupported; Node.js >=20.0.0 is required\n' \
    "${release_node_version:-unknown}" >&2
  exit 1
fi

release_npm_version="$(npm --version 2>/dev/null || true)"
if ! release_version_at_least "$release_npm_version" "10.0.0"; then
  printf 'post-merge: npm %s is unsupported; npm >=10.0.0 is required\n' \
    "${release_npm_version:-unknown}" >&2
  exit 1
fi

# npm ci and release validation both depend on the committed manifests. Fail
# here so a partial checkout does not produce a less actionable npm error.
for release_input in package.json package-lock.json; do
  if [[ ! -f "$release_input" ]]; then
    printf 'post-merge: %s is required for release setup but was not found in %s\n' \
      "$release_input" "$release_root" >&2
    exit 1
  fi
done

release_manifest_checker="scripts/check-release-manifests.mjs"
if [[ ! -e "$release_manifest_checker" ]]; then
  printf 'post-merge: %s is required for release setup but was not found; the release checkout is incomplete\n' \
    "$release_manifest_checker" >&2
  exit 1
fi

if [[ ! -f "$release_manifest_checker" || ! -r "$release_manifest_checker" ]]; then
  printf 'post-merge: %s is present but cannot be used; repair the release checkout so the checker is a readable regular file\n' \
    "$release_manifest_checker" >&2
  exit 1
fi

if ! node --check "$release_manifest_checker" >/dev/null 2>&1; then
  printf 'post-merge: %s is present but cannot be executed because it is not valid JavaScript; restore the checker in the release checkout and rerun setup\n' \
    "$release_manifest_checker" >&2
  exit 1
fi

# npm ci will reject a lockfile that does not match package.json. Detect that
# state here so release operators get an actionable error before validation.
node "$release_manifest_checker"

# Release validation must use the least-privileged integration database role.
# Keep the local `npm run validate` fallback available, but fail closed here so
# a post-merge check can never point integration tests at live property data.
node scripts/validate-release-env.mjs
export APPLICATION_DATABASE_URL="${EXTERNAL_DATABASE_URL:-${DATABASE_URL:-}}"
export EXTERNAL_DATABASE_URL="$INTEGRATION_TEST_DATABASE_URL"

# Reconcile dependencies exactly from the committed lockfile. If npm's shared
# cache is incomplete, keep the original failure visible and retry once with an
# isolated cache. Validation must not run unless one install attempt succeeds.
release_recovery_cache=""
release_install_error_log="$(
  mktemp "${TMPDIR:-/tmp}/cowris-post-merge-npm-error.XXXXXX"
)"
trap 'rm -f -- "$release_install_error_log"; if [[ -n "$release_recovery_cache" ]]; then rm -rf -- "$release_recovery_cache"; fi' EXIT
# Use a pipeline, not a process substitution: the shell waits for tee, so the log
# is complete before it is searched. pipefail keeps npm's exit status.
if { npm ci --no-audit --no-fund 2>&1 >&3 | tee "$release_install_error_log" >&2; } 3>&1; then
  :
else
  release_install_status=$?
  if ! grep -Eiq \
    'EINTEGRITY|cache(d)? (package )?data.*corrupt|cache.*(corrupt|incomplete)' \
    "$release_install_error_log"; then
    exit "$release_install_status"
  fi
  release_recovery_cache="$(
    mktemp -d "${TMPDIR:-/tmp}/cowris-post-merge-npm-cache.XXXXXX"
  )"
  printf 'post-merge: dependency installation failed; retrying once with an isolated npm cache\n' >&2
  npm ci --no-audit --no-fund --cache "$release_recovery_cache"
fi

# Catch merged TypeScript, bundling, and integration regressions before workflows restart.
npm run validate:release
