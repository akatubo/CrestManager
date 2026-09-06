#!/usr/bin/env bash
set -euo pipefail

# Reconcile dependencies exactly from the committed lockfile.
npm ci --no-audit --no-fund

# Catch merged TypeScript, bundling, and integration regressions before workflows restart.
npm run validate