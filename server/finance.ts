import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, lte, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "./db.js";
import {
  agreementCollectors, expenses, feeInvoiceItems, feeInvoices, leases, ledgerEntries, maintenanceRequests,
  managementAgreements, payments, properties, rentInstalments, rentTermsSchema, settlements, units, users,
  type Expense, type InsertPayment, type Lease, type LedgerEntry, type ManagementAgreement, type Payment, type User,
} from "../shared/schema.js";
import { buildSchedule, fromKobo, lagosDate, percentOf, scaleKobo, toKobo, type Instalment, type RentFrequency } from "../shared/rent.js";

import { managedBy, sees, staff, staffId, withinLimit } from "./team-context.js";
import { unitName } from "../shared/places.js";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Party = "manager" | "landlord";
const ZERO = BigInt(0);
export const sum = (values: bigint[]) => values.reduce((total, value) => total + value, ZERO);

export const OVER_LIMIT = "This is above the amount you can confirm. Ask your company's main account to do it.";
export const requireWithinLimit = (amount: string | bigint) => { if (!withinLimit(amount)) throw new FinanceError(403, OVER_LIMIT); };

/** A refusal whose message is written for the person using the app. */
export class FinanceError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const partyOf = (user: Pick<User, "role">): Party => (user.role === "landlord" ? "landlord" : "manager");
const pairFor = (user: Pick<User, "id" | "role">, counterpartyId: string) =>
  user.role === "landlord"
    ? { landlordId: user.id, managerId: counterpartyId }
    : { landlordId: counterpartyId, managerId: user.id };

// ------------------------------------------------------------
// Agreements
// ------------------------------------------------------------

/** People this user shares a property, an agreement or money history with. */
export async function getCounterparties(user: User) {
  const mine = user.role === "landlord" ? "landlord" : "manager";
  if (staff()) {
    return db.selectDistinct({ id: users.id, name: users.name }).from(properties).innerJoin(users, eq(users.id, properties.ownerId)).where(managedBy(user.id)).orderBy(asc(users.name));
  }
  const [shared, agreed, traded] = await Promise.all([
    db.selectDistinct({ id: mine === "landlord" ? properties.managerId : properties.ownerId }).from(properties)
      .where(eq(mine === "landlord" ? properties.ownerId : properties.managerId, user.id)),
    db.selectDistinct({ id: mine === "landlord" ? managementAgreements.managerId : managementAgreements.landlordId })
      .from(managementAgreements)
      .where(eq(mine === "landlord" ? managementAgreements.landlordId : managementAgreements.managerId, user.id)),
    db.selectDistinct({ id: mine === "landlord" ? ledgerEntries.managerId : ledgerEntries.landlordId }).from(ledgerEntries)
      .where(eq(mine === "landlord" ? ledgerEntries.landlordId : ledgerEntries.managerId, user.id)),
  ]);
  const ids = Array.from(new Set([...shared, ...agreed, ...traded].map((row) => row.id).filter((id): id is string => !!id)));
  if (!ids.length) return [];
  return db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids)).orderBy(asc(users.name));
}

async function requireCounterparty(user: User, counterpartyId: string) {
  if (!(await getCounterparties(user)).some((person) => person.id === counterpartyId)) {
    throw new FinanceError(404, "That person isn't linked to any of your properties");
  }
}

export async function listAgreements(user: User) {
  const rows = await db.select().from(managementAgreements)
    .where(eq(user.role === "landlord" ? managementAgreements.landlordId : managementAgreements.managerId, user.id))
    .orderBy(desc(managementAgreements.createdAt));
  if (!rows.length) return [];
  const [collectors, people] = await Promise.all([
    db.select().from(agreementCollectors).where(inArray(agreementCollectors.agreementId, rows.map((row) => row.id))),
    getCounterparties(user),
  ]);
  const names = new Map(people.map((person) => [person.id, person.name]));
  const today = lagosDate();
  const inForce = new Map<string, ManagementAgreement>();
  for (const row of rows) {
    if (row.status !== "confirmed" || row.startDate > today) continue;
    const key = `${row.landlordId}:${row.managerId}`;
    const current = inForce.get(key);
    if (!current || newer(row, current)) inForce.set(key, row);
  }
  return rows.map((row) => ({
    ...row,
    inForce: inForce.get(`${row.landlordId}:${row.managerId}`)?.id === row.id,
    counterpartyName: names.get(user.role === "landlord" ? row.managerId : row.landlordId) ?? "",
    awaitingMe: row.status === "proposed" && row.proposedBy !== user.id,
    collectors: collectors.filter((entry) => entry.agreementId === row.id),
  }));
}

const newer = (a: ManagementAgreement, b: ManagementAgreement) =>
  a.startDate !== b.startDate ? a.startDate > b.startDate : (a.decidedAt?.getTime() ?? 0) > (b.decidedAt?.getTime() ?? 0);

