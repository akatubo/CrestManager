import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "crypto";
import { and, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { hashPassword } from "./auth.js";
import { db, databaseError } from "./db.js";
import { deleteIdentityCheck, isIdentityServiceOn, readIdentityCheck, startIdentityCheck, STOPPED, type IdentityOutcome } from "./didit.js";
import { appBaseUrl, sendApplicantEmail } from "./email.js";
import { FinanceError, fixLeaseTerms, rentTerms } from "./finance.js";
import { storage } from "./storage.js";
import { manages, managedBy, staff, staffId } from "./team-context.js";
import { applicationChecks, applicationFiles, insertLeaseSchema, notifications, properties, tenantApplications, units, users, type Property, type Unit, type User } from "../shared/schema.js";
import {
  CHECKS, CONSENT_VERSION, hasGuarantor, ID_FILES, isOpen, KEEP_DAYS, LINK_DAYS, MAX_CORRECTIONS, MAX_FILES, MAX_ID_TRIES, neededChecks, OPEN_STATUSES, unfinished,
  type Answers, type CheckKind, type CheckResult, type FileKind,
} from "../shared/application.js";
import { placeOf, unitName } from "../shared/places.js";

const DAY_MS = 86_400_000;
type Row = typeof tenantApplications.$inferSelect;
type Placed = { application: Row; property: Property; unit: Unit };
const applied = { application: tenantApplications, property: properties, unit: units };
const placed = () => db.select(applied).from(tenantApplications).innerJoin(properties, eq(properties.id, tenantApplications.propertyId)).innerJoin(units, eq(units.id, tenantApplications.unitId));
const gone = () => new FinanceError(404, "Not found");
const linkEnd = () => new Date(Date.now() + LINK_DAYS * DAY_MS);
const open = inArray(tenantApplications.status, [...OPEN_STATUSES]);
const where = ({ property, unit }: Pick<Placed, "property" | "unit">) => `${unitName(unit.unitNumber)}, ${property.name}`;
/** The company looks after the checks. A landlord does only where there is no company. */
const keeperOf = (property: Property) => property.managerId ?? property.ownerId;
const companyOf = async (property: Property) => (await storage.getUser(keeperOf(property)))?.name ?? "Your property manager";

async function tell(at: Placed, title: string, message: string, related: string | null = at.application.id) {
  const userId = keeperOf(at.property);
  // The owner is always told, since only they can decide.
  await storage.createNotification({ userId, type: "application", title, message, relatedId: related, isRead: false }, at.property.managerId ? { propertyId: at.property.id, also: userId } : undefined);
}

// ------------------------------------------------------------
// The link
// ------------------------------------------------------------

// Worked out from the application each time, so the same link can be sent again and a copy of the database can't open anyone's form.
function signature({ id, linkVersion }: Pick<Row, "id" | "linkVersion">): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET must be set");
  const key = Buffer.from(hkdfSync("sha256", secret, "", "crestmanager-application-link", 32));
  return createHmac("sha256", key).update(`${id}:${linkVersion}`).digest("base64url");
}
export const tokenFor = (application: Pick<Row, "id" | "linkVersion">) => `${application.id}.${signature(application)}`;
/** After the #, so it never reaches server logs or other sites. */
const linkFor = (application: Row) => { const base = appBaseUrl(); return base ? `${base}/apply#token=${tokenFor(application)}` : null; };

export async function byToken(token: string | undefined): Promise<Placed> {
  const bad = new FinanceError(404, "This link doesn't work. Ask your property manager to send it again.");
  const [id, given = ""] = (token ?? "").split(".");
  if (!id || id.length > 64) throw bad;
  const [at] = await placed().where(eq(tenantApplications.id, id));
  if (!at) throw bad;
  const right = Buffer.from(signature(at.application)), sent = Buffer.from(given);
  if (right.length !== sent.length || !timingSafeEqual(right, sent)) throw bad;
  return at.application.status !== "submitted" && isOpen(at.application.status) && at.application.linkExpiresAt.getTime() < Date.now() ? { ...at, application: { ...at.application, status: "expired" } } : at;
}

// ------------------------------------------------------------
// Holding the unit
// ------------------------------------------------------------

