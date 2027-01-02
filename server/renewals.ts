import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./db.js";
import { FinanceError, fixLeaseTerms, rentTerms, type Tx } from "./finance.js";
import {
  leaseRenewals, leases, leaseSignatures, payments, properties, rentInstalments, rentReminders, units, users,
  type Lease, type LeaseRenewal, type Property, type User,
} from "../shared/schema.js";
import { managedBy, manages } from "./team-context.js";
import { addDays, lagosDate, type Instalment } from "../shared/rent.js";
import { daysUntil, longDate, REMIND_DAYS, renewalDocument, type RenewalDocument } from "../shared/renewal.js";
import { placeOf, unitName } from "../shared/places.js";

const OPEN = ["pending", "approved"] as const;
const CURRENT = ["active", "notice_given"] as const;
const isOpen = (renewal: Pick<LeaseRenewal, "status">) => (OPEN as readonly string[]).includes(renewal.status);
const midnight = (date: string) => new Date(`${date}T00:00:00Z`);
const fingerprintOf = (document: string) => createHash("sha256").update(document).digest("hex");
const sameName = (a: string, b: string) => {
  const plain = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  return plain(a) === plain(b);
};

const tenants = alias(users, "tenant"), landlords = alias(users, "landlord"), managers = alias(users, "manager");
const placed = (q: Tx | typeof db) => q.select({
  lease: leases, property: properties, unitNumber: units.unitNumber,
  tenantName: tenants.name, landlordName: landlords.name, managerName: managers.name,
}).from(leases).innerJoin(units, eq(leases.unitId, units.id)).innerJoin(properties, eq(leases.propertyId, properties.id))
  .innerJoin(tenants, eq(leases.tenantId, tenants.id)).innerJoin(landlords, eq(properties.ownerId, landlords.id))
  .leftJoin(managers, eq(properties.managerId, managers.id));
export type Placed = Awaited<ReturnType<typeof placed>>[number];

const runs = (user: User, property: Property) => property.ownerId === user.id || manages(user.id, property);

/** Locks the lease, so two people acting at once take turns. Managers and landlords only. */
async function lockLease(tx: Tx, user: User, leaseId: string): Promise<Placed> {
  await tx.select({ id: leases.id }).from(leases).where(eq(leases.id, leaseId)).for("update");
  const [row] = await placed(tx).where(eq(leases.id, leaseId));
  if (!row || !runs(user, row.property)) throw new FinanceError(404, "Lease not found");
  return row;
}

async function lockRenewal(tx: Tx, user: User, id: string) {
  const [found] = await tx.select({ leaseId: leaseRenewals.leaseId }).from(leaseRenewals).where(eq(leaseRenewals.id, id));
  if (!found) throw new FinanceError(404, "Renewal not found");
  const place = await lockLease(tx, user, found.leaseId);
  const [renewal] = await tx.select().from(leaseRenewals).where(eq(leaseRenewals.id, id));
  return { ...place, renewal };
}

/** A renewal fixes the current lease's end, so the lease can't change underneath it. */
export async function requireNoRenewal(leaseId: string) {
  const [renewal] = await db.select().from(leaseRenewals)
    .where(and(or(eq(leaseRenewals.leaseId, leaseId), eq(leaseRenewals.newLeaseId, leaseId)), inArray(leaseRenewals.status, [...OPEN, "cancelled"])))
    .orderBy(desc(leaseRenewals.createdAt)).limit(1);
  if (!renewal) return;
  if (renewal.newLeaseId === leaseId) throw new FinanceError(409, renewal.status === "cancelled" ? "This renewal was cancelled" : "This renewal hasn't started yet. Cancel the renewal instead.");
  if (isOpen(renewal)) throw new FinanceError(409, "This lease is being renewed. Cancel the renewal first.");
}

// ------------------------------------------------------------
// Preparing and deciding
// ------------------------------------------------------------

export type RenewalInput = { endDate: string; rentAmount: string; rentFrequency: LeaseRenewal["rentFrequency"]; instalments?: { dueDate: string; amount: string }[]; depositAmount: string | null; extraTerms: string };