export async function proposeAgreement(
  user: User,
  input: {
    counterpartyId: string;
    collectors: { propertyId: string; unitId?: string | null; collector: Party }[];
  } & Pick<ManagementAgreement, "startDate" | "defaultCollector" | "tenancyFeePercent" | "tenancyFeeFixed" | "shortletFeePercent" | "shortletFeeFixed" | "hotelFeePercent" | "hotelFeeFixed"> & { notes?: string },
) {
  const { counterpartyId, collectors, ...terms } = input;
  const pair = pairFor(user, counterpartyId);
  const shared = await db.select({ id: properties.id }).from(properties)
    .where(and(eq(properties.ownerId, pair.landlordId), eq(properties.managerId, pair.managerId)));
  if (!shared.length) throw new FinanceError(400, "You can only agree terms with someone you share a property with");
  const propertyIds = new Set(shared.map((row) => row.id));
  const unitIds = collectors.map((entry) => entry.unitId).filter((id): id is string => !!id);
  const unitRows = unitIds.length ? await db.select({ id: units.id, propertyId: units.propertyId }).from(units).where(inArray(units.id, unitIds)) : [];
  const seen = new Set<string>();
  for (const entry of collectors) {
    const key = `${entry.propertyId}:${entry.unitId ?? ""}`;
    if (seen.has(key)) throw new FinanceError(400, "Each property or unit can only be listed once");
    seen.add(key);
    if (!propertyIds.has(entry.propertyId) || (entry.unitId && !unitRows.some((unit) => unit.id === entry.unitId && unit.propertyId === entry.propertyId))) {
      throw new FinanceError(400, "An exception names a property or unit this agreement doesn't cover");
    }
  }
  return db.transaction(async (tx) => {
    const [agreement] = await tx.insert(managementAgreements).values({ ...terms, ...pair, proposedBy: user.id }).onConflictDoNothing().returning();
    if (!agreement) throw new FinanceError(409, "There is already a proposal waiting for an answer");
    if (collectors.length) await tx.insert(agreementCollectors).values(collectors.map((entry) => ({ ...entry, agreementId: agreement.id })));
    return agreement;
  });
}

/** Only the person who did not propose the terms can confirm them. */
export async function decideAgreement(user: User, id: string, confirm: boolean) {
  const [agreement] = await db.select().from(managementAgreements).where(eq(managementAgreements.id, id));
  if (!agreement || (agreement.landlordId !== user.id && agreement.managerId !== user.id)) throw new FinanceError(404, "Agreement not found");
  // The proposer may withdraw, which is recorded the same way as a refusal.
  if (confirm && agreement.proposedBy === user.id) throw new FinanceError(403, "The other person has to confirm these terms");
  const [updated] = await db.update(managementAgreements)
    .set({ status: confirm ? "confirmed" : "declined", decidedBy: user.id, decidedAt: new Date() })
    .where(and(eq(managementAgreements.id, id), eq(managementAgreements.status, "proposed"))).returning();
  if (!updated) throw new FinanceError(409, "This proposal has already been answered");
  return updated;
}

/**
 * The terms a lease runs under. Fixed the first time it is needed, so later
 * agreements only affect later leases. A new manager brings new terms.
 */
async function termsForLease(tx: Tx, lease: Lease | undefined, property: { ownerId: string; managerId: string | null }) {
  const terms = await currentTerms(tx, lease?.agreementId, property);
  if (terms && lease && terms.id !== lease.agreementId) await tx.update(leases).set({ agreementId: terms.id }).where(eq(leases.id, lease.id));
  return terms;
}

/** The terms already fixed for a lease or booking, or else those in force today. */
export async function currentTerms(tx: Tx, fixedId: string | null | undefined, property: { ownerId: string; managerId: string | null }) {
  if (!property.managerId) return undefined;
  if (fixedId) {
    const [agreement] = await tx.select().from(managementAgreements).where(eq(managementAgreements.id, fixedId));
    if (agreement?.managerId === property.managerId && agreement.landlordId === property.ownerId) return agreement;
  }
  const [current] = await tx.select().from(managementAgreements)
    .where(and(
      eq(managementAgreements.landlordId, property.ownerId), eq(managementAgreements.managerId, property.managerId),
      eq(managementAgreements.status, "confirmed"), lte(managementAgreements.startDate, lagosDate()),
    ))
    .orderBy(desc(managementAgreements.startDate), desc(managementAgreements.decidedAt)).limit(1);
  return current;
}

export async function fixLeaseTerms(leaseId: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ lease: leases, property: properties }).from(leases)
      .innerJoin(properties, eq(leases.propertyId, properties.id)).where(eq(leases.id, leaseId));
    if (row) await termsForLease(tx, row.lease, row.property);
  });
}

export async function collectorFor(tx: Tx, agreement: ManagementAgreement, propertyId: string, unitId: string): Promise<Party> {
  const rows = await tx.select().from(agreementCollectors)
    .where(and(eq(agreementCollectors.agreementId, agreement.id), eq(agreementCollectors.propertyId, propertyId), or(isNull(agreementCollectors.unitId), eq(agreementCollectors.unitId, unitId))));
  return (rows.find((row) => row.unitId) ?? rows[0])?.collector ?? agreement.defaultCollector;
}

/**
 * The rent schedule for a new lease. Without rentFrequency the lease is billed
 * month by month, as before.
 */
export function rentTerms(
  body: any,
  lease: { startDate: Date; endDate?: Date | null; rentAmount: string },
): { rentFrequency: RentFrequency; rentAmount: string; instalments: Instalment[] } {
  if (body?.rentFrequency === undefined) return { rentFrequency: "monthly", rentAmount: lease.rentAmount, instalments: [] };
  const terms = rentTermsSchema.safeParse(body);
  if (!terms.success) throw new FinanceError(400, terms.error.issues[0].message);
  const { rentFrequency } = terms.data;
  if (rentFrequency === "monthly" && !lease.endDate) return { rentFrequency, rentAmount: lease.rentAmount, instalments: [] };
  try {
    const instalments = buildSchedule({
      frequency: rentFrequency,
      start: lagosDate(lease.startDate),
      end: lease.endDate ? lagosDate(lease.endDate) : null,
      amount: lease.rentAmount,
      custom: terms.data.instalments,
    });
    const rentAmount = rentFrequency === "custom"
      ? fromKobo(instalments.reduce((total, row) => total + toKobo(row.amount), BigInt(0)))
      : lease.rentAmount;
    return { rentFrequency, rentAmount, instalments };
  } catch (error) {
    throw new FinanceError(400, error instanceof Error ? error.message : "The rent schedule is not valid");
  }
}