const holding = () => and(open, or(eq(tenantApplications.status, "submitted"), sql`${tenantApplications.linkExpiresAt} > NOW()`));
export async function heldUnits(propertyId: string): Promise<Set<string>> {
  const rows = await db.select({ id: tenantApplications.unitId }).from(tenantApplications).where(and(eq(tenantApplications.propertyId, propertyId), holding()));
  return new Set(rows.map((row) => row.id));
}
export const HELD = "Someone is being checked for this unit. Finish or cancel their application first.";
export async function isHeld(unitId: string): Promise<boolean> {
  return (await db.select({ id: tenantApplications.id }).from(tenantApplications).where(and(eq(tenantApplications.unitId, unitId), holding())).limit(1)).length > 0;
}
export async function requireNotHeld(unitId: string) { if (await isHeld(unitId)) throw new FinanceError(409, HELD); }

const expired = { status: "expired" as const, closedAt: sql`NOW()` as any };
const overdue = () => and(inArray(tenantApplications.status, ["invited", "changes"]), lt(tenantApplications.linkExpiresAt, sql`NOW()`));
/** Two people could try for the last free unit at once. The database lets one in. */
async function takingUnit<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    if (databaseError(error)?.code === "23505") throw new FinanceError(409, "Someone else is already being checked for this unit. Finish or cancel their application first.");
    throw error;
  }
}
function requireFree(unit: Unit) {
  if (unit.rentalType !== "tenancy") throw new FinanceError(409, "This unit is set up for shortlets or hotel stays. Change how it is let first.");
  if (unit.status !== "vacant" || unit.currentTenantId) throw new FinanceError(409, "This unit is no longer empty");
}

// ------------------------------------------------------------
// The company's side
// ------------------------------------------------------------

const keeps = (user: User, property: Property) => user.role === "property_manager" ? manages(user.id, property) : !property.managerId && property.ownerId === user.id;
async function forUser(user: User, id: string): Promise<Placed> {
  const [at] = await placed().where(eq(tenantApplications.id, id));
  if (!at || !at.application.email || !keeps(user, at.property)) throw gone();
  return at;
}
async function change(at: Placed, from: Row["status"][], values: Record<string, unknown>, message = "This application has changed since you opened it. Refresh the page."): Promise<Placed> {
  const [application] = await db.update(tenantApplications).set(values as any).where(and(eq(tenantApplications.id, at.application.id), inArray(tenantApplications.status, from))).returning();
  if (!application) throw new FinanceError(409, message);
  return { ...at, application };
}

export type Invite = { name: string; email: string; phone?: string | null; unitId: string; leaseStart: string; leaseEnd?: string | null; rentAmount: string; depositAmount?: string | null; rentFrequency: string; instalments?: unknown };
async function sendLink(at: Placed, kind: "invited" | "more" | "reminder") {
  const link = linkFor(at.application), { application } = at, company = await companyOf(at.property);
  const until = application.linkExpiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
  const opening = { invited: `${company} would like to rent you ${where(at)}. Before they can, they need to check your identity and where you work.`, more: `${company} looked at your application for ${where(at)} and needs something changed:\n\n${application.requestNote ?? ""}`, reminder: `Your application for ${where(at)} isn't finished yet. What you saved is still there.` }[kind];
  const { sent } = link ? await sendApplicantEmail({
    to: application.email, name: application.name,
    subject: { invited: `Your application for ${at.property.name}`, more: "Your application needs a change", reminder: "Finish your application" }[kind],
    lines: [opening, "", "Open your form here:", "", link, "", `The link works until ${until}. You can stop and come back to it. Don't share it: it opens your details.`, "", "You won't be asked for money, a password or a bank PIN. If you didn't expect this, ignore this email."],
  }) : { sent: false };
  // Only shown when the email didn't go, so they can pass it on another way.
  return { emailed: sent, link: sent ? undefined : link };
}

export async function invite(user: User, input: Invite) {
  const unit = await storage.getUnit(input.unitId), property = unit && await storage.getProperty(unit.propertyId);
  if (!unit || !property || !keeps(user, property)) throw gone();
  requireFree(unit);
  if (await storage.getUserByEmail(input.email)) throw new FinanceError(409, "That email already has a CrestManager account. If they're already your tenant, give them a unit from their page. If not, ask them for another email.");
  const startDate = new Date(`${input.leaseStart}T00:00:00Z`), endDate = input.leaseEnd ? new Date(`${input.leaseEnd}T00:00:00Z`) : null;
  if (endDate && endDate < startDate) throw new FinanceError(400, "The lease must end after it starts");
  const amounts = insertLeaseSchema.pick({ rentAmount: true, depositAmount: true }).parse({ rentAmount: input.rentAmount, depositAmount: input.depositAmount });
  const rent = rentTerms(input, { startDate, endDate, rentAmount: amounts.rentAmount });
  await expireOverdue(unit.id);
  const [application] = await takingUnit(() => db.insert(tenantApplications).values({
    propertyId: property.id, unitId: unit.id, name: input.name, email: input.email.toLowerCase(), phone: input.phone || null, startDate: input.leaseStart, endDate: input.leaseEnd || null,
    rentAmount: rent.rentAmount, rentFrequency: rent.rentFrequency, instalments: rent.instalments, depositAmount: amounts.depositAmount ?? null, linkExpiresAt: linkEnd(), invitedBy: staffId() ?? user.id,
  }).returning());
  return { id: application.id, propertyId: property.id, name: application.name, email: application.email, ...await sendLink({ application, property, unit }, "invited") };
}