/** Managers' renewals wait for the landlord. A landlord's own is approved straight away. */
export async function propose(user: User, leaseId: string, input: RenewalInput) {
  const result = await db.transaction(async (tx) => {
    const place = await lockLease(tx, user, leaseId);
    const { lease, property } = place;
    if (!(CURRENT as readonly string[]).includes(lease.status)) throw new FinanceError(409, "Only a current lease can be renewed");
    if (!lease.endDate) throw new FinanceError(409, "This lease has no end date, so there is nothing to renew");
    const [open] = await tx.select().from(leaseRenewals).where(and(eq(leaseRenewals.leaseId, leaseId), inArray(leaseRenewals.status, [...OPEN])));
    if (open) throw new FinanceError(409, "This lease already has a renewal. Cancel it first to prepare another.");
    const previousEnd = lagosDate(lease.endDate), startDate = addDays(previousEnd, 1);
    if (input.endDate <= startDate) throw new FinanceError(400, `The new term starts on ${longDate(startDate)}, so it must end after that`);
    if (input.endDate < lagosDate()) throw new FinanceError(400, "The new term must end in the future");
    const terms = rentTerms(input, { startDate: midnight(startDate), endDate: midnight(input.endDate), rentAmount: input.rentAmount });
    const document = JSON.stringify(renewalDocument({
      landlord: place.landlordName, tenant: place.tenantName, manager: place.managerName, unit: place.unitNumber, property: property.name, address: placeOf(property),
      previousEnd, startDate, endDate: input.endDate, ...terms, depositAmount: input.depositAmount, extraTerms: input.extraTerms,
    }));
    const [renewal] = await tx.insert(leaseRenewals).values({
      leaseId, startDate, endDate: input.endDate, ...terms, depositAmount: input.depositAmount, document, proposedBy: user.id,
    }).returning();
    // Being renewed after all, so it is no longer ending.
    if (lease.status === "notice_given") await tx.update(leases).set({ status: "active", noticeGivenAt: null, updatedAt: new Date() }).where(eq(leases.id, leaseId));
    return { ...place, renewal: property.ownerId === user.id ? await approve(tx, renewal, lease, user.id) : renewal };
  });
  return settle(result);
}

/** Adds the new term as its own lease, which waits for its first day. */
async function approve(tx: Tx, renewal: LeaseRenewal, lease: Lease, landlordId: string): Promise<LeaseRenewal> {
  const [next] = await tx.insert(leases).values({
    unitId: lease.unitId, tenantId: lease.tenantId, propertyId: lease.propertyId, status: "upcoming", renewalOfLeaseId: lease.id,
    startDate: midnight(renewal.startDate), endDate: midnight(renewal.endDate), rentAmount: renewal.rentAmount, rentFrequency: renewal.rentFrequency,
    depositAmount: renewal.depositAmount, createdBy: renewal.proposedBy,
  }).returning();
  await tx.insert(rentInstalments).values((renewal.instalments as Instalment[]).map((row, i) => ({ ...row, leaseId: next.id, sequence: i + 1 })));
  const [approved] = await tx.update(leaseRenewals).set({ status: "approved", newLeaseId: next.id, decidedBy: landlordId, decidedAt: new Date() })
    .where(eq(leaseRenewals.id, renewal.id)).returning();
  return approved;
}

/** After approval: fixes the management fee, and starts a renewal whose first day has already come. */
async function settle<T extends { renewal: LeaseRenewal }>(result: T): Promise<T> {
  const { renewal } = result;
  if (renewal.status !== "approved" || !renewal.newLeaseId) return result;
  await fixLeaseTerms(renewal.newLeaseId);
  return renewal.startDate <= lagosDate() ? { ...result, renewal: (await start(renewal.id)) ?? renewal } : result;
}

export async function decide(user: User, id: string, yes: boolean, reason?: string) {
  const result = await db.transaction(async (tx) => {
    const place = await lockRenewal(tx, user, id);
    if (place.property.ownerId !== user.id) throw new FinanceError(403, "Only the landlord can approve a renewal");
    if (place.renewal.status !== "pending") throw new FinanceError(409, "This renewal has already been decided");
    if (yes && !(CURRENT as readonly string[]).includes(place.lease.status)) throw new FinanceError(409, "The current lease has ended, so it can't be renewed");
    if (yes) return { ...place, renewal: await approve(tx, place.renewal, place.lease, user.id) };
    const [renewal] = await tx.update(leaseRenewals).set({ status: "rejected", decidedBy: user.id, decidedAt: new Date(), reason }).where(eq(leaseRenewals.id, id)).returning();
    return { ...place, renewal };
  });
  return settle(result);
}

