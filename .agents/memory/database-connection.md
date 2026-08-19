---
name: Database connection quirk
description: Development database migration commands may fail even when runtime PG variables are present.
---

The development PostgreSQL connection can reject the configured `DATABASE_URL` and the runtime `PG*` credentials, including SSL and URI-encoded variants. Do not add startup-time DDL or expose credentials; resolve the managed database connection before applying schema changes.

**Why:** A property classification feature depends on a persisted column, but blindly pushing the schema can leave the app and migration tool out of sync.

**How to apply:** Before schema work, verify the managed database connection and use the supported publish-time migration flow for production.