/** Sends the same link again, with a fresh week to use it. An expired application opens again if its unit is still empty. */
export async function sendAgain(user: User, id: string) {
  const at = await forUser(user, id), { status, submittedAt } = at.application;
  if (status !== "invited" && status !== "changes" && status !== "expired") throw new FinanceError(409, "There's nothing for them to fill in at the moment");
  if (status === "expired") { requireFree(at.unit); await expireOverdue(at.unit.id); }
  const next = await takingUnit(() => change(at, [status], { status: status === "expired" ? (submittedAt ? "changes" : "invited") : status, linkExpiresAt: linkEnd(), remindedAt: null, closedAt: null }));
  return { id, ...await sendLink(next, next.application.status === "changes" && next.application.requestNote ? "more" : "invited") };
}

const currentChecks = (applicationId: string) => db.select().from(applicationChecks).where(and(eq(applicationChecks.applicationId, applicationId), isNull(applicationChecks.replacedAt))).orderBy(desc(applicationChecks.id));
type Check = typeof applicationChecks.$inferSelect;
const latest = (checks: Check[]) => Object.fromEntries([...checks].reverse().map((check) => [check.kind, check])) as Partial<Record<CheckKind, Check>>;
const fileList = (applicationId: string) => db.select({ id: applicationFiles.id, kind: applicationFiles.kind, contentType: applicationFiles.contentType, size: applicationFiles.size }).from(applicationFiles).where(eq(applicationFiles.applicationId, applicationId)).orderBy(applicationFiles.createdAt);

const summary = ({ application: row, property, unit }: Placed, checks: Check[]) => ({
  id: row.id, status: row.status !== "submitted" && isOpen(row.status) && row.linkExpiresAt.getTime() < Date.now() ? "expired" as const : row.status,
  name: row.name, email: row.email, phone: row.phone, propertyId: property.id, propertyName: property.name, unitId: unit.id, unitNumber: unit.unitNumber,
  startDate: row.startDate, endDate: row.endDate, rentAmount: row.rentAmount, rentFrequency: row.rentFrequency, depositAmount: row.depositAmount,
  createdAt: row.createdAt, started: !!row.consentAt, submittedAt: row.submittedAt, decidedAt: row.decidedAt, linkExpiresAt: row.linkExpiresAt, tenantId: row.tenantId, reviewRequestedAt: row.reviewRequestedAt,
  checks: neededChecks(row.details, row.rentFrequency).map((kind) => ({ kind, result: latest(checks)[kind]?.result ?? null })),
});
export async function list(user: User) {
  const mine = user.role === "property_manager" ? managedBy(user.id) : and(eq(properties.ownerId, user.id), isNull(properties.managerId));
  const rows = await placed().where(and(mine, ne(tenantApplications.email, ""))).orderBy(desc(tenantApplications.createdAt));
  const checks = rows.length ? await db.select().from(applicationChecks).where(and(inArray(applicationChecks.applicationId, rows.map((row) => row.application.id)), isNull(applicationChecks.replacedAt))).orderBy(desc(applicationChecks.id)) : [];
  return rows.map((row) => summary(row, checks.filter((check) => check.applicationId === row.application.id)));
}