/** Until it starts, and only while no rent has been paid on it. Once approved, only the landlord can. */
export async function cancel(user: User, id: string, reason: string) {
  return db.transaction(async (tx) => {
    const place = await lockRenewal(tx, user, id);
    const { renewal: before } = place;
    if (before.status === "started") throw new FinanceError(409, "The new term has already started. End the lease instead.");
    if (!isOpen(before)) throw new FinanceError(409, "This renewal is already closed");
    if (before.status === "approved" && place.property.ownerId !== user.id) throw new FinanceError(403, "The landlord approved this, so only the landlord can cancel it");
    if (before.newLeaseId) {
      // Locked, so a payment can't arrive while the rent is being withdrawn.
      await tx.select({ id: rentInstalments.id }).from(rentInstalments).where(eq(rentInstalments.leaseId, before.newLeaseId)).for("update");
      const [paid] = await tx.select({ id: payments.id }).from(payments).where(and(eq(payments.leaseId, before.newLeaseId), sql`${payments.status} <> 'failed'`)).limit(1);
      if (paid) throw new FinanceError(409, "Rent has been paid on the new term. Reverse or reject that payment first.");
      // Drafts are left out of rent, reports and reminders.
      await tx.update(leases).set({ status: "draft", terminationReason: reason, updatedAt: new Date() }).where(eq(leases.id, before.newLeaseId));
    }
    const [renewal] = await tx.update(leaseRenewals).set({ status: "cancelled", reason }).where(eq(leaseRenewals.id, id)).returning();
    return { ...place, renewal, wasApproved: before.status === "approved" };
  });
}

/** Marks a lease as ending, which stops the reminders. The tenant keeps the unit until they leave. */
export async function setNotRenewing(user: User, leaseId: string, ending: boolean) {
  return db.transaction(async (tx) => {
    const place = await lockLease(tx, user, leaseId);
    if (place.lease.status !== (ending ? "active" : "notice_given")) throw new FinanceError(409, ending ? "This lease isn't active" : "This lease isn't marked as ending");
    const [open] = await tx.select({ id: leaseRenewals.id }).from(leaseRenewals).where(and(eq(leaseRenewals.leaseId, leaseId), inArray(leaseRenewals.status, [...OPEN])));
    if (open) throw new FinanceError(409, "This lease is being renewed. Cancel the renewal first.");
    await tx.update(leases).set({ status: ending ? "notice_given" : "active", noticeGivenAt: ending ? new Date() : null, updatedAt: new Date() }).where(eq(leases.id, leaseId));
    return place;
  });
}

// ------------------------------------------------------------
// Signing
// ------------------------------------------------------------

export async function sign(user: User, id: string, name: string) {
  return db.transaction(async (tx) => {
    const [found] = await tx.select().from(leaseRenewals).where(eq(leaseRenewals.id, id)).for("update");
    const [place] = found ? await placed(tx).where(eq(leases.id, found.leaseId)) : [];
    if (!place || (!runs(user, place.property) && place.lease.tenantId !== user.id) || (place.lease.tenantId === user.id && !found.newLeaseId)) throw new FinanceError(404, "Renewal not found");
    const party = place.property.ownerId === user.id ? "landlord" as const : place.lease.tenantId === user.id ? "tenant" as const : null;
    if (!party) throw new FinanceError(403, "Only the landlord and the tenant sign this");
    if (found.status !== "approved" && found.status !== "started") throw new FinanceError(409, "This renewal isn't open for signing");
    // The name in the agreement itself, which stays put if an account is renamed.
    const expected = (JSON.parse(found.document) as RenewalDocument).sections[0].lines[party === "landlord" ? 0 : 1].replace(/^[^:]+: /, "");
    if (!sameName(name, expected)) throw new FinanceError(400, `Type your name as it appears in the agreement: ${expected}`);
    const [signature] = await tx.insert(leaseSignatures).values({ renewalId: id, party, userId: user.id, name: name.trim(), fingerprint: fingerprintOf(found.document) }).onConflictDoNothing().returning();
    if (!signature) throw new FinanceError(409, "You have already signed this");
    const all = await tx.select().from(leaseSignatures).where(eq(leaseSignatures.renewalId, id));
    if (all.length === 2 && found.newLeaseId) await tx.update(leases).set({ signedAt: signature.signedAt }).where(eq(leases.id, found.newLeaseId));
    return { ...place, renewal: found, party, complete: all.length === 2 };
  });
}