// ------------------------------------------------------------
// Ledger
// ------------------------------------------------------------

export type NewEntry = typeof ledgerEntries.$inferInsert;

export async function reverseEntries(tx: Tx, entries: LedgerEntry[], reason: string, actorId: string) {
  if (!entries.length) return;
  await tx.insert(ledgerEntries).values(entries.map(({ id, position, createdAt, ...entry }): NewEntry => ({
    ...entry,
    amount: fromKobo(-toKobo(entry.amount)),
    managerOwes: fromKobo(-toKobo(entry.managerOwes)),
    entryDate: lagosDate(),
    description: `Reversed: ${entry.description} (${reason})`,
    reversalOf: id,
    createdBy: actorId,
  })));
}

/** Money that belongs to the landlord. A cleaning fee the manager keeps does not. */
export const INCOME_KINDS: LedgerEntry["kind"][] = ["income", "cleaning", "deposit_kept"];
const isIncome = (entry: Pick<LedgerEntry, "kind">) => INCOME_KINDS.includes(entry.kind);

/** Entries that have not been reversed. */
export const live = () => and(
  isNull(ledgerEntries.reversalOf),
  sql`NOT EXISTS (SELECT 1 FROM ledger_entries r WHERE r.reversal_of = ${ledgerEntries.id})`,
);

const received = (payment: Pick<Payment, "amount" | "paidAmount">) => toKobo(payment.paidAmount ?? payment.amount);

async function postPayment(tx: Tx, payment: Payment, actorId: string) {
  if (payment.isDemo) return;
  const [place] = await tx.select({ unit: units, property: properties }).from(units)
    .innerJoin(properties, eq(units.propertyId, properties.id)).where(eq(units.id, payment.unitId));
  const [lease] = payment.leaseId ? await tx.select().from(leases).where(eq(leases.id, payment.leaseId)) : [];
  const { unit, property } = place;
  const terms = await termsForLease(tx, lease, property);
  const heldBy: Party | null = terms
    ? await collectorFor(tx, terms, property.id, unit.id)
    : property.managerId ? null : "landlord";
  const amount = received(payment);
  if (amount <= ZERO) return;
  const base = {
    landlordId: property.ownerId, managerId: property.managerId, propertyId: property.id, unitId: unit.id,
    leaseId: payment.leaseId, instalmentId: payment.instalmentId, agreementId: terms?.id, entryDate: lagosDate(),
    sourceType: "payment" as const, sourceId: payment.id, createdBy: actorId,
  };
  const entries: NewEntry[] = [{
    ...base, kind: "income", amount: fromKobo(amount), heldBy,
    managerOwes: fromKobo(heldBy === "manager" ? amount : ZERO),
    description: `Rent ${payment.period}, ${unitName(unit.unitNumber)}`,
  }];
  if (terms) {
    const percent = terms[`${unit.rentalType}FeePercent`];
    const fee = percentOf(amount, percent);
    if (fee > ZERO) entries.push({ ...base, kind: "percent_fee", amount: fromKobo(fee), managerOwes: fromKobo(-fee), description: `Management fee ${Number(percent)}%, ${unitName(unit.unitNumber)}` });
    const fixed = toKobo(terms[`${unit.rentalType}FeeFixed`]);
    // Charged once per instalment, however many part-payments it takes.
    const [charged] = payment.instalmentId
      ? await tx.select({ id: ledgerEntries.id }).from(ledgerEntries)
          .where(and(eq(ledgerEntries.instalmentId, payment.instalmentId), eq(ledgerEntries.kind, "fixed_fee"), live()))
      : [];
    if (fixed > ZERO && !charged) entries.push({ ...base, kind: "fixed_fee", amount: fromKobo(fixed), managerOwes: fromKobo(-fixed), description: `Fixed management fee, ${unitName(unit.unitNumber)}` });
  }
  await tx.insert(ledgerEntries).values(entries);
}

// ------------------------------------------------------------
// Rent payments
// ------------------------------------------------------------

/** Locks the instalment, so two payments can't both use the last of the balance. */
async function checkInstalmentRoom(tx: Tx, instalmentId: string, amount: bigint, exceptPaymentId?: string) {
  const [instalment] = await tx.select().from(rentInstalments).where(eq(rentInstalments.id, instalmentId)).for("update");
  if (!instalment) throw new FinanceError(400, "Rent instalment not found");
  const [lease] = await tx.select({ status: leases.status }).from(leases).where(eq(leases.id, instalment.leaseId));
  if (lease?.status === "draft") throw new FinanceError(409, "This renewal was cancelled, so its rent is no longer due");
  const others = await tx.select().from(payments)
    .where(and(eq(payments.instalmentId, instalmentId), sql`${payments.status} <> 'failed'`, eq(payments.isDemo, false)));
  const room = toKobo(instalment.amount) - sum(others.filter((row) => row.id !== exceptPaymentId).map(received));
  if (amount > room) {
    throw new FinanceError(409, room <= ZERO
      ? "This instalment is already covered by payments that are recorded or waiting for approval"
      : `Only ₦${Number(fromKobo(room)).toLocaleString("en-NG")} is left to pay on this instalment`);
  }
}