export async function details(user: User, id: string) {
  let at = await forUser(user, id);
  // Someone may have settled a doubtful check on Didit's own site since.
  if (at.application.status === "submitted" && at.application.identityStatus === "In Review") at = await sync(at).catch(() => at);
  const { application } = at, [checks, files] = await Promise.all([currentChecks(id), fileList(id)]), byName = new Map<string, string>();
  for (const userId of Array.from(new Set([...checks.map((check) => check.checkedBy), application.decidedBy]))) if (userId) byName.set(userId, (await storage.getUser(userId))?.name ?? "Someone who has left");
  const now = latest(checks), owner = !staff();
  return {
    ...summary(at, checks), answers: application.details, consentAt: application.consentAt, requestNote: application.requestNote, correctionsLeft: MAX_CORRECTIONS - application.corrections,
    // Staff can see that an ID passed, not the ID.
    files: files.filter((file) => owner || !ID_FILES.includes(file.kind)),
    found: Object.values(now).map((check) => ({ kind: check!.kind, result: check!.result, details: owner || check!.kind !== "identity" ? check!.details : {}, note: owner || check!.kind !== "identity" ? check!.note : null, by: check!.checkedBy ? byName.get(check!.checkedBy) : null, at: check!.createdAt })),
    identity: { service: application.identitySessions.length > 0 || isIdentityServiceOn(), status: application.identityStatus },
    decidedBy: application.decidedBy ? byName.get(application.decidedBy) : null, decisionReason: owner ? application.decisionReason : null, overrideReason: owner ? application.overrideReason : null, reviewMessage: owner ? application.reviewMessage : null,
    deletedOn: !isOpen(application.status) && application.status !== "approved" && application.closedAt ? new Date(application.closedAt.getTime() + KEEP_DAYS * DAY_MS) : null,
  };
}

export async function file(user: User, id: string, fileId: string) {
  await forUser(user, id);
  const [found] = await db.select().from(applicationFiles).where(and(eq(applicationFiles.id, fileId), eq(applicationFiles.applicationId, id)));
  if (!found || (staff() && ID_FILES.includes(found.kind))) throw gone();
  return found;
}

export async function recordCheck(user: User, id: string, input: { kind: CheckKind; passed: boolean; note?: string; details: Record<string, unknown> }) {
  const at = await forUser(user, id);
  if (input.kind === "identity" && staff()) throw new FinanceError(403, "Only the company's main account can check identity documents");
  if (at.application.status !== "submitted") throw new FinanceError(409, "They haven't sent their application yet");
  const calls = input.kind === "guarantor" || (input.kind === "work" && at.application.details.work?.kind === "employed");
  if (calls && !input.details.spokeTo) throw new FinanceError(400, "Say who you spoke to, and where you found their contact details");
  if (input.kind === "work" && !calls && !input.details.spokeTo && !input.note) throw new FinanceError(400, "Say what you looked at");
  if (!input.passed && !input.note) throw new FinanceError(400, "Say what was wrong");
  await db.insert(applicationChecks).values({ applicationId: id, kind: input.kind, result: input.passed ? "passed" : "failed", note: input.note || null, details: input.details, checkedBy: staffId() ?? user.id });
  const needed = neededChecks(at.application.details, at.application.rentFrequency), done = latest(await currentChecks(id));
  // Staff may have just finished the last one.
  if (staff() && needed.every((kind) => done[kind])) await tell(at, "An applicant is ready for your decision", `${at.application.name}, ${where(at)}`);
  return { id, status: at.application.status };
}

const replaceChecks = (applicationId: string, kinds: CheckKind[]) => kinds.length ? db.update(applicationChecks).set({ replacedAt: new Date() }).where(and(eq(applicationChecks.applicationId, applicationId), inArray(applicationChecks.kind, kinds), isNull(applicationChecks.replacedAt))) : undefined;

export async function askForMore(user: User, id: string, parts: CheckKind[], note: string) {
  const at = await forUser(user, id);
  if (at.application.corrections >= MAX_CORRECTIONS) throw new FinanceError(409, "They've already been asked twice. Approve or turn down this application.");
  const again = parts.includes("identity");
  const next = await change(at, ["submitted"], { status: "changes", requestNote: note, corrections: at.application.corrections + 1, linkExpiresAt: linkEnd(), remindedAt: null, ...(again ? { identityStatus: null } : {}) });
  await replaceChecks(id, parts);
  if (again) await db.delete(applicationFiles).where(and(eq(applicationFiles.applicationId, id), inArray(applicationFiles.kind, ID_FILES)));
  return { id, status: next.application.status, ...await sendLink(next, "more") };
}

export async function reject(user: User, id: string, reason: string) {
  const at = await forUser(user, id), now = new Date();
  const next = await change(at, ["submitted"], { status: "rejected", decisionReason: reason, decidedBy: user.id, decidedAt: now, closedAt: now });
  const link = linkFor(next.application), company = await companyOf(at.property);
  // The reason stays private. They're told how to ask about it.
  const { sent } = await sendApplicantEmail({
    to: next.application.email, name: next.application.name, subject: "About your application",
    lines: [`Thank you for applying for ${where(at)}. ${company} has decided not to go ahead with your application.`, "", ...(link && !next.application.reviewRequestedAt ? ["If you think something was missed, you can ask them to look again, once:", "", link, ""] : []), `Your details and documents will be deleted within ${KEEP_DAYS} days.`],
  });
  return { id, status: next.application.status, emailed: sent };
}

