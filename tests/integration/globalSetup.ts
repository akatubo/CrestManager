import { randomBytes } from "node:crypto";
import { Pool, type PoolConfig } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const schemaName = `integration_${randomBytes(12).toString("hex")}`;
const permissionProbeSchemaName = `integration_probe_${randomBytes(12).toString("hex")}`;
const connectionTimeoutMillis = 10_000;

type ReleaseValidationPool = {
  query: <Row = unknown>(text: string) => Promise<{ rows: Row[] }>;
  end: () => Promise<void>;
};

type PoolFactory = (config: PoolConfig) => ReleaseValidationPool;

const createPool: PoolFactory = (config) => new Pool(config);

function scopedUrl(databaseUrl: string) {
  const url = new URL(databaseUrl);
  url.searchParams.set("options", `-c search_path=${schemaName}`);
  return url.toString();
}

export async function verifyReleaseSchemaOwnership(
  pool: ReleaseValidationPool,
  schema: string,
) {
  await pool.query(`CREATE SCHEMA "${schema}"`);
  await pool.query(`DROP SCHEMA "${schema}"`);
}
export async function verifyReleaseDatabaseBoundary(
  integrationDatabaseUrl: string,
  applicationDatabaseUrl: string | undefined,
  poolFactory: PoolFactory = createPool,
) {
  if (!applicationDatabaseUrl) {
    throw new Error(
      "Release validation requires DATABASE_URL so it can verify that the integration role cannot access the application database.",
    );
  }

  const applicationProbe = poolFactory({
    connectionString: applicationDatabaseUrl,
    max: 1,
    connectionTimeoutMillis,
  });
  try {
    // Confirm the target is the application database without reading any
    // property rows. This prevents a missing or unreachable live target from
    // looking like a successful isolation check.
    const applicationTable = await applicationProbe.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.properties')::text AS table_name",
    );
    if (applicationTable.rows[0]?.table_name !== "properties") {
      throw new Error("Application database does not contain public.properties.");
    }
  } catch {
    throw new Error("Release validation could not reach the application database for its permission check.");
  } finally {
    await applicationProbe.end();
  }

  const integrationBoundaryProbe = poolFactory({
    connectionString: integrationDatabaseUrl,
    max: 1,
    connectionTimeoutMillis,
  });
  try {
    let integrationTable;
    try {
      integrationTable = await integrationBoundaryProbe.query<{
        table_name: string | null;
      }>("SELECT to_regclass('public.properties')::text AS table_name");
    } catch {
      throw new Error(
        "Release validation could not verify the integration role's application boundary.",
      );
    }
    if (integrationTable.rows[0]?.table_name !== null) {
      throw new Error(
        "Release validation found public.properties through the integration credentials; use a database with no application tables.",
      );
    }
  } finally {
    await integrationBoundaryProbe.end();
  }
}

export default async function setup() {
  const poolFactory = createPool;
  const integrationDatabaseUrl = process.env.INTEGRATION_TEST_DATABASE_URL;
  const releaseValidation = process.env.RELEASE_VALIDATION === "1";
  const applicationDatabaseUrl =
    process.env.APPLICATION_DATABASE_URL ||
    (releaseValidation
      ? process.env.DATABASE_URL
      : process.env.EXTERNAL_DATABASE_URL || process.env.DATABASE_URL);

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

  const admin = poolFactory({
    connectionString: databaseUrl,
    max: 1,
    connectionTimeoutMillis,
  });
  try {
    await admin.query(`CREATE SCHEMA "${schemaName}"`);
    if (releaseValidation) {
      await verifyReleaseSchemaOwnership(admin, permissionProbeSchemaName);
      await verifyReleaseDatabaseBoundary(
        databaseUrl,
        applicationDatabaseUrl,
        poolFactory,
      );
    }
    const url = scopedUrl(databaseUrl);
    const migrationPool = poolFactory({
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
      const migrations = readdirSync(join(process.cwd(), "migrations"))
        .filter((name) => /^\d{4}_.+\.sql$/.test(name))
        .sort();
      // Twice: every migration promises to be safe to run again.
      for (const file of [...migrations, ...migrations]) {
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
    const cleanup = poolFactory({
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
