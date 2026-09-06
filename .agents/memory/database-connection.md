---
name: Database connection quirk
description: Development database migration commands may fail even when runtime PG variables are present.
---

Use the external Prisma Postgres database connected through Vercel while retaining Drizzle as the application's ORM. Do not add startup-time DDL or expose database credentials.

**Why:** The original managed PostgreSQL credentials were unusable, and changing database providers does not require a risky Drizzle-to-Prisma rewrite. The external database was verified before its empty schema was initialized.

**How to apply:** Prefer `EXTERNAL_DATABASE_URL`, verify connectivity and existing tables before schema work, and apply schema changes deliberately rather than during application startup.