/** Looks at a turned-down application again. The unit must still be free. */
export async function reopen(user: User, id: string) {
  const at = await forUser(user, id);
  requireFree(at.unit);
  await expireOverdue(at.unit.id);
  const next = await takingUnit(() => change(at, ["rejected"], { status: "submitted", decisionReason: null, decidedBy: null, decidedAt: null, closedAt: null, corrections: Math.min(at.application.corrections, MAX_CORRECTIONS - 1) }, "Only an application you turned down can be opened again"));
  return { id, status: next.application.status };
}

export async function cancel(user: User, id: string) {
  const at = await forUser(user, id);
  const next = await change(at, [...OPEN_STATUSES, "expired"], { status: "cancelled", closedAt: new Date() }, "This application is already closed");
  const { sent } = await sendApplicantEmail({ to: at.application.email, name: at.application.name, subject: "Your application has been closed", lines: [`${await companyOf(at.property)} has closed your application for ${where(at)}, so your link no longer works.`, "", `Anything you sent will be deleted within ${KEEP_DAYS} days.`] });
  return { id, status: next.application.status, emailed: sent };
}

/** The only way a tenant's account is made: their account, lease and rent start together, or not at all. */
export async function approve(user: User, id: string, override?: string) {
  const at = await forUser(user, id), { application, property, unit } = at;
  if (application.status !== "submitted") throw new FinanceError(409, "This application isn't waiting for a decision");
  const done = latest(await currentChecks(id)), missing = neededChecks(application.details, application.rentFrequency).filter((kind) => done[kind]?.result !== "passed");
  if (missing.length && (override?.length ?? 0) < 10) throw new FinanceError(409, `Not passed yet: ${missing.map((kind) => CHECKS[kind].toLowerCase()).join(", ")}. To approve anyway, say why.`);
  if (await storage.getUserByEmail(application.email)) throw new FinanceError(409, "That email now has a CrestManager account, so a new one can't be made. Cancel this application and use another email.");
  const temporaryPassword = randomBytes(8).toString("hex"), now = new Date(), start = new Date(`${application.startDate}T00:00:00Z`), end = application.endDate ? new Date(`${application.endDate}T00:00:00Z`) : null;
  const about = application.details.about ?? {}, name = about.fullName?.trim() || application.name;
  let made;
  try {
    made = await storage.createTenantWithLease({
      tenant: { name, email: application.email, phone: about.phone?.trim() || application.phone, role: "tenant", password: await hashPassword(temporaryPassword), profilePhotoUrl: null, invitedBy: user.id },
      unitId: unit.id, unitLeaseStart: start, unitLeaseEnd: end, instalments: application.instalments,
      lease: { unitId: unit.id, tenantId: "", propertyId: property.id, startDate: start, endDate: end, rentAmount: application.rentAmount, rentFrequency: application.rentFrequency, depositAmount: application.depositAmount, status: "active", signedAt: now, createdBy: user.id, notes: null, noticeGivenAt: null, terminatedAt: null, terminationReason: null, renewalOfLeaseId: null },
      also: async (tx, { user: tenant, lease }) => {
        const [saved] = await tx.update(tenantApplications).set({ status: "approved", overrideReason: missing.length ? override : null, decidedBy: user.id, decidedAt: now, closedAt: now, tenantId: tenant.id, leaseId: lease?.id })
          .where(and(eq(tenantApplications.id, id), eq(tenantApplications.status, "submitted"))).returning({ id: tenantApplications.id });
        if (!saved) throw new FinanceError(409, "Someone has already decided this application");
        await tx.update(users).set({ kycStatus: "approved", kycReviewedAt: now, kycReviewedBy: user.id }).where(eq(users.id, tenant.id));
      },
    });
  } catch (error) {
    if (error instanceof Error && /no longer available|active or notice/i.test(error.message)) throw new FinanceError(409, "This unit is no longer empty");
    if (databaseError(error)?.code === "23505") throw new FinanceError(409, "That email now has a CrestManager account, so a new one can't be made.");
    throw error;
  }
  if (made.lease) await fixLeaseTerms(made.lease.id);
  const base = appBaseUrl();
  const { sent } = await sendApplicantEmail({
    to: application.email, name, subject: "You've been approved",
    lines: [`${await companyOf(property)} has approved you for ${where(at)}.`, "", `Sign in to CrestManager to see your lease, pay rent and report repairs${base ? `: ${base}` : "."}`, "", `  Email: ${application.email}`, `  Temporary password: ${temporaryPassword}`, "", "Please change your password after you sign in."],
  });
  // The landlord hears that someone was approved, and nothing about the checks.
  if (property.ownerId !== user.id) await storage.createNotification({ userId: property.ownerId, type: "lease", title: "New tenant approved", message: `${name}, ${where(at)}`, relatedId: made.lease?.id ?? null, isRead: false });
  return { id, status: "approved", tenantId: made.user.id, name, email: application.email, emailed: sent, temporaryPassword: sent ? undefined : temporaryPassword };
}

