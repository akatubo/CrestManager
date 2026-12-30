import { createHash } from "crypto";
import type { Response } from "express";
import { pool } from "./db.js";

export interface Limit {
  /** What is being limited, e.g. "login". */
  scope: string;
  /** Who is being limited. Stored hashed. */
  subject: string;
  max: number;
  windowSeconds: number;
}

const keyFor = (limit: Pick<Limit, "scope" | "subject">) =>
  `${limit.scope}:${createHash("sha256").update(limit.subject).digest("hex")}`;

/**
 * Count an attempt; returns seconds to wait when over the limit, otherwise 0.
 * Counters live in Postgres because serverless instances share no memory, and
 * the upsert is atomic so parallel requests cannot slip past the limit.
 */
async function hit(limit: Limit): Promise<number> {
  const { rows } = await pool.query<{ count: number; wait: string }>(
    `INSERT INTO auth_throttle AS t (key, count, reset_at)
     VALUES ($1, 1, NOW() + make_interval(secs => $2))
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN t.reset_at <= NOW() THEN 1 ELSE t.count + 1 END,
       reset_at = CASE WHEN t.reset_at <= NOW() THEN EXCLUDED.reset_at ELSE t.reset_at END
     RETURNING count, CEIL(EXTRACT(EPOCH FROM (reset_at - NOW()))) AS wait`,
    [keyFor(limit), limit.windowSeconds],
  );
  if (Math.random() < 0.01) {
    await pool.query("DELETE FROM auth_throttle WHERE reset_at < NOW()");
  }
  return rows[0].count > limit.max ? Math.max(1, Number(rows[0].wait)) : 0;
}

/** True when allowed. Otherwise answers 429 itself and returns false. */
export async function allowAttempt(res: Response, ...limits: Limit[]): Promise<boolean> {
  const waits = await Promise.all(limits.map(hit));
  const wait = Math.max(0, ...waits);
  if (wait === 0) return true;
  const minutes = Math.ceil(wait / 60);
  res
    .status(429)
    .set("Retry-After", String(wait))
    .json({ error: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` });
  return false;
}

/** Silent variant, for endpoints that must not reveal that a limit was reached. */
export async function withinLimit(limit: Limit): Promise<boolean> {
  return (await hit(limit)) === 0;
}

export async function clearAttempts(scope: string, subject: string): Promise<void> {
  await pool.query("DELETE FROM auth_throttle WHERE key = $1", [keyFor({ scope, subject })]);
}