/** Above what a staff member can confirm, a payment is saved as waiting instead. */
export async function createRentPayment(input: InsertPayment, actorId: string): Promise<Payment> {
  return db.transaction(async (tx) => {
    const asked = input.status === "completed", completed = asked && withinLimit(input.paidAmount ?? input.amount);
    if (asked && input.paidAmount && toKobo(input.paidAmount) <= ZERO) throw new FinanceError(400, "Enter the amount that was received");
    const values = completed
      ? { ...input, paidAmount: input.paidAmount ?? input.amount, verifiedAt: new Date(), verifiedBy: actorId }
      : { ...input, status: asked ? "pending" as const : input.status };
    if (input.instalmentId && input.status !== "failed") {
      await checkInstalmentRoom(tx, input.instalmentId, toKobo(values.paidAmount ?? values.amount));
    }
    const [payment] = await tx.insert(payments).values({ ...values, enteredBy: staffId() }).returning();
    if (completed) await postPayment(tx, payment, actorId);
    return payment;
  });
}

/** Approve, reject or edit a pending payment. Two people deciding at once can't both win. */
export async function updateRentPayment(id: string, updates: Partial<Payment>, actorId: string): Promise<Payment> {
  return db.transaction(async (tx) => {
    const [payment] = await tx.select().from(payments).where(eq(payments.id, id)).for("update");
    if (!payment || payment.status !== "pending") throw new FinanceError(409, "Verified payment outcomes cannot be reopened");
    for (const amount of [payment.amount, payment.paidAmount, updates.paidAmount]) if (amount) requireWithinLimit(amount);
    const completing = updates.status === "completed";
    const next = { ...updates, updatedAt: new Date() };
    if (updates.status === "completed" || updates.status === "failed") Object.assign(next, { verifiedAt: new Date(), verifiedBy: actorId });
    if (completing) next.paidAmount = updates.paidAmount ?? payment.paidAmount ?? payment.amount;
    if (completing && toKobo(next.paidAmount!) <= ZERO) throw new FinanceError(400, "Enter the amount that was received");
    if (payment.instalmentId && updates.status !== "failed") {
      await checkInstalmentRoom(tx, payment.instalmentId, received({ ...payment, ...next }), id);
    }
    const [updated] = await tx.update(payments).set(next).where(eq(payments.id, id)).returning();
    if (completing) await postPayment(tx, updated, actorId);
    return updated;
  });
}

/** For a bounced or mistaken payment. The record and its history stay visible. */
export async function reverseRentPayment(id: string, reason: string, actorId: string): Promise<Payment> {
  return db.transaction(async (tx) => {
    const [payment] = await tx.select().from(payments).where(eq(payments.id, id)).for("update");
    if (!payment || payment.status !== "completed" || payment.isDemo) throw new FinanceError(409, "Only an approved payment can be reversed");
    requireWithinLimit(received(payment));
    if (payment.instalmentId) await tx.select().from(rentInstalments).where(eq(rentInstalments.id, payment.instalmentId)).for("update");
    const [updated] = await tx.update(payments)
      .set({ status: "failed", reversedAt: new Date(), reversedBy: actorId, reversalReason: reason, updatedAt: new Date() })
      .where(eq(payments.id, id)).returning();
    const entries = await tx.select().from(ledgerEntries)
      .where(and(eq(ledgerEntries.sourceType, "payment"), eq(ledgerEntries.sourceId, id), live()));
    let reversing = entries;
    if (payment.instalmentId) {
      const [other] = await tx.select({ id: payments.id }).from(payments)
        .where(and(eq(payments.instalmentId, payment.instalmentId), eq(payments.status, "completed"))).limit(1);
      const fixed = await tx.select().from(ledgerEntries)
        .where(and(eq(ledgerEntries.instalmentId, payment.instalmentId), eq(ledgerEntries.kind, "fixed_fee"), live()));
      // The fixed fee belongs to the instalment, so it stays while any payment does.
      reversing = [...entries.filter((entry) => entry.kind !== "fixed_fee"), ...(other ? [] : fixed)];
    }
    await reverseEntries(tx, reversing, reason, actorId);
    return updated;
  });
}

export async function getInstalments(leaseIds: string[]) {
  return leaseIds.length
    ? db.select().from(rentInstalments).where(inArray(rentInstalments.leaseId, leaseIds)).orderBy(asc(rentInstalments.dueDate))
    : [];
}

export async function getInstalment(id: string) {
  const [row] = await db.select().from(rentInstalments).where(eq(rentInstalments.id, id));
  return row;
}

/** Not charged when the lease ended before the date it was due. */
export const isCancelled = (instalment: { dueDate: string }, lease: { terminatedAt: Date | null }) =>
  !!lease.terminatedAt && instalment.dueDate > lagosDate(lease.terminatedAt);

export type ScheduleRow = {
  key: string; instalmentId: string | null; leaseId: string; tenantId: string; tenantName: string;
  propertyId: string; propertyName: string; unitId: string; unitNumber: string;
  dueDate: string; period: string; amount: string; paid: string; pending: string; remaining: string;
  status: "paid" | "overdue" | "part_paid" | "due" | "cancelled";
};

/** Rent due, paid and left on every lease this user can see. */
export async function getRentSchedule(user: User): Promise<ScheduleRow[]> {
  const scope = user.role === "tenant" ? eq(leases.tenantId, user.id)
    : user.role === "landlord" ? eq(properties.ownerId, user.id) : managedBy(user.id);
  return rentScheduleFor(scope);
}