// ------------------------------------------------------------
// The applicant's side
// ------------------------------------------------------------

const FINISHED = ["Approved", "Declined", "In Review"];
const filling = (at: Placed) => {
  if (at.application.status === "expired") throw new FinanceError(409, "This link has expired. Ask your property manager to send it again. What you saved is still there.");
  if (at.application.status !== "invited" && at.application.status !== "changes") throw new FinanceError(409, "Your application has already been sent");
  return at;
};
const agreed = (at: Placed) => { if (!filling(at).application.consentAt) throw new FinanceError(409, "Read how your details are used and agree first"); return at; };
/** A sent application's details are only needed by the company, so they aren't shown again. */
export async function form(at: Placed) {
  const { application, property, unit } = at, editing = application.status === "invited" || application.status === "changes", status = application.identityStatus;
  return {
    status: application.status, name: application.name, company: await companyOf(property), propertyName: property.name, address: placeOf(property), unitNumber: unit.unitNumber,
    startDate: application.startDate, endDate: application.endDate, rentAmount: application.rentAmount, rentFrequency: application.rentFrequency, depositAmount: application.depositAmount,
    expiresAt: application.linkExpiresAt, consentAt: application.consentAt, requestNote: application.status === "changes" ? application.requestNote : null,
    answers: editing ? { ...application.details, about: { fullName: application.name, phone: application.phone ?? "", ...application.details.about } } : {}, files: editing ? await fileList(application.id) : [],
    identity: { service: isIdentityServiceOn(), state: !status ? "none" as const : FINISHED.includes(status) ? "done" as const : STOPPED.includes(status) ? "stopped" as const : "started" as const },
    canAskAgain: application.status === "rejected" && !application.reviewRequestedAt,
  };
}

export async function consent(at: Placed) {
  return form(await change(filling(at), ["invited", "changes"], { consentAt: new Date(), consentVersion: CONSENT_VERSION }));
}
/** The database keeps answers in its own order, and a field left blank is the same as no field. */
const sameAnswers = (a: object = {}, b: object = {}) => {
  const [one, two] = [a, b] as Record<string, unknown>[];
  return Object.keys({ ...one, ...two }).every((key) => (one[key] || "") === (two[key] || ""));
};
export async function saveAnswers(at: Placed, answers: Answers) {
  const before = agreed(at).application.details, next = { ...before, ...answers };
  const changed = (["work", "guarantor"] as const).filter((part) => !sameAnswers(before[part], next[part]));
  const saved = await change(at, ["invited", "changes"], { details: next });
  // A check of something they've since rewritten no longer counts.
  await replaceChecks(at.application.id, changed);
  return form(saved);
}
export async function addFile(at: Placed, kind: FileKind, contentType: string, data: Buffer) {
  agreed(at);
  const id = at.application.id, identity = ID_FILES.includes(kind);
  if (identity && isIdentityServiceOn()) throw new FinanceError(409, "Use the ID check instead of uploading your ID");
  await db.transaction(async (tx) => {
    const [now] = await tx.select({ status: tenantApplications.status }).from(tenantApplications).where(eq(tenantApplications.id, id)).for("update");
    if (now?.status !== "invited" && now?.status !== "changes") throw new FinanceError(409, "Your application has already been sent");
    if (identity) await tx.delete(applicationFiles).where(and(eq(applicationFiles.applicationId, id), eq(applicationFiles.kind, kind)));
    const [{ n }] = await tx.select({ n: sql<number>`COUNT(*)::int` }).from(applicationFiles).where(eq(applicationFiles.applicationId, id));
    if (n >= MAX_FILES) throw new FinanceError(409, `You can send up to ${MAX_FILES} files. Remove one first.`);
    await tx.insert(applicationFiles).values({ applicationId: id, kind, contentType, size: data.length, data });
  });
  await replaceChecks(id, [identity ? "identity" : "work"]);
  return form(at);
}
export async function removeFile(at: Placed, fileId: string) {
  agreed(at);
  const [removed] = await db.delete(applicationFiles).where(and(eq(applicationFiles.id, fileId), eq(applicationFiles.applicationId, at.application.id))).returning({ kind: applicationFiles.kind });
  if (removed) await replaceChecks(at.application.id, [ID_FILES.includes(removed.kind) ? "identity" : "work"]);
  return form(at);
}

