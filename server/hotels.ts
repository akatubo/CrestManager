import { and, asc, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { db } from "./db.js";
import { FinanceError, OVER_LIMIT, collectorFor, currentTerms, live, reverseEntries, type NewEntry, type Tx } from "./finance.js";
import { hotelCodes, hotelDays, hotelPayouts, ledgerEntries, properties, rentReminders, type HotelDay, type Property, type User } from "../shared/schema.js";
import { managedBy, may, sees, withinLimit } from "./team-context.js";
import { addDays, addMonths, fromKobo, lagosDate, percentOf, toKobo } from "../shared/rent.js";
import { dayName, nightsBetween } from "../shared/shortlet.js";
import { checkDay, eachDay, nairaText, totalDays, type Category, type DayFigures, type Ledgers, type ManagerFigures, type Transaction } from "../shared/hotel.js";

const ZERO = BigInt(0);
const mine = (user: User) => (user.role === "landlord" ? eq(properties.ownerId, user.id) : managedBy(user.id));

/** A hotel, a building with hotel rooms in it, or one that used to be and still has records. */
const isHotel = sql`(${properties.propertyType} = 'hotel'
  OR EXISTS (SELECT 1 FROM units u WHERE u.property_id = ${properties.id} AND u.rental_type = 'hotel')
  OR EXISTS (SELECT 1 FROM hotel_days d WHERE d.property_id = ${properties.id})
  OR EXISTS (SELECT 1 FROM hotel_payouts o WHERE o.property_id = ${properties.id}))`;

/** The manager keeps the figures. A landlord only does so when there is no manager. */
const keepsFigures = (user: User, property: Property) => (property.managerId ? property.managerId === user.id : property.ownerId === user.id);
const canEdit = (user: User, property: Property) => may("hotels") && keepsFigures(user, property);

async function getHotel(tx: Tx | typeof db, user: User, id: string): Promise<Property> {
  const [property] = await tx.select().from(properties).where(and(eq(properties.id, id), mine(user), isHotel));
  if (!property) throw new FinanceError(404, "Hotel not found");
  return property;
}

/** Locked, so two people saving figures or payouts for one hotel take turns. */
async function lockHotel(tx: Tx, user: User, id: string) {
  await tx.select({ id: properties.id }).from(properties).where(eq(properties.id, id)).for("update");
  return getHotel(tx, user, id);
}

async function requireEditor(tx: Tx, user: User, id: string) {
  const property = await lockHotel(tx, user, id);
  if (!canEdit(user, property)) throw new FinanceError(403, "Only the manager can change the hotel's figures");
  return property;
}

const figures = ({ propertyId, updatedBy, updatedAt, ...day }: HotelDay): DayFigures => day;
const daysIn = (tx: Tx | typeof db, propertyId: string, from: string, to: string) =>
  tx.select().from(hotelDays).where(and(eq(hotelDays.propertyId, propertyId), gte(hotelDays.day, from), lte(hotelDays.day, to))).orderBy(asc(hotelDays.day));
const codesOf = (tx: Tx | typeof db, propertyId: string) =>
  tx.select({ code: hotelCodes.code, description: hotelCodes.description, category: hotelCodes.category }).from(hotelCodes)
    .where(eq(hotelCodes.propertyId, propertyId)).orderBy(asc(hotelCodes.code));
const categoriesOf = (codes: { code: string; category: Category }[]) => new Map(codes.map((row) => [row.code, row.category]));

// ------------------------------------------------------------
// Daily figures
// ------------------------------------------------------------

/** Days with no figures, from the first one saved up to yesterday. */
async function missingDays(propertyId: string, today = lagosDate()): Promise<string[]> {
  const rows = await db.select({ day: hotelDays.day }).from(hotelDays).where(eq(hotelDays.propertyId, propertyId)).orderBy(asc(hotelDays.day));
  if (!rows.length) return [];
  const saved = new Set(rows.map((row) => row.day));
  return eachDay(rows[0].day, addDays(today, -1)).filter((day) => !saved.has(day));
}

export type DayInput = { manager?: ManagerFigures; transactions?: Transaction[]; ledgers?: Ledgers; codes?: { code: string; category: Category }[]; confirmed?: boolean };

/**
 * Saves a day, or lists what looks wrong so the person can check first. Each
 * report replaces only its own part, so they can arrive at different times.
 */
export async function saveDay(user: User, id: string, day: string, input: DayInput) {
  if (day > lagosDate()) throw new FinanceError(400, "The day can't be in the future");
  return db.transaction(async (tx) => {
    const property = await requireEditor(tx, user, id);
    const [[saved], [before]] = await Promise.all([daysIn(tx, id, day, day), daysIn(tx, id, addDays(day, -1), addDays(day, -1))]);
    const manager = input.manager ?? saved;
    if (!manager) throw new FinanceError(400, "Add the manager report for this day first. It has the rooms and room revenue.");
    if (manager.sold > manager.rooms) throw new FinanceError(400, "More rooms are occupied than the hotel has");
    if (manager.outOfOrder > manager.rooms) throw new FinanceError(400, "More rooms are out of order than the hotel has");
    const { rooms, outOfOrder, sold, roomRevenue, arrivals, departures, stayovers, noShows, cancellations } = manager;
    const next: DayFigures = {
      day, rooms, outOfOrder, sold, roomRevenue, arrivals, departures, stayovers, noShows, cancellations,
      transactions: input.transactions ?? saved?.transactions ?? null, ledgers: input.ledgers ?? saved?.ledgers ?? null,
    };

    const categories = categoriesOf(await codesOf(tx, id));
    const fresh = (input.codes ?? []).filter((row) => !categories.has(row.code) && input.transactions?.some((line) => line.code === row.code));
    for (const row of fresh) categories.set(row.code, row.category);
    const unknown = (input.transactions ?? []).filter((row) => !categories.has(row.code));
    if (unknown.length) throw new FinanceError(400, `Say what these codes mean first: ${unknown.slice(0, 5).map((row) => `${row.code} ${row.description}`).join(", ")}${unknown.length > 5 ? ` and ${unknown.length - 5} more` : ""}`);

    const problems = checkDay(next, categories, before && figures(before));
    if (sold > 0) {
      const [same] = await tx.select({ day: hotelDays.day }).from(hotelDays).where(and(
        eq(hotelDays.propertyId, id), sql`${hotelDays.day} <> ${day}`, eq(hotelDays.sold, sold), eq(hotelDays.roomRevenue, roomRevenue))).orderBy(desc(hotelDays.day)).limit(1);
      if (same) problems.push(`Rooms and room revenue are exactly the same as ${dayName(same.day)}. Check that this is the right day's report.`);
    }
    if (problems.length && !input.confirmed) return { saved: false as const, problems };

    if (fresh.length) {
      await tx.insert(hotelCodes).values(fresh.map((row) => ({ propertyId: id, ...row, description: input.transactions!.find((line) => line.code === row.code)!.description })));
    }
    const values = { ...next, updatedBy: user.id, updatedAt: new Date() };
    await tx.insert(hotelDays).values({ propertyId: id, ...values }).onConflictDoUpdate({ target: [hotelDays.propertyId, hotelDays.day], set: values });
    // The landlord relies on these, so a change to one already saved isn't silent.
    const changed = !!saved && (toKobo(saved.roomRevenue) !== toKobo(roomRevenue) || saved.sold !== sold || saved.rooms !== rooms || saved.outOfOrder !== outOfOrder
      || (!!saved.transactions && !!input.transactions && JSON.stringify(totalDays([figures(saved)], categories)) !== JSON.stringify(totalDays([next], categories))));
    return { saved: true as const, changed, property };
  });
}

/** For figures saved against the wrong date. */
export async function removeDay(user: User, id: string, day: string) {
  return db.transaction(async (tx) => {
    const property = await requireEditor(tx, user, id);
    const [row] = await tx.delete(hotelDays).where(and(eq(hotelDays.propertyId, id), eq(hotelDays.day, day))).returning();
    if (!row) throw new FinanceError(404, "There are no figures for that day");
    return { property };
  });
}

/** Reports are worked out from this each time, so a correction applies to past days too. */
export async function saveCodes(user: User, id: string, codes: { code: string; category: Category }[]) {
  return db.transaction(async (tx) => {
    await requireEditor(tx, user, id);
    for (const { code, category } of codes) {
      await tx.update(hotelCodes).set({ category }).where(and(eq(hotelCodes.propertyId, id), eq(hotelCodes.code, code)));
    }
    return codesOf(tx, id);
  });
}

// ------------------------------------------------------------
// Payouts
// ------------------------------------------------------------

export type PayoutInput = { periodFrom: string; periodTo: string; paidOn: string; revenue: string; deductions: string; deductionsNote?: string; reference?: string; confirmed?: boolean };
const periodOf = (row: { periodFrom: string; periodTo: string }) => (row.periodFrom === row.periodTo ? dayName(row.periodFrom) : `${dayName(row.periodFrom)} to ${dayName(row.periodTo)}`);

/** What the daily reports say the hotel made, before tax, and whether every day is there. */
async function reported(tx: Tx | typeof db, id: string, from: string, to: string) {
  const [days, codes] = await Promise.all([daysIn(tx, id, from, to), codesOf(tx, id)]);
  const totals = totalDays(days.map(figures), categoriesOf(codes));
  return { revenue: totals.revenue, missing: nightsBetween(from, to) + 1 - days.length };
}

/** The only hotel record that changes what the manager and landlord owe each other. */
export async function recordPayout(user: User, id: string, input: PayoutInput) {
  const { confirmed, ...values } = input, today = lagosDate();
  if (values.periodTo < values.periodFrom) throw new FinanceError(400, "The last day must be on or after the first");
  if (nightsBetween(values.periodFrom, values.periodTo) > 366) throw new FinanceError(400, "A payout can cover up to a year");
  if (values.periodTo > today || values.paidOn > today) throw new FinanceError(400, "The dates can't be in the future");
  const amount = toKobo(values.revenue) - toKobo(values.deductions);
  if (amount <= ZERO) throw new FinanceError(400, "The deductions must be less than the revenue");
  if (!withinLimit(amount)) throw new FinanceError(403, OVER_LIMIT);
  if (toKobo(values.deductions) > ZERO && !values.deductionsNote) throw new FinanceError(400, "Say what the deductions were for");
  return db.transaction(async (tx) => {
    const property = await lockHotel(tx, user, id);
    const problems: string[] = [];
    const overlapping = await tx.select().from(hotelPayouts).where(and(
      eq(hotelPayouts.propertyId, id), eq(hotelPayouts.status, "completed"), lte(hotelPayouts.periodFrom, values.periodTo), gte(hotelPayouts.periodTo, values.periodFrom)));
    for (const row of overlapping) problems.push(`A payout of ${nairaText(row.amount)} is already recorded for ${periodOf(row)}`);
    const report = await reported(tx, id, values.periodFrom, values.periodTo);
    if (!report.missing && toKobo(report.revenue) !== toKobo(values.revenue)) problems.push(`The daily reports show revenue of ${nairaText(report.revenue)} for these dates, not ${nairaText(values.revenue)}`);
    if (problems.length && !confirmed) return { saved: false as const, problems };

    const terms = await currentTerms(tx, null, property);
    const heldBy = terms ? await collectorFor(tx, terms, id, "") : property.managerId ? null : "landlord";
    const [payout] = await tx.insert(hotelPayouts).values({ ...values, propertyId: id, amount: fromKobo(amount), heldBy, recordedBy: user.id }).returning();
    const base = {
      landlordId: property.ownerId, managerId: property.managerId, propertyId: id, agreementId: terms?.id, entryDate: today,
      sourceType: "hotel_payout" as const, sourceId: payout.id, createdBy: user.id,
    };
    const entries: NewEntry[] = [{
      ...base, kind: "income", amount: fromKobo(amount), heldBy, managerOwes: fromKobo(heldBy === "manager" ? amount : ZERO),
      description: `Hotel payout, ${periodOf(payout)}`,
    }];
    if (terms) {
      const fee = percentOf(amount, terms.hotelFeePercent), fixed = toKobo(terms.hotelFeeFixed);
      if (fee > ZERO) entries.push({ ...base, kind: "percent_fee", amount: fromKobo(fee), managerOwes: fromKobo(-fee), description: `Management fee ${Number(terms.hotelFeePercent)}%, hotel payout ${periodOf(payout)}` });
      if (fixed > ZERO) entries.push({ ...base, kind: "fixed_fee", amount: fromKobo(fixed), managerOwes: fromKobo(-fixed), description: `Fixed management fee, hotel payout ${periodOf(payout)}` });
    }
    await tx.insert(ledgerEntries).values(entries);
    return { saved: true as const, payout, property };
  });
}

/** The record stays, and the ledger is corrected with matching entries. */
export async function reversePayout(user: User, payoutId: string, reason: string) {
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ propertyId: hotelPayouts.propertyId }).from(hotelPayouts).where(eq(hotelPayouts.id, payoutId));
    const property = found && await lockHotel(tx, user, found.propertyId).catch(() => undefined);
    if (!property) throw new FinanceError(404, "Payout not found");
    const [payout] = await tx.update(hotelPayouts).set({ status: "reversed", reversedBy: user.id, reversedAt: new Date(), reversalReason: reason })
      .where(and(eq(hotelPayouts.id, payoutId), eq(hotelPayouts.status, "completed"))).returning();
    if (!payout) throw new FinanceError(409, "This payout has already been reversed");
    if (!withinLimit(payout.amount)) throw new FinanceError(403, OVER_LIMIT);
    const entries = await tx.select().from(ledgerEntries).where(and(eq(ledgerEntries.sourceType, "hotel_payout"), eq(ledgerEntries.sourceId, payoutId), live()));
    await reverseEntries(tx, entries, reason, user.id);
    return { payout, property };
  });
}

