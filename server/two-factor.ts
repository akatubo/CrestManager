import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "crypto";
import { and, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "./db.js";
import { twoFactor } from "../shared/schema.js";

/**
 * Two-step sign-in with an authenticator app (RFC 6238: SHA-1, 6 digits, 30
 * seconds, which is what every such app supports).
 */
const STEP_SECONDS = 30;
const RECOVERY_CODES = 8;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(bytes: Buffer): string {
  const bits = Array.from(bytes, (byte) => byte.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{1,5}/g) ?? []).map((part) => ALPHABET[parseInt(part.padEnd(5, "0"), 2)]).join("");
}

// The shared secret is kept encrypted, so a copy of the database alone can't make codes.
function sealingKey(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET must be set");
  return Buffer.from(hkdfSync("sha256", secret, "", "crestmanager-two-factor", 32));
}
function seal(secret: Buffer): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", sealingKey(), iv);
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}
function unseal(sealed: string): Buffer {
  const bytes = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", sealingKey(), bytes.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
}

export const stepAt = (time = Date.now()) => Math.floor(time / 1000 / STEP_SECONDS);
export function codeFor(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", secret).update(counter).digest(), offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** The step a code belongs to. One either side is allowed, for phones whose clock is slightly off. */
function matchingStep(secret: Buffer, code: string): number | undefined {
  const now = stepAt();
  return [now, now - 1, now + 1].find((step) => timingSafeEqual(Buffer.from(codeFor(secret, step)), Buffer.from(code)));
}

const hashRecovery = (code: string) => createHash("sha256").update(code).digest("hex");
const tidy = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function twoFactorState(userId: string) {
  const [row] = await db.select().from(twoFactor).where(and(eq(twoFactor.userId, userId), isNotNull(twoFactor.confirmedAt)));
  return { on: !!row, recoveryCodesLeft: row?.recoveryCodes.length ?? 0 };
}

/** Starts again each time, until a code proves the app has the key. Undefined if it is already on. */
export async function beginTwoFactor(userId: string, email: string) {
  const secret = randomBytes(20);
  const [row] = await db.insert(twoFactor).values({ userId, secret: seal(secret) })
    .onConflictDoUpdate({ target: twoFactor.userId, set: { secret: seal(secret), lastStep: 0, recoveryCodes: [] }, setWhere: isNull(twoFactor.confirmedAt) }).returning();
  if (!row) return undefined;
  const key = base32(secret);
  return { key, link: `otpauth://totp/CrestManager:${encodeURIComponent(email)}?secret=${key}&issuer=CrestManager` };
}

/** The recovery codes, shown once. Undefined if the code is wrong or there is nothing to confirm. */
export async function confirmTwoFactor(userId: string, code: string): Promise<string[] | undefined> {
  const [row] = await db.select().from(twoFactor).where(and(eq(twoFactor.userId, userId), isNull(twoFactor.confirmedAt)));
  const step = row && /^\d{6}$/.test(tidy(code)) ? matchingStep(unseal(row.secret), tidy(code)) : undefined;
  if (!row || step === undefined) return undefined;
  const codes = Array.from({ length: RECOVERY_CODES }, () => randomBytes(5).toString("hex"));
  const [done] = await db.update(twoFactor).set({ confirmedAt: new Date(), lastStep: step, recoveryCodes: codes.map(hashRecovery) })
    .where(and(eq(twoFactor.userId, userId), isNull(twoFactor.confirmedAt), eq(twoFactor.secret, row.secret))).returning();
  return done && codes.map((item) => `${item.slice(0, 5)}-${item.slice(5)}`);
}

/** Whether this code is good right now. Each one works once, even if it is sent twice at the same moment. */
export async function spendTwoFactorCode(userId: string, given: string): Promise<boolean> {
  const code = tidy(given), mine = and(eq(twoFactor.userId, userId), isNotNull(twoFactor.confirmedAt));
  if (/^\d{6}$/.test(code)) {
    const [row] = await db.select().from(twoFactor).where(mine);
    const step = row && matchingStep(unseal(row.secret), code);
    if (step === undefined) return false;
    return (await db.update(twoFactor).set({ lastStep: step }).where(and(mine, lt(twoFactor.lastStep, step))).returning()).length > 0;
  }
  const hashed = hashRecovery(code);
  return (await db.update(twoFactor).set({ recoveryCodes: sql`${twoFactor.recoveryCodes} - ${hashed}::text` })
    .where(and(mine, sql`jsonb_exists(${twoFactor.recoveryCodes}, ${hashed}::text)`)).returning()).length > 0;
}

export const endTwoFactor = (userId: string) => db.delete(twoFactor).where(eq(twoFactor.userId, userId));
