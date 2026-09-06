import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const schemaName = `integration_${randomBytes(12).toString("hex")}`;
const permissionProbeSchemaName = `integration_probe_${randomBytes(12).toString("hex")}`;
const connectionTimeoutMillis = 10_000;

function scopedUrl(databaseUrl: string) {
  const url = new URL(databaseUrl);
  url.searchParams.set("options", `-c search_path=${schemaName}`);
  return url.toString();
}

function integrationRoleTargetUrl(applicationDatabaseUrl: string, integrationDatabaseUrl: string) {
  const applicationUrl = new URL(applicationDatabaseUrl);
  const integrationUrl = new URL(integrationDatabaseUrl);
  applicationUrl.username = integrationUrl.username;
  applicationUrl.password = integrationUrl.password;
  return applicationUrl.toString();
}

async function verifyReleaseDatabaseBoundary(
  integrationDatabaseUrl: string,
  applicationDatabaseUrl: string | undefined,
) {
  if (!applicationDatabaseUrl) {
    throw new Error(
      "Release validation requires DATABASE_URL so it can verify that the integration role cannot access the application database.",
    );
  }

  const applicationProbe = new Pool({
    connectionString: applicationDatabaseUrl,
    max: 1,
    connectionTimeoutMillis,
  });
  try {
    // Confirm the target is the application database without selecting any
    // property data. This prevents an unreachable target from looking like a
    // successful permission denial.
    await applicationProbe.query("SELECT 1");
  } catch {
    throw new Error("Release validation could not reach the application database for its permission check.");
  } finally {
    await applicationProbe.end();
  }

  const integrationRoleApplicationTarget = new Pool({
    connectionString: integrationRoleTargetUrl(applicationDatabaseUrl, integrationDatabaseUrl),
    max: 1,
    connectionTimeoutMillis,
  });
  let connectedToApplication = false;
  try {
    const client = await integrationRoleApplicationTarget.connect();
    connectedToApplication = true;
    client.release();
  } catch {
    // A connection failure is the required least-privilege result. Since the
    // same role already created its dedicated schema, this is not an
    // authentication check accidentally passing for the wrong credentials.
  }
  finally {
    await integrationRoleApplicationTarget.end();
  }
  if (connectedToApplication) {
    throw new Error(
      "Release validation found that the integration role can connect to the application database; revoke its CONNECT and application-schema privileges.",
    );
  }
}

export default async function setup() {
  const integrationDatabaseUrl = process.env.INTEGRATION_TEST_DATABASE_URL;
  const releaseValidation = process.env.RELEASE_VALIDATION === "1";
  const applicationDatabaseUrl = process.env.DATABASE_URL;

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

  const admin = new Pool({
    connectionString: databaseUrl,
    max: 1,
    connectionTimeoutMillis,
  });
  try {
    await admin.query(`CREATE SCHEMA "${schemaName}"`);
    if (releaseValidation) {
      await admin.query(`CREATE SCHEMA "${permissionProbeSchemaName}"`);
      await admin.query(`DROP SCHEMA "${permissionProbeSchemaName}"`);
      await verifyReleaseDatabaseBoundary(databaseUrl, applicationDatabaseUrl);
    }
    const url = scopedUrl(databaseUrl);
    const migrationPool = new Pool({
      connectionString: url,
      max: 1,
      connectionTimeoutMillis,
    });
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
    if (error instanceof Error && error.message.startsWith("Release validation")) {
      throw error;
    }
    throw new Error("Could not establish isolated integration-test schema.");
  } finally {
    await admin.end();
  }

  process.env.INTEGRATION_TEST_SCHEMA = schemaName;
  process.env.DATABASE_URL = scopedUrl(databaseUrl);
  process.env.EXTERNAL_DATABASE_URL = scopedUrl(databaseUrl);

  return async () => {
    const cleanup = new Pool({
      connectionString: databaseUrl,
      max: 1,
      connectionTimeoutMillis,
    });
    try {
      await cleanup.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    } finally {
      await cleanup.end();
    }
  };
}