// ------------------------------------------------------------
// Reading
// ------------------------------------------------------------

export async function listHotels(user: User) {
  const hotels = await db.select().from(properties).where(and(mine(user), isHotel)).orderBy(asc(properties.name));
  const today = lagosDate(), month = `${today.slice(0, 7)}-01`;
  return Promise.all(hotels.map(async (property) => {
    const [days, codes, missing, [last]] = await Promise.all([
      daysIn(db, property.id, month, today), codesOf(db, property.id), missingDays(property.id, today),
      db.select({ day: sql<string | null>`MAX(${hotelDays.day})::text` }).from(hotelDays).where(eq(hotelDays.propertyId, property.id)),
    ]);
    return { id: property.id, name: property.name, lastDay: last.day, missing: missing.length, month: totalDays(days.map(figures), categoriesOf(codes)) };
  }));
}

/** Without a month, shows the one with the latest figures. */
export async function getHotelMonth(user: User, id: string, chosen?: string) {
  const property = await getHotel(db, user, id);
  const [latest] = chosen ? [] : await db.select({ day: hotelDays.day }).from(hotelDays).where(eq(hotelDays.propertyId, id)).orderBy(desc(hotelDays.day)).limit(1);
  const month = `${chosen ?? (latest?.day ?? lagosDate()).slice(0, 7)}-01`;
  const [days, codes, missing, payouts] = await Promise.all([
    daysIn(db, id, month, addDays(addMonths(month, 1), -1)), codesOf(db, id), missingDays(id),
    db.select().from(hotelPayouts).where(eq(hotelPayouts.propertyId, id)).orderBy(desc(hotelPayouts.periodFrom), desc(hotelPayouts.createdAt)).limit(100),
  ]);
  const categories = categoriesOf(codes);
  return {
    hotel: { id, name: property.name, hasManager: !!property.managerId, canEdit: canEdit(user, property) },
    month: month.slice(0, 7), codes, missing: { count: missing.length, first: missing.slice(0, 10) }, payouts,
    total: totalDays(days.map(figures), categories),
    days: days.map((row) => ({ ...figures(row), totals: totalDays([figures(row)], categories) })),
  };
}