/** `until` is how far ahead to list months for leases without a schedule. */
export async function rentScheduleFor(scope: SQL, until = lagosDate()): Promise<ScheduleRow[]> {
  const rows = await db.select({ lease: leases, unitNumber: units.unitNumber, propertyName: properties.name, tenantName: users.name })
    .from(leases).innerJoin(units, eq(leases.unitId, units.id)).innerJoin(properties, eq(leases.propertyId, properties.id))
    .innerJoin(users, eq(leases.tenantId, users.id)).where(and(scope, sql`${leases.status} <> 'draft'`));
  const leaseIds = rows.map((row) => row.lease.id);
  if (!leaseIds.length) return [];
  const [instalments, paid] = await Promise.all([
    getInstalments(leaseIds),
    db.select().from(payments).where(and(inArray(payments.leaseId, leaseIds), sql`${payments.status} <> 'failed'`, eq(payments.isDemo, false))),
  ]);
  const today = lagosDate();
  const result: ScheduleRow[] = [];
  for (const { lease, ...names } of rows) {
    const add = (due: { key: string; instalmentId: string | null; dueDate: string; amount: bigint; cancelled: boolean }, matching: Payment[]) => {
      const done = sum(matching.filter((payment) => payment.status === "completed").map(received));
      const waiting = sum(matching.filter((payment) => payment.status === "pending").map(received));
      const left = due.amount - done;
      const settled = left <= ZERO;
      if (due.cancelled && done === ZERO && waiting === ZERO && !due.instalmentId) return;
      result.push({
        key: due.key, instalmentId: due.instalmentId, leaseId: lease.id, tenantId: lease.tenantId, propertyId: lease.propertyId, unitId: lease.unitId, ...names,
        dueDate: due.dueDate, period: due.dueDate.slice(0, 7), amount: fromKobo(due.amount), paid: fromKobo(done), pending: fromKobo(waiting),
        remaining: fromKobo(settled || due.cancelled ? ZERO : left),
        status: settled ? "paid" : due.cancelled ? "cancelled" : due.dueDate < today ? "overdue" : done > ZERO ? "part_paid" : "due",
      });
    };
    const scheduled = instalments.filter((row) => row.leaseId === lease.id);
    if (scheduled.length) {
      for (const row of scheduled) {
        add({ key: row.id, instalmentId: row.id, dueDate: row.dueDate, amount: toKobo(row.amount), cancelled: isCancelled(row, lease) },
          paid.filter((payment) => payment.instalmentId === row.id));
      }
      continue;
    }
    // Month by month. Starts when the lease was entered here, so rent settled
    // before then isn't reported as missing. Part months are charged by the day.
    const start = lagosDate(lease.startDate);
    const entered = lagosDate(lease.createdAt).slice(0, 7);
    const ends = [lease.endDate ? lagosDate(lease.endDate) : null, lease.terminatedAt ? lagosDate(lease.terminatedAt) : null].filter((d): d is string => !!d).sort()[0];
    const last = [until.slice(0, 7), ends?.slice(0, 7) ?? "9999-12"].sort()[0];
    for (let month = [start.slice(0, 7), entered].sort()[1]; month <= last; ) {
      const [year, number] = month.split("-").map(Number);
      const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
      const from = start.slice(0, 7) === month ? Number(start.slice(8)) : 1;
      const to = ends?.slice(0, 7) === month ? Number(ends.slice(8)) : days;
      if (to >= from) {
        add({ key: `${lease.id}:${month}`, instalmentId: null, dueDate: `${month}-${String(from).padStart(2, "0")}`, amount: scaleKobo(toKobo(lease.rentAmount), BigInt(to - from + 1), BigInt(days)), cancelled: false },
          paid.filter((payment) => payment.leaseId === lease.id && payment.period === month));
      }
      month = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
    }
  }
  return result.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.key.localeCompare(b.key));
}

// ------------------------------------------------------------
// Expenses and repair costs
// ------------------------------------------------------------

async function postExpense(tx: Tx, expense: Expense, actorId: string) {
  if (expense.isDemo) return;
  const [property] = await tx.select().from(properties).where(eq(properties.id, expense.propertyId));
  const [creator] = expense.createdBy ? await tx.select({ role: users.role }).from(users).where(eq(users.id, expense.createdBy)) : [];
  // If the manager has since changed, the one who spent the money is still owed it.
  const managerId = creator?.role === "property_manager" ? expense.createdBy : property.managerId;
  const amount = toKobo(expense.amount);
  await tx.insert(ledgerEntries).values({
    landlordId: property.ownerId, managerId, propertyId: property.id, unitId: expense.unitId, entryDate: lagosDate(),
    kind: "expense", amount: fromKobo(amount), heldBy: expense.paidFrom,
    managerOwes: fromKobo(expense.paidFrom === "manager" && managerId ? -amount : ZERO),
    description: `${expense.description} (${lagosDate(expense.expenseDate)})`,
    sourceType: "expense", sourceId: expense.id, createdBy: actorId,
  });
}

/** A manager's expense waits for the landlord; a landlord's own needs no approval. Staff may need the company's check first. */
export async function createExpense(input: typeof expenses.$inferInsert, user: User): Promise<Expense> {
  return db.transaction(async (tx) => {
    const approved = user.role === "landlord", held = !withinLimit(input.amount);
    const [expense] = await tx.insert(expenses).values({
      ...input, createdBy: user.id, isDemo: false, paidBy: null,
      paidFrom: input.paidFrom ?? partyOf(user),
      status: approved ? "approved" : held ? "checking" : "pending", enteredBy: staffId(), checkedBy: held ? null : staffId(), approvedBy: approved ? user.id : null, decidedAt: approved ? new Date() : null, decisionReason: null,
    }).returning();
    if (approved) await postExpense(tx, expense, user.id);
    return expense;
  });
}

export async function decideExpense(id: string, approve: boolean, reason: string | undefined, landlordId: string): Promise<Expense> {
  return db.transaction(async (tx) => {
    const [expense] = await tx.update(expenses)
      .set({ status: approve ? "approved" : "rejected", approvedBy: approve ? landlordId : null, decidedAt: new Date(), decisionReason: reason ?? null })
      .where(and(eq(expenses.id, id), eq(expenses.status, "pending"))).returning();
    if (!expense) throw new FinanceError(409, "This expense has already been decided");
    if (approve) await postExpense(tx, expense, landlordId);
    return expense;
  });
}

