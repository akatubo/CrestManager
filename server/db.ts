import { Pool, type PoolConfig } from "pg";
import { DrizzleQueryError } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../shared/schema.js";

const databaseUrl = process.env.EXTERNAL_DATABASE_URL || process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    "EXTERNAL_DATABASE_URL or DATABASE_URL must be set.",
  );
}

const parsedDatabaseUrl = new URL(databaseUrl);
const sslMode = parsedDatabaseUrl.searchParams.get("sslmode");
parsedDatabaseUrl.searchParams.delete("sslmode");
const testSchema = process.env.INTEGRATION_TEST_SCHEMA;

if (testSchema && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(testSchema)) {
  throw new Error("INTEGRATION_TEST_SCHEMA must be a simple PostgreSQL identifier.");
}

const poolConfig: PoolConfig = {
  connectionString: parsedDatabaseUrl.toString(),
  ...(sslMode && sslMode !== "disable"
    ? { ssl: { rejectUnauthorized: true } }
    : {}),
  // The integration runner sets this only after creating a random schema.  Using
  // PostgreSQL's connection option makes every pooled connection (including
  // transaction connections) stay inside that schema.
  ...(testSchema ? { options: `-c search_path=${testSchema}` } : {}),
};

export const pool = new Pool(poolConfig);
// Required by pg: without a listener, an error on an idle client (e.g. a
// pooled/serverless connection dropped server-side) throws an uncaught
// exception that crashes the whole process instead of just failing a query.
pool.on("error", (err) => {
  console.error("Unexpected error on idle Postgres client", err);
});
export const db = drizzle(pool, { schema });

/**
 * The PostgreSQL error behind a failure. Drizzle wraps it in an error whose
 * message includes the query's values (which can be personal data or password
 * hashes), so use this for checks and for logging.
 */
export function databaseError(error: unknown): { code?: string; constraint?: string; message: string } | undefined {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof Error && "code" in cause
    ? (cause as Error & { code?: string; constraint?: string })
    : undefined;
}
