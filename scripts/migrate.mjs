// Applies migrations/*.sql in order, once each. Every file is idempotent, so a
// database whose earlier migrations were applied by hand is safe to run.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const connection = process.env.EXTERNAL_DATABASE_URL || process.env.DATABASE_URL;
if (!connection) {
  console.error("migrate: EXTERNAL_DATABASE_URL or DATABASE_URL must be set");
  process.exit(1);
}
const url = new URL(connection);
const sslMode = url.searchParams.get("sslmode");
url.searchParams.delete("sslmode");

const directory = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const files = readdirSync(directory).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();

const client = new pg.Client({
  connectionString: url.toString(),
  ...(sslMode && sslMode !== "disable" ? { ssl: { rejectUnauthorized: true } } : {}),
});
await client.connect();
try {
  // One runner at a time, even if two deployments start together.
  await client.query("SELECT pg_advisory_lock(727401)");
  await client.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
  );
  const { rows } = await client.query("SELECT name FROM schema_migrations");
  const applied = new Set(rows.map((row) => row.name));
  for (const name of files) {
    if (applied.has(name)) continue;
    try {
      await client.query(readFileSync(join(directory, name), "utf8"));
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      console.error(`migrate: ${name} failed: ${error.message}`);
      process.exitCode = 1;
      break;
    }
    await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
    console.log(`migrate: applied ${name}`);
  }
  if (!process.exitCode) console.log("migrate: database is up to date");
} finally {
  await client.end();
}