// ------------------------------------------------------------
// Looking
// ------------------------------------------------------------

const summary = ({ document, instalments, ...renewal }: LeaseRenewal, signatures: { renewalId: string; party: string }[]) =>
  ({ ...renewal, signedBy: signatures.filter((row) => row.renewalId === renewal.id).map((row) => row.party) });

/** Managers and landlords: every lease with an end date, soonest first, and past renewals. */
export async function listForProperties(user: User) {
  const mine = user.role === "landlord" ? eq(properties.ownerId, user.id) : managedBy(user.id);
  const [current, renewals] = await Promise.all([
    placed(db).where(and(mine, inArray(leases.status, [...CURRENT]), sql`${leases.endDate} IS NOT NULL`)).orderBy(asc(leases.endDate)),
    placed(db).where(and(mine, sql`${leases.id} IN (SELECT lease_id FROM lease_renewals)`)),
  ]);
  const places = new Map([...current, ...renewals].map((row) => [row.lease.id, row]));
  const rows = places.size ? await db.select().from(leaseRenewals).where(inArray(leaseRenewals.leaseId, Array.from(places.keys()))).orderBy(desc(leaseRenewals.createdAt)) : [];
  const signatures = rows.length ? await db.select().from(leaseSignatures).where(inArray(leaseSignatures.renewalId, rows.map((row) => row.id))) : [];
  const today = lagosDate();
  const names = (place: Placed) => ({ leaseId: place.lease.id, tenantName: place.tenantName, propertyName: place.property.name, unitNumber: place.unitNumber });
  return {
    leases: current.map((place) => {
      const endDate = lagosDate(place.lease.endDate!), latest = rows.find((row) => row.leaseId === place.lease.id);
      return {
        ...names(place), startDate: lagosDate(place.lease.startDate), endDate, daysLeft: daysUntil(today, endDate), ending: place.lease.status === "notice_given",
        rentAmount: place.lease.rentAmount, rentFrequency: place.lease.rentFrequency, depositAmount: place.lease.depositAmount,
        landlordName: place.landlordName, managerName: place.managerName, address: placeOf(place.property),
        renewal: latest && latest.status !== "started" ? summary(latest, signatures) : null,
      };
    }),
    history: rows.filter((row) => row.status === "started").slice(0, 50).map((row) => ({ ...names(places.get(row.leaseId)!), ...summary(row, signatures) })),
  };
}

/** Tenants see a renewal once the landlord has approved it. */
export async function listForTenant(user: User) {
  const rows = await db.select({ renewal: leaseRenewals }).from(leaseRenewals).innerJoin(leases, eq(leaseRenewals.leaseId, leases.id))
    .where(and(eq(leases.tenantId, user.id), inArray(leaseRenewals.status, ["approved", "started"]))).orderBy(desc(leaseRenewals.startDate));
  const signatures = rows.length ? await db.select().from(leaseSignatures).where(inArray(leaseSignatures.renewalId, rows.map((row) => row.renewal.id))) : [];
  return rows.map(({ renewal }) => summary(renewal, signatures));
}

export async function getRenewal(user: User, id: string) {
  const [renewal] = await db.select().from(leaseRenewals).where(eq(leaseRenewals.id, id));
  const [place] = renewal ? await placed(db).where(eq(leases.id, renewal.leaseId)) : [];
  const tenant = place?.lease.tenantId === user.id;
  if (!place || (!tenant && !runs(user, place.property)) || (tenant && !renewal.newLeaseId)) throw new FinanceError(404, "Renewal not found");
  const signatures = await db.select().from(leaseSignatures).where(eq(leaseSignatures.renewalId, id)).orderBy(asc(leaseSignatures.signedAt));
  const { document, instalments, ...rest } = renewal;
  const fingerprint = fingerprintOf(document);
  const party = place.property.ownerId === user.id ? "landlord" : tenant ? "tenant" : null;
  return {
    renewal: rest, document: JSON.parse(document) as RenewalDocument, fingerprint,
    tenantName: place.tenantName, landlordName: place.landlordName, propertyName: place.property.name, unitNumber: place.unitNumber,
    previous: { rentAmount: place.lease.rentAmount, rentFrequency: place.lease.rentFrequency },
    signatures: signatures.map((row) => ({ party: row.party, name: row.name, signedAt: row.signedAt, matches: row.fingerprint === fingerprint })),
    can: {
      decide: party === "landlord" && renewal.status === "pending",
      cancel: !tenant && isOpen(renewal) && (renewal.status === "pending" || party === "landlord"),
      sign: !!party && (renewal.status === "approved" || renewal.status === "started") && !signatures.some((row) => row.party === party),
    },
  };
}