/** The company's own check, before the landlord is asked. */
export async function checkExpense(id: string, approve: boolean, reason: string | undefined, userId: string): Promise<Expense> {
  return db.transaction(async (tx) => {
    const [expense] = await tx.select().from(expenses).where(eq(expenses.id, id)).for("update");
    if (expense?.status !== "checking") throw new FinanceError(409, "This expense has already been checked");
    requireWithinLimit(expense.amount);
    const [updated] = await tx.update(expenses)
      .set(approve ? { status: "pending", checkedBy: staffId() ?? userId } : { status: "rejected", decidedAt: new Date(), decisionReason: reason ?? null })
      .where(eq(expenses.id, id)).returning();
    return updated;
  });
}

/** A change by someone who can't confirm the amount, before or after it, goes back to be checked. */
export async function updatePendingExpense(id: string, updates: Partial<Expense>): Promise<Expense> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(expenses).where(eq(expenses.id, id)).for("update");
    if (before?.status !== "pending" && before?.status !== "checking") throw new FinanceError(409, "Only an expense waiting for approval can be changed. Cancel it and record a new one.");
    const held = staff() && !(withinLimit(before.amount) && withinLimit(updates.amount ?? before.amount));
    const [expense] = await tx.update(expenses).set({ ...updates, ...(held ? { status: "checking" as const, enteredBy: staffId(), checkedBy: null } : {}) }).where(eq(expenses.id, id)).returning();
    return expense;
  });
}

/** Whoever is out of pocket withdraws the claim, so neither side can erase the other's. */
export async function voidExpense(id: string, reason: string, user: User): Promise<Expense> {
  return db.transaction(async (tx) => {
    const [expense] = await tx.select().from(expenses).where(eq(expenses.id, id)).for("update");
    if (!expense || expense.isDemo || !["approved", "pending", "checking"].includes(expense.status)) throw new FinanceError(409, "This expense can't be cancelled");
    if ((expense.paidFrom ?? "landlord") !== partyOf(user)) throw new FinanceError(403, "Only the person who paid can cancel this expense");
    // Staff can take back their own entry while it waits. Anything further along is like confirming it.
    if (!(expense.status === "checking" && expense.enteredBy === staffId())) requireWithinLimit(expense.amount);
    const [updated] = await tx.update(expenses).set({ status: "voided", decisionReason: reason }).where(eq(expenses.id, id)).returning();
    const entries = await tx.select().from(ledgerEntries).where(and(eq(ledgerEntries.sourceType, "expense"), eq(ledgerEntries.sourceId, id), live()));
    await reverseEntries(tx, entries, reason, user.id);
    return updated;
  });
}

/** amount is what the landlord saw, so an estimate raised meanwhile isn't approved by accident. */
export async function approveRepairCost(id: string, amount: string, landlordId: string) {
  const [request] = await db.update(maintenanceRequests)
    .set({ approvedCost: amount, costApprovedBy: landlordId, costApprovedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(maintenanceRequests.id, id), eq(maintenanceRequests.costChecking, false), sql`${maintenanceRequests.estimatedCost} = ${amount}::numeric`)).returning();
  if (!request) throw new FinanceError(409, "The estimate has changed. Check the new amount and try again.");
  return request;
}

/** The company's check of a staff estimate. Refused, it goes back to what the landlord last approved. */
export async function checkRepairCost(id: string, amount: string, approve: boolean) {
  requireWithinLimit(amount);
  const [request] = await db.update(maintenanceRequests)
    .set({ costChecking: false, updatedAt: new Date(), ...(approve ? {} : { estimatedCost: sql`${maintenanceRequests.approvedCost}` }) })
    .where(and(eq(maintenanceRequests.id, id), eq(maintenanceRequests.costChecking, true), sql`${maintenanceRequests.estimatedCost} = ${amount}::numeric`)).returning();
  if (!request) throw new FinanceError(409, "The estimate has changed or has already been checked. Look again and try once more.");
  return request;
}

/** Landlords and tenants see the last agreed figure while the company checks a new one. */
export const hideUnchecked = <T extends { costChecking: boolean; estimatedCost: string | null; approvedCost: string | null }>(request: T): T =>
  (request.costChecking ? { ...request, estimatedCost: request.approvedCost, costChecking: false } : request);

export const repairNeedsApproval = (request: { estimatedCost: string | null; approvedCost: string | null }) =>
  !!request.estimatedCost && toKobo(request.estimatedCost) > toKobo(request.approvedCost ?? "0");

// ------------------------------------------------------------
// Balances, statements, settlements, invoices
// ------------------------------------------------------------

/** Ledger entries on a staff member's own properties. No condition for anyone else, or someone who sees the whole account. */
const onlyReach = () => {
  const context = staff();
  return context && (context.propertyIds.length ? or(isNull(ledgerEntries.propertyId), inArray(ledgerEntries.propertyId, context.propertyIds)) : sql`false`);
};

/**
 * What is owed covers every property, fee and payment between the company and
 * the landlord. Showing it to someone who can't see all of those would either
 * be wrong or give away what was kept from them.
 */
