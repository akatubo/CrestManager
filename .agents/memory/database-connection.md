---
name: Database connection safety
description: Verify the selected PostgreSQL target and use a compatible driver before applying schema changes.
---

Verify that the selected PostgreSQL target is reachable before applying schema changes. Never compensate for connection failures with startup-time DDL or by exposing credentials. Standard external PostgreSQL services require a wire-protocol driver rather than a provider-specific WebSocket adapter.

**Why:** An unverified connection can leave application code and database state out of sync, while an incompatible provider-specific adapter can start successfully but fail on the first query.

**How to apply:** Probe the configured target, confirm the adapter matches the service, apply reviewed idempotent migrations to development, and verify schema plus core workflows. Keep production migration behavior aligned with the selected database service.