// ------------------------------------------------------------
// Once a day
// ------------------------------------------------------------

/** Ends the old lease and starts the new one together. Does nothing if it already happened. */
async function start(id: string, today = lagosDate()): Promise<LeaseRenewal | undefined> {
  return db.transaction(async (tx) => {
    const [found] = await tx.select().from(leaseRenewals).where(eq(leaseRenewals.id, id));
    if (!found) return;
    const [old] = await tx.select().from(leases).where(eq(leases.id, found.leaseId)).for("update");
    const [renewal] = await tx.select().from(leaseRenewals).where(eq(leaseRenewals.id, id)).for("update");
    if (renewal.status !== "approved" || renewal.startDate > today) return;
    if (!(CURRENT as readonly string[]).includes(old.status)) throw new Error(`lease ${old.id} is ${old.status}`);
    await tx.select({ id: units.id }).from(units).where(eq(units.id, old.unitId)).for("update");
    await tx.update(leases).set({ status: "expired", updatedAt: new Date() }).where(eq(leases.id, old.id));
    const [next] = await tx.update(leases).set({ status: "active", updatedAt: new Date() }).where(eq(leases.id, renewal.newLeaseId!)).returning();
    await tx.update(units).set({ currentTenantId: next.tenantId, status: "occupied", leaseStart: next.startDate, leaseEnd: next.endDate }).where(eq(units.id, next.unitId));
    const [started] = await tx.update(leaseRenewals).set({ status: "started" }).where(eq(leaseRenewals.id, id)).returning();
    return started;
  });
}

export async function startRenewals(today = lagosDate()) {
  const due = await db.select({ id: leaseRenewals.id }).from(leaseRenewals).where(and(eq(leaseRenewals.status, "approved"), lte(leaseRenewals.startDate, today)));
  for (const { id } of due) {
    // One that can't start mustn't hold up the rest.
    try { await start(id, today); } catch (error) { console.error(`Renewal ${id} could not start:`, (error as Error).message); }
  }
}

/** Leases to remind people about. Each of the 90, 60 and 30 day reminders is claimed once. */
export async function claimEnding(today = lagosDate()) {
  const rows = await placed(db).where(and(
    eq(leases.status, "active"), sql`${leases.endDate} IS NOT NULL`, lte(leases.endDate, midnight(addDays(today, REMIND_DAYS[0] + 1))),
    sql`NOT EXISTS (SELECT 1 FROM lease_renewals r WHERE r.lease_id = ${leases.id} AND r.status IN ('pending', 'approved'))`,
  ));
  const found: { place: Placed; message: string }[] = [];
  for (const place of rows) {
    const endDate = lagosDate(place.lease.endDate!), left = daysUntil(today, endDate), length = daysUntil(lagosDate(place.lease.startDate), endDate);
    // A lease shorter than the notice would otherwise be "ending" from its first day.
    const reached = REMIND_DAYS.filter((days) => left <= days && length > days);
    if (left < 0 || !reached.length) continue;
    // Earlier ones are claimed too, so a lease added late gets one reminder, not three.
    const claimed = await db.insert(rentReminders).values(reached.map((days) => ({ key: `renewal:${place.lease.id}:${endDate}:${days}` }))).onConflictDoNothing().returning();
    if (!claimed.some((row) => row.key.endsWith(`:${reached[reached.length - 1]}`))) continue;
    found.push({ place, message: `${place.tenantName}, ${unitName(place.unitNumber)}, ${place.property.name}: ends ${left === 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}, on ${longDate(endDate)}`}` });
  }
  return found;
}