/** Saves what the ID service says, once per result. Late news about an older check is ignored. */
async function saveIdentity(id: string, sessionId: string, outcome: IdentityOutcome) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(tenantApplications).where(eq(tenantApplications.id, id)).for("update");
    if (!row || !isOpen(row.status) || row.identityStatus === null || row.identitySessions.at(-1) !== sessionId || outcome.reference !== id) return;
    if (row.identityStatus !== outcome.status) await tx.update(tenantApplications).set({ identityStatus: outcome.status }).where(eq(tenantApplications.id, id));
    if (!outcome.result) return;
    const same = await tx.select({ id: applicationChecks.id }).from(applicationChecks).where(and(eq(applicationChecks.applicationId, id), eq(applicationChecks.kind, "identity"), eq(applicationChecks.result, outcome.result), isNull(applicationChecks.checkedBy), sql`${applicationChecks.details} ->> 'session' = ${sessionId}`));
    if (!same.length) await tx.insert(applicationChecks).values({ applicationId: id, kind: "identity", result: outcome.result, details: { ...outcome.details, session: sessionId } });
  });
}
async function sync(at: Placed): Promise<Placed> {
  const { id, identityStatus: status, identitySessions } = at.application, session = identitySessions.at(-1);
  if (!session || !status || status === "Approved" || status === "Declined" || STOPPED.includes(status)) return at;
  await saveIdentity(id, session, await readIdentityCheck(session));
  const [application] = await db.select().from(tenantApplications).where(eq(tenantApplications.id, id));
  return { ...at, application: application ?? at.application };
}
/** When someone comes back from the ID check, its result may be ready before Didit's message arrives. */
export async function openForm(at: Placed) {
  return form(at.application.identityStatus && isOpen(at.application.status) ? await sync(at).catch(() => at) : at);
}
/** Didit says something changed. Its message is only a nudge: the result is asked for again. */
export async function identityChanged(sessionId: string) {
  const [row] = await db.select({ id: tenantApplications.id }).from(tenantApplications).where(sql`${tenantApplications.identitySessions} @> ${JSON.stringify([sessionId])}::jsonb`);
  if (row) await saveIdentity(row.id, sessionId, await readIdentityCheck(sessionId));
}

export async function startIdentity(given: Placed) {
  const unavailable = new FinanceError(503, "The ID check isn't available right now. Everything else is saved, so try again later.");
  if (!isIdentityServiceOn()) throw new FinanceError(409, "Upload a photo of your ID instead");
  let at = agreed(given);
  try { at = await sync(at); } catch (error) { console.error("ID check:", (error as Error).message); throw unavailable; }
  const { id, identityStatus: status, identitySessions: sessions, corrections } = at.application;
  if (status && FINISHED.includes(status)) throw new FinanceError(409, "Your ID check is already done");
  const fresh = !status || STOPPED.includes(status);
  // Each one costs the company money.
  if (fresh && sessions.length >= MAX_ID_TRIES + corrections) throw new FinanceError(409, "You've used all your tries. Contact your property manager.");
  let started;
  try { started = await startIdentityCheck(id); } catch (error) { console.error("ID check:", (error as Error).message); throw unavailable; }
  await change(at, ["invited", "changes"], { identityStatus: started.status, identitySessions: sessions.at(-1) === started.sessionId ? sessions : sql`${tenantApplications.identitySessions} || ${JSON.stringify([started.sessionId])}::jsonb` });
  return { url: started.url };
}

export async function submit(given: Placed) {
  const at = await sync(agreed(given)).catch(() => given), { application } = at, files = await fileList(application.id);
  const identityDone = !!application.identityStatus && FINISHED.includes(application.identityStatus);
  const [first] = unfinished(application.details, files.map((file) => file.kind), application.rentFrequency, identityDone);
  if (first) throw new FinanceError(400, { about: "Finish the part about you first.", work: "Finish the part about your work first, with the documents it asks for.", identity: application.identityStatus && !STOPPED.includes(application.identityStatus) ? "Your ID check isn't finished yet. If you've just done it, wait a minute and send again." : "Finish your ID check first.", guarantor: "Finish your guarantor's details first." }[first]);
  const next = await change(at, ["invited", "changes"], { status: "submitted", submittedAt: new Date() }, "Your application has already been sent");
  await tell(next, application.status === "changes" ? "An applicant has sent their changes" : "An applicant is ready to check", `${application.name}, ${where(at)}`);
  return form(next);
}