async function seesWholeAccount(companyId: string, landlordId: string) {
  const context = staff();
  if (!context) return true;
  if (!sees("fees") || !context.propertyIds.length) return false;
  const [[owned], [traded]] = await Promise.all([
    db.select({ id: properties.id }).from(properties).where(and(eq(properties.managerId, companyId), eq(properties.ownerId, landlordId), notInArray(properties.id, context.propertyIds))).limit(1),
    db.select({ id: ledgerEntries.id }).from(ledgerEntries)
      .where(and(eq(ledgerEntries.managerId, companyId), eq(ledgerEntries.landlordId, landlordId), notInArray(ledgerEntries.propertyId, context.propertyIds))).limit(1),
  ]);
  return !owned && !traded;
}

export async function getBalances(user: User) {
  const people = await getCounterparties(user);
  const mine = user.role === "landlord" ? ledgerEntries.landlordId : ledgerEntries.managerId;
  const other = user.role === "landlord" ? ledgerEntries.managerId : ledgerEntries.landlordId;
  const near = onlyReach();
  const whole = new Map(await Promise.all(people.map(async (person) => [person.id, await seesWholeAccount(user.id, person.id)] as const)));
  const rows = await db.select({
    id: other,
    managerOwes: sql<string>`SUM(${ledgerEntries.managerOwes})::text`,
    unassigned: sql<string>`COALESCE(SUM(${ledgerEntries.amount}) FILTER (WHERE ${ledgerEntries.kind} IN ('income', 'cleaning', 'deposit_kept') AND ${ledgerEntries.heldBy} IS NULL), 0)::text`,
  }).from(ledgerEntries).where(and(eq(mine, user.id), near)).groupBy(other);
  return people.map((person) => {
    const row = rows.find((candidate) => candidate.id === person.id);
    // unassigned: rent recorded before anyone agreed who collects it.
    return { counterpartyId: person.id, name: person.name, managerOwes: whole.get(person.id) ? row?.managerOwes ?? "0.00" : null, unassigned: row?.unassigned ?? "0.00" };
  });
}

/** What the company earns. A cleaning fee it keeps counts too. */
const FEE_KINDS: LedgerEntry["kind"][] = ["percent_fee", "fixed_fee", "manager_cleaning"];

export async function getStatement(user: User, counterpartyId: string | undefined, from: string, to: string) {
  if (user.role !== "landlord" && !counterpartyId) throw new FinanceError(400, "Choose a landlord");
  if (counterpartyId) await requireCounterparty(user, counterpartyId);
  const pair = counterpartyId ? pairFor(user, counterpartyId) : undefined;
  const whole = !pair || await seesWholeAccount(pair.managerId, pair.landlordId), seesFees = sees("fees");
  const scope = pair
    ? and(whole ? undefined : and(onlyReach(), isNotNull(ledgerEntries.propertyId)), seesFees ? undefined : notInArray(ledgerEntries.kind, FEE_KINDS), eq(ledgerEntries.landlordId, pair.landlordId), eq(ledgerEntries.managerId, pair.managerId))
    : eq(ledgerEntries.landlordId, user.id);
  const [[before], entries, [other]] = await Promise.all([
    db.select({ total: sql<string>`COALESCE(SUM(${ledgerEntries.managerOwes}), 0)::text` }).from(ledgerEntries)
      .where(and(scope, sql`${ledgerEntries.entryDate} < ${from}`)),
    db.select({ ...getTableColumns(ledgerEntries), propertyName: properties.name }).from(ledgerEntries)
      .leftJoin(properties, eq(ledgerEntries.propertyId, properties.id))
      .where(and(scope, sql`${ledgerEntries.entryDate} BETWEEN ${from} AND ${to}`))
      .orderBy(asc(ledgerEntries.entryDate), asc(ledgerEntries.position)),
    counterpartyId ? db.select({ name: users.name }).from(users).where(eq(users.id, counterpartyId)) : Promise.resolve([undefined]),
  ]);
  let balance = toKobo(before.total);
  const total = (keep: (entry: LedgerEntry) => boolean) => fromKobo(sum(entries.filter(keep).map((entry) => toKobo(entry.amount))));
  const isFee = (entry: LedgerEntry) => entry.kind === "percent_fee" || entry.kind === "fixed_fee";
  const byProperty = Array.from(new Set(entries.map((entry) => entry.propertyId).filter((id): id is string => !!id))).map((propertyId) => {
    const own = (test: (entry: LedgerEntry) => boolean) => total((entry) => entry.propertyId === propertyId && test(entry));
    const income = own(isIncome), fees = own(isFee), costs = own((entry) => entry.kind === "expense");
    return {
      propertyId, propertyName: entries.find((entry) => entry.propertyId === propertyId)?.propertyName ?? "",
      income, fees: seesFees ? fees : null, expenses: costs, net: seesFees ? fromKobo(toKobo(income) - toKobo(fees) - toKobo(costs)) : null,
    };
  });
  return {
    from, to, viewer: user.name, counterpartyName: other?.name ?? null,
    whole, opening: whole ? before.total : null,
    lines: entries.map((entry) => {
      balance += toKobo(entry.managerOwes);
      return {
        id: entry.id, date: entry.entryDate, kind: entry.kind, description: entry.description, propertyName: entry.propertyName,
        amount: entry.amount, heldBy: entry.heldBy, managerOwes: whole ? entry.managerOwes : null, balance: whole ? fromKobo(balance) : null,
      };
    }),
    closing: whole ? fromKobo(balance) : null,
    totals: {
      income: total(isIncome),
      heldByManager: total((entry) => isIncome(entry) && entry.heldBy === "manager"),
      heldByLandlord: total((entry) => isIncome(entry) && entry.heldBy === "landlord"),
      unassigned: total((entry) => isIncome(entry) && !entry.heldBy),
      fees: seesFees ? total(isFee) : null,
      expenses: total((entry) => entry.kind === "expense"),
    },
    byProperty,
  };
}

