import { Pool, type PoolConfig } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";

const databaseUrl = process.env.EXTERNAL_DATABASE_URL || process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    "EXTERNAL_DATABASE_URL or DATABASE_URL must be set.",
  );
}

const parsedDatabaseUrl = new URL(databaseUrl);
const sslMode = parsedDatabaseUrl.searchParams.get("sslmode");
parsedDatabaseUrl.searchParams.delete("sslmode");

const poolConfig: PoolConfig = {
  connectionString: parsedDatabaseUrl.toString(),
  ...(sslMode && sslMode !== "disable"
    ? { ssl: { rejectUnauthorized: true } }
    : {}),
};

export const pool = new Pool(poolConfig);
export const db = drizzle(pool, { schema });