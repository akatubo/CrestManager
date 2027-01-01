import { createHmac, timingSafeEqual } from "crypto";
import { appBaseUrl } from "./email.js";
import type { CheckResult } from "../shared/application.js";

/**
 * Identity checks by Didit (docs.didit.me). Nothing outside this file knows
 * which service is used, so another one can take its place.
 */
const BASE = "https://verification.didit.me/v3/session/";
const TIMEOUT_MS = 10_000;
const settings = () => ({ key: process.env.DIDIT_API_KEY?.trim(), workflow: process.env.DIDIT_WORKFLOW_ID?.trim(), secret: process.env.DIDIT_WEBHOOK_SECRET?.trim() });

/** Without these, IDs are uploaded to CrestManager and checked by a person. */
export const isIdentityServiceOn = () => { const { key, workflow } = settings(); return !!key && !!workflow; };

async function call(method: string, path: string, body?: unknown) {
  return fetch(BASE + path, {
    method, signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "x-api-key": settings().key ?? "", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function refused(response: Response, doing: string): Promise<never> {
  // Didit's answer can repeat personal details, so only its status is kept.
  throw new Error(`Didit couldn't ${doing} (${response.status})`);
}

/**
 * Starts a check, or carries on with one the same person hasn't finished.
 * Only our own reference is sent: no name, email or address.
 */
export async function startIdentityCheck(reference: string): Promise<{ sessionId: string; url: string; status: string }> {
  const base = appBaseUrl();
  const response = await call("POST", "", { workflow_id: settings().workflow, vendor_data: reference, ...(base ? { callback: `${base}/apply` } : {}) });
  if (!response.ok) return refused(response, "start a check");
  const { session_id: sessionId, url, status } = await response.json() as Record<string, unknown>;
  if (typeof sessionId !== "string" || typeof url !== "string" || !url.startsWith("https://")) throw new Error("Didit's answer wasn't understood");
  return { sessionId, url, status: typeof status === "string" ? status : "Not Started" };
}

export type IdentityOutcome = { status: string; reference: string | null; result: CheckResult | null; details: Record<string, unknown> };
const RESULTS: Record<string, CheckResult> = { Approved: "passed", Declined: "failed", "In Review": "review" };
/** The person has to start again. */
export const STOPPED = ["Expired", "Abandoned", "Kyc Expired"];

/** What Didit found. Document numbers and pictures stay with Didit. */
export async function readIdentityCheck(sessionId: string): Promise<IdentityOutcome> {
  const response = await call("GET", `${encodeURIComponent(sessionId)}/decision/`);
  if (!response.ok) return refused(response, "give a result");
  const answer = await response.json() as any;
  const status = String(answer.status ?? ""), id = answer.id_verifications?.[0], face = answer.face_matches?.[0], live = answer.liveness_checks?.[0];
  const words = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 200) : undefined);
  const warnings = [answer.id_verifications, answer.face_matches, answer.liveness_checks].flatMap((list) => list ?? []).flatMap((item: any) => item?.warnings ?? [])
    .filter((item: any) => item?.log_type !== "information").map((item: any) => words(item?.risk)).filter(Boolean).slice(0, 10);
  return {
    status, reference: words(answer.vendor_data) ?? null, result: RESULTS[status] ?? null,
    details: {
      name: words(id?.full_name) ?? words([id?.first_name, id?.last_name].filter(Boolean).join(" ")), dateOfBirth: words(id?.date_of_birth), document: words(id?.document_type), country: words(id?.issuing_state), expires: words(id?.expiration_date),
      faceMatch: typeof face?.score === "number" ? Math.round(face.score) : undefined, live: words(live?.status), warnings,
    },
  };
}

/** Removes what Didit holds. Safe to ask for twice. */
export async function deleteIdentityCheck(sessionId: string): Promise<void> {
  const response = await call("DELETE", `${encodeURIComponent(sessionId)}/delete/`);
  if (!response.ok && response.status !== 404) await refused(response, "delete a check");
}

const sorted = (value: any): any => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value;

/** Whether a message really came from Didit, and recently. The result is always asked for again rather than read from it. */
export function isFromDidit(raw: Buffer | undefined, header: (name: string) => string | undefined, now = Date.now()): boolean {
  const { secret } = settings(), sent = Number(header("x-timestamp"));
  if (!secret || !raw || !Number.isFinite(sent) || Math.abs(now / 1000 - sent) > 300) return false;
  let body: unknown;
  try { body = JSON.parse(raw.toString("utf8")); } catch { return false; }
  const sign = (content: string | Buffer) => createHmac("sha256", secret).update(content).digest("hex");
  const matches = (wanted: string, ...names: string[]) => names.some((name) => {
    const given = Buffer.from(header(name) ?? ""), right = Buffer.from(wanted);
    return given.length === right.length && timingSafeEqual(given, right);
  });
  // "-Previous" is sent for a day after the secret is changed.
  return matches(sign(JSON.stringify(sorted(body))), "x-signature-v2", "x-signature-v2-previous") || matches(sign(raw), "x-signature", "x-signature-previous");
}
