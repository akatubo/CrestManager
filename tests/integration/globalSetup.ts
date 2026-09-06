import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const schemaName = `integration_${randomBytes(12).toString("hex")}`;

function scopedUrl(databaseUrl: string) {
  const url = new URL(databaseUrl);
  url.searchParams.set("options", `-c search_path=${schemaName}`);
  return url.toString();
}

export default async function setup() {
  const integrationDatabaseUrl = process.env.INTEGRATION_TEST_DATABASE_URL;
  const releaseValidation = process.env.RELEASE_VALIDATION === "1";

  if (releaseValidation && !integrationDatabaseUrl) {
    throw new Error(
      "Release validation requires INTEGRATION_TEST_DATABASE_URL; refusing to use the application database.",
    );
  }

  // Local development may use the configured database as a convenience. The
  // runner still creates and drops only a random schema, but this fallback is
  // not an acceptable security boundary for release validation.
  const databaseUrl =
    integrationDatabaseUrl ||
    (releaseValidation
      ? undefined
      : process.env.EXTERNAL_DATABASE_URL || process.env.DATABASE_URL);
  if (!databaseUrl) {
    throw new Error(
      "Integration tests require INTEGRATION_TEST_DATABASE_URL, EXTERNAL_DATABASE_URL, or DATABASE_URL.",
    );
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Integration tests cannot run with NODE_ENV=production.");
  }

  const admin = new Pool({ connectionString: databaseUrl });
  try {
    await admin.query(`CREATE SCHEMA "${schemaName}"`);
    const url = scopedUrl(databaseUrl);
    const migrationPool = new Pool({ connectionString: url });
    try {
      // This fixture intentionally models the schema immediately before 0001.
      // Never derive it from today's Drizzle schema: doing so would make
      // migrations appear tested while silently skipping their DDL.
      await migrationPool.query(
        readFileSync(
          join(process.cwd(), "tests", "integration", "fixtures", "legacy-pre-0001.sql"),
          "utf8",
        ),
      );
      for (const file of [
        "0001_lease_lifecycle_expenses_maintenance_extensions.sql",
        "0002_property_staff_assignments.sql",
        "0003_payment_period_uniqueness.sql",
      ]) {
        await migrationPool.query(readFileSync(join(process.cwd(), "migrations", file), "utf8"));
      }
    } finally {
      await migrationPool.end();
    }
  } catch (error) {
    await admin.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => undefined);
    throw new Error("Could not establish isolated integration-test schema.", { cause: error });
  } finally {
    await admin.end();
  }

  process.env.INTEGRATION_TEST_SCHEMA = schemaName;
  process.env.DATABASE_URL = scopedUrl(databaseUrl);
  process.env.EXTERNAL_DATABASE_URL = scopedUrl(databaseUrl);

  return async () => {
    const cleanup = new Pool({ connectionString: databaseUrl });
    try {
      await cleanup.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    } finally {
      await cleanup.end();
    }
  };
}