/** For filling in the payout form. */
export async function getReported(user: User, id: string, from: string, to: string) {
  await getHotel(db, user, id);
  if (to < from || nightsBetween(from, to) > 366) throw new FinanceError(400, "Choose up to a year, with the end on or after the start");
  return reported(db, id, from, to);
}

export async function getHotelReport(user: User, id: string, from: string, to: string) {
  if (to < from || nightsBetween(from, to) > 366) throw new FinanceError(400, "Choose up to a year, with the end on or after the start");
  const property = await getHotel(db, user, id);
  const [rows, codes, payouts] = await Promise.all([
    daysIn(db, id, from, to), codesOf(db, id),
    db.select({ amount: ledgerEntries.amount, kind: ledgerEntries.kind, month: sql<string>`to_char(${ledgerEntries.entryDate}, 'YYYY-MM')` }).from(ledgerEntries)
      .where(and(eq(ledgerEntries.propertyId, id), eq(ledgerEntries.sourceType, "hotel_payout"), gte(ledgerEntries.entryDate, from), lte(ledgerEntries.entryDate, to))),
  ]);
  const categories = categoriesOf(codes), days = rows.map(figures);
  const money = (month?: string) => {
    const of = (income: boolean) => fromKobo(payouts.filter((row) => (!month || row.month === month) && (row.kind === "income") === income).reduce((total, row) => total + toKobo(row.amount), ZERO));
    return { paidOut: of(true), fees: sees("fees") ? of(false) : null };
  };
  const months: string[] = [];
  for (let month = `${from.slice(0, 7)}-01`; month <= to; month = addMonths(month, 1)) months.push(month.slice(0, 7));
  const last = [...days].reverse().find((day) => day.ledgers);
  return {
    hotel: { id, name: property.name }, from, to, total: { ...totalDays(days, categories), ...money() },
    byMonth: months.map((month) => ({ month, ...totalDays(days.filter((day) => day.day.startsWith(month)), categories), ...money(month) })),
    ledgers: last ? { day: last.day, balances: last.ledgers! } : null,
  };
}

// ------------------------------------------------------------
// Reminders
// ------------------------------------------------------------

const GRACE_DAYS = 2;

/** Hotels whose figures have stopped or have a gap. Each gap is reported once. */
export async function claimMissingDays(today = lagosDate()) {
  const hotels = await db.select({ property: properties, last: sql<string>`MAX(${hotelDays.day})::text` }).from(hotelDays)
    .innerJoin(properties, eq(hotelDays.propertyId, properties.id)).where(lt(hotelDays.day, today)).groupBy(properties.id);
  const found: { property: Property; message: string; key: string }[] = [];
  for (const { property } of hotels) {
    const missing = (await missingDays(property.id, today)).filter((day) => day <= addDays(today, -GRACE_DAYS));
    if (!missing.length) continue;
    const key = `hotel:${property.id}:${missing[0]}`;
    const [claimed] = await db.insert(rentReminders).values({ key }).onConflictDoNothing().returning();
    if (claimed) found.push({ property, key, message: `${property.name}: no figures for ${dayName(missing[0])}${missing.length > 1 ? ` and ${missing.length - 1} more day${missing.length > 2 ? "s" : ""}` : ""}` });
  }
  return found;
}