export async function askAgain(at: Placed, message: string) {
  if (at.application.status !== "rejected" || at.application.reviewRequestedAt) throw new FinanceError(409, "You've already asked them to look again");
  const next = await change(at, ["rejected"], { reviewRequestedAt: new Date(), reviewMessage: message });
  await tell(next, "An applicant asked you to look again", `${at.application.name}, ${where(at)}`);
  return form(next);
}

// ------------------------------------------------------------
// Deleting, and the daily round
// ------------------------------------------------------------

/** Takes away everything about a person: first here, then at Didit. If Didit can't be reached, what's left is only enough to try again tomorrow. */
async function erase(application: Row): Promise<void> {
  const { id } = application;
  await db.transaction(async (tx) => {
    // Someone may have approved it, or opened it again, a moment ago.
    const [mine] = await tx.update(tenantApplications).set({
      status: isOpen(application.status) ? "cancelled" : application.status, name: "Deleted", email: "", phone: null, details: {}, requestNote: null, decisionReason: null, overrideReason: null, reviewMessage: null, closedAt: new Date(0), linkVersion: application.linkVersion + 1,
    }).where(and(eq(tenantApplications.id, id), eq(tenantApplications.status, application.status))).returning({ id: tenantApplications.id });
    if (!mine) throw new FinanceError(409, "This application has just changed. Refresh the page.");
    await tx.delete(applicationFiles).where(eq(applicationFiles.applicationId, id));
    await tx.delete(applicationChecks).where(eq(applicationChecks.applicationId, id));
    await tx.delete(notifications).where(eq(notifications.relatedId, id));
  });
  for (const session of application.identitySessions) await deleteIdentityCheck(session);
  await db.delete(tenantApplications).where(eq(tenantApplications.id, id));
}
export async function withdraw(at: Placed) {
  if (!isOpen(at.application.status) && at.application.status !== "expired") throw new FinanceError(409, "A decision has already been made on this application");
  const [stored] = await db.select().from(tenantApplications).where(eq(tenantApplications.id, at.application.id));
  if (!stored) return { withdrawn: true };
  await erase(stored).catch((error) => {
    if (error instanceof FinanceError) throw error;
    console.error("Application not fully deleted yet:", (error as Error).message);
  });
  await tell(at, "An applicant withdrew", `The application for ${where(at)} was withdrawn and its details deleted.`, null);
  return { withdrawn: true };
}

async function expireOverdue(unitId?: string) {
  const rows = await db.update(tenantApplications).set(expired).where(and(overdue(), unitId ? eq(tenantApplications.unitId, unitId) : undefined)).returning({ id: tenantApplications.id });
  if (!rows.length) return;
  for (const at of await placed().where(inArray(tenantApplications.id, rows.map((row) => row.id)))) await tell(at, "An application ran out of time", `${at.application.name}, ${where(at)}. The unit is free again. You can send their link again.`);
}

/** Once a day: frees units nobody finished applying for, reminds people, and deletes what shouldn't be kept. One failure doesn't stop the rest. */
export async function dailyRound() {
  const attempt = async (what: string, work: () => Promise<unknown>) => { try { await work(); } catch (error) { console.error(`${what} failed:`, (error as Error).message); } };
  await attempt("Expiring applications", () => expireOverdue());
  const soon = await placed().where(and(inArray(tenantApplications.status, ["invited", "changes"]), isNull(tenantApplications.remindedAt), lt(tenantApplications.linkExpiresAt, sql`NOW() + INTERVAL '2 days'`)));
  for (const at of soon) await attempt("Applicant reminder", async () => {
    const [mine] = await db.update(tenantApplications).set({ remindedAt: new Date() }).where(and(eq(tenantApplications.id, at.application.id), isNull(tenantApplications.remindedAt))).returning({ id: tenantApplications.id });
    if (mine) await sendLink(at, "reminder");
  });
  const old = await db.select().from(tenantApplications).where(and(inArray(tenantApplications.status, ["rejected", "cancelled", "expired"]), lt(tenantApplications.closedAt, sql`NOW() - make_interval(days => ${KEEP_DAYS})`)));
  for (const application of old) await attempt("Deleting an old application", () => erase(application));
}
