#!/usr/bin/env bash
set -euo pipefail

# Reconcile dependencies exactly from the committed lockfile.
npm ci --no-audit --no-fund

# Catch merged TypeScript or bundling regressions before workflows restart.
npm run check
npm run build