---
name: Prisma database boundary checks
description: How to verify release-test database isolation when Prisma uses shared credential-routed gateway hosts.
---

Do not test Prisma Postgres isolation by placing integration credentials into the application connection URL and treating a successful connection as access to the application database. Prisma’s shared gateway routes to an upstream project using the credentials, so that connection can return to the integration database.

**Why:** A release check falsely reported that the integration role could access the live database even though the credentials were routed to the isolated test database.

**How to apply:** Verify the live target contains an expected application relation without reading rows, then independently verify that the integration credentials cannot resolve that relation. Keep integration tests restricted to random schemas in the dedicated database.