export async function listSettlements(user: User) {
  const [rows, people] = await Promise.all([
    db.select().from(settlements).where(eq(user.role === "landlord" ? settlements.landlordId : settlements.managerId, user.id))
      .orderBy(desc(settlements.createdAt)).limit(200),
    getCounterparties(user),
  ]);
  return rows.map((row) => ({
    ...row,
    counterpartyName: people.find((person) => person.id === (user.role === "landlord" ? row.managerId : row.landlordId))?.name ?? "",
    awaitingMe: row.status === "pending" && row.paidBy !== partyOf(user),
  }));
}

async function postSettlement(tx: Tx, row: typeof settlements.$inferSelect, actorId: string) {
  const amount = toKobo(row.amount);
  await tx.insert(ledgerEntries).values({
    landlordId: row.landlordId, managerId: row.managerId, entryDate: lagosDate(), kind: "settlement", amount: fromKobo(amount),
    managerOwes: fromKobo(row.paidBy === "manager" ? -amount : amount),
    description: `${row.paidBy === "manager" ? "Paid to landlord" : "Paid to manager"} on ${row.paidOn}${row.reference ? `, ref ${row.reference}` : ""}`,
    sourceType: "settlement", sourceId: row.id, createdBy: actorId,
  });
}

/** The receiver's word is enough; the payer's claim waits for the receiver. */
export async function recordSettlement(user: User, input: { counterpartyId: string; paidBy: Party; amount: string; paidOn: string; reference?: string }) {
  const { counterpartyId, ...values } = input;
  await requireCounterparty(user, counterpartyId);
  if (values.paidOn > lagosDate()) throw new FinanceError(400, "The payment date can't be in the future");
  const isReceiver = values.paidBy !== partyOf(user);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(settlements).values({
      ...values, ...pairFor(user, counterpartyId), recordedBy: user.id,
      ...(isReceiver ? { status: "confirmed" as const, decidedBy: user.id, decidedAt: new Date() } : {}),
    }).returning();
    if (isReceiver) await postSettlement(tx, row, user.id);
    return row;
  });
}

export async function decideSettlement(user: User, id: string, confirm: boolean) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(settlements).where(eq(settlements.id, id)).for("update");
    if (!row || (row.landlordId !== user.id && row.managerId !== user.id)) throw new FinanceError(404, "Payment not found");
    if (row.paidBy === partyOf(user)) throw new FinanceError(403, "The person who received the money has to confirm it");
    if (row.status !== "pending") throw new FinanceError(409, "This payment has already been answered");
    const [updated] = await tx.update(settlements)
      .set({ status: confirm ? "confirmed" : "rejected", decidedBy: user.id, decidedAt: new Date() })
      .where(eq(settlements.id, id)).returning();
    if (confirm) await postSettlement(tx, updated, user.id);
    return updated;
  });
}

const invoiceScope = (user: User) => eq(user.role === "landlord" ? feeInvoices.landlordId : feeInvoices.managerId, user.id);

export async function listFeeInvoices(user: User) {
  const [rows, people] = await Promise.all([
    db.select().from(feeInvoices).where(invoiceScope(user)).orderBy(desc(feeInvoices.number)).limit(200), getCounterparties(user),
  ]);
  return rows.map((row) => ({ ...row, counterpartyName: people.find((person) => person.id === (user.role === "landlord" ? row.managerId : row.landlordId))?.name ?? "" }));
}

export async function getFeeInvoice(user: User, id: string) {
  const [invoice] = await db.select().from(feeInvoices).where(and(eq(feeInvoices.id, id), invoiceScope(user)));
  if (!invoice) throw new FinanceError(404, "Invoice not found");
  const [items, people] = await Promise.all([
    db.select({ id: ledgerEntries.id, date: ledgerEntries.entryDate, description: ledgerEntries.description, amount: ledgerEntries.amount, propertyName: properties.name })
      .from(feeInvoiceItems).innerJoin(ledgerEntries, eq(feeInvoiceItems.ledgerEntryId, ledgerEntries.id))
      .leftJoin(properties, eq(ledgerEntries.propertyId, properties.id)).where(eq(feeInvoiceItems.invoiceId, id)).orderBy(asc(ledgerEntries.position)),
    db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, [invoice.landlordId, invoice.managerId])),
  ]);
  return { ...invoice, items, landlord: people.find((person) => person.id === invoice.landlordId), manager: people.find((person) => person.id === invoice.managerId) };
}

/** Bills every fee not yet on an invoice. The balance already includes these fees. */
export async function issueFeeInvoice(user: User, landlordId: string) {
  if (user.role !== "property_manager") throw new FinanceError(403, "Only the manager can issue a fee invoice");
  await requireCounterparty(user, landlordId);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(727402, hashtext(${`${user.id}:${landlordId}`}))`);
    const fees = await tx.select().from(ledgerEntries).where(and(
      eq(ledgerEntries.landlordId, landlordId), eq(ledgerEntries.managerId, user.id), inArray(ledgerEntries.kind, ["percent_fee", "fixed_fee"]),
      sql`NOT EXISTS (SELECT 1 FROM fee_invoice_items i WHERE i.ledger_entry_id = ${ledgerEntries.id})`,
    ));
    const total = sum(fees.map((entry) => toKobo(entry.amount)));
    if (total <= ZERO) throw new FinanceError(400, "There are no new fees to invoice");
    const [invoice] = await tx.insert(feeInvoices).values({ landlordId, managerId: user.id, total: fromKobo(total), issuedOn: lagosDate() }).returning();
    await tx.insert(feeInvoiceItems).values(fees.map((entry) => ({ ledgerEntryId: entry.id, invoiceId: invoice.id })));
    return invoice;
  });
}
