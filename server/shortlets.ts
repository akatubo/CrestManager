import { and, asc, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { db } from "./db.js";
import { FinanceError, collectorFor, currentTerms, live, partyOf, requireWithinLimit, reverseEntries, sum, type NewEntry, type Party, type Tx } from "./finance.js";
import {
  bookingMoney, bookingNights, bookings, calendarFeeds, ledgerEntries, maintenanceRequests, properties, propertyStaffAssignments,
  shortletSettings, units, users,
  type Booking, type BookingMoney, type Property, type ShortletSettings, type Unit, type User,
} from "../shared/schema.js";
import { hiddenFromLandlord, managedBy, staff, staffId, withinLimit } from "./team-context.js";
import { addDays, fromKobo, lagosDate, percentOf, toKobo } from "../shared/rent.js";
import { dayName, eachNight, nightsBetween, quote } from "../shared/shortlet.js";
import { placeOf, unitName } from "../shared/places.js";

const ZERO = BigInt(0);
const ACTIVE: Booking["status"][] = ["booked", "checked_in", "checked_out"];
const naira = (kobo: bigint) => `₦${Number(fromKobo(kobo)).toLocaleString("en-NG")}`;
const min = (a: bigint, b: bigint) => (a < b ? a : b);

type Place = { unit: Unit; property: Property; settings: ShortletSettings };

export const defaultSettings = (unitId: string): ShortletSettings => ({
  unitId, weeklyRate: null, weekendRate: null, cleaningFee: "0.00", cleaningFeeTo: "manager", deposit: "0.00",
  minNights: 1, maxGuests: 2, checkInTime: "14:00", checkOutTime: "12:00", cleanerId: null,
});

const mine = (user: User) => (user.role === "landlord" ? eq(properties.ownerId, user.id) : managedBy(user.id));

/** The unit, if this landlord or manager may work with it. */
async function getPlace(tx: Tx | typeof db, user: User, unitId: string): Promise<Place> {
  const [row] = await tx.select({ unit: units, property: properties, settings: shortletSettings }).from(units)
    .innerJoin(properties, eq(units.propertyId, properties.id)).leftJoin(shortletSettings, eq(shortletSettings.unitId, units.id))
    .where(and(eq(units.id, unitId), mine(user)));
  if (!row) throw new FinanceError(404, "Unit not found");
  return { ...row, settings: row.settings ?? defaultSettings(unitId) };
}

async function getShortlet(tx: Tx | typeof db, user: User, unitId: string) {
  const place = await getPlace(tx, user, unitId);
  if (place.unit.rentalType !== "shortlet") throw new FinanceError(409, "This unit isn't set up for shortlets");
  return place;
}

/** Locked, so two people acting on one booking take turns. */
async function lockBooking(tx: Tx, user: User, id: string) {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
  if (!booking) throw new FinanceError(404, "Booking not found");
  const place = await getPlace(tx, user, booking.unitId).catch(() => { throw new FinanceError(404, "Booking not found"); });
  return { booking, ...place };
}

// ------------------------------------------------------------
// Dates
// ------------------------------------------------------------

/** Claims every night or none. The primary key settles any race. */
async function claimNights(tx: Tx, booking: Pick<Booking, "id" | "unitId" | "checkIn" | "checkOut">) {
  const nights = eachNight(booking.checkIn, booking.checkOut);
  const rows = await tx.insert(bookingNights).values(nights.map((night) => ({ unitId: booking.unitId, night, bookingId: booking.id })))
    .onConflictDoNothing().returning({ night: bookingNights.night });
  if (rows.length === nights.length) return;
  const free = new Set(rows.map((row) => row.night));
  const taken = nights.filter((night) => !free.has(night));
  throw new FinanceError(409, `These dates are already taken: ${taken.slice(0, 5).map(dayName).join(", ")}${taken.length > 5 ? ` and ${taken.length - 5} more` : ""}`);
}

const releaseNights = (tx: Tx, bookingId: string, from?: string) =>
  tx.delete(bookingNights).where(and(eq(bookingNights.bookingId, bookingId), from ? gte(bookingNights.night, from) : undefined));

const MAX_NIGHTS = 730;
function checkDates(checkIn: string, checkOut: string) {
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) throw new FinanceError(400, "Check-out must be after check-in");
  if (nights > MAX_NIGHTS) throw new FinanceError(400, "A booking can't be longer than two years");
  return nights;
}

export type BookingInput = {
  unitId: string; kind: Booking["kind"]; checkIn: string; checkOut: string;
  guestName?: string | null; guestPhone?: string | null; guestEmail?: string | null; guests?: number;
  source?: Booking["source"]; sourceReference?: string | null;
  accommodation?: string; cleaningFee?: string; deposit?: string; notes?: string | null;
};

function checkStay(settings: ShortletSettings, nights: number, guests: number) {
  if (guests > settings.maxGuests) throw new FinanceError(400, `This unit takes up to ${settings.maxGuests} guests`);
  if (nights < settings.minNights) throw new FinanceError(400, `This unit has a minimum stay of ${settings.minNights} nights`);
}

export async function createBooking(user: User, input: BookingInput): Promise<{ booking: Booking } & Place> {
  return db.transaction(async (tx) => {
    const place = await getShortlet(tx, user, input.unitId);
    const { unit, property, settings } = place;
    const nights = checkDates(input.checkIn, input.checkOut);
    const guest = input.kind === "guest";
    if (guest) checkStay(settings, nights, input.guests ?? 1);
    const [booking] = await tx.insert(bookings).values({
      unitId: unit.id, propertyId: property.id, kind: input.kind, checkIn: input.checkIn, checkOut: input.checkOut, notes: input.notes, createdBy: user.id,
      ...(guest ? {
        guestName: input.guestName, guestPhone: input.guestPhone, guestEmail: input.guestEmail, guests: input.guests ?? 1,
        source: input.source ?? "direct", sourceReference: input.sourceReference,
        accommodation: input.accommodation ?? quote({ nightly: unit.rentAmount, weekly: settings.weeklyRate, weekend: settings.weekendRate }, input.checkIn, input.checkOut),
        cleaningFee: input.cleaningFee ?? settings.cleaningFee, cleaningFeeTo: settings.cleaningFeeTo, deposit: input.deposit ?? settings.deposit,
      } : {}),
    }).returning();
    await claimNights(tx, booking);
    return { booking, ...place };
  });
}

export type BookingChanges = Partial<Omit<BookingInput, "unitId" | "kind">>;

export async function updateBooking(user: User, id: string, changes: BookingChanges): Promise<Booking> {
  return db.transaction(async (tx) => {
    const { booking, settings } = await lockBooking(tx, user, id);
    if (booking.status === "cancelled" || booking.status === "no_show") throw new FinanceError(409, "This booking has ended and can't be changed");
    const next = { ...booking, ...changes };
    const moved = next.checkIn !== booking.checkIn || next.checkOut !== booking.checkOut;
    const nights = checkDates(next.checkIn, next.checkOut);
    if (moved) {
      if (booking.feedId) throw new FinanceError(409, "These dates come from the booking site. Change them there.");
      if (booking.status === "checked_out") throw new FinanceError(409, "The guest has already checked out");
      if (booking.status === "checked_in" && next.checkIn !== booking.checkIn) throw new FinanceError(409, "The guest has already checked in, so only the check-out date can change");
      if (booking.status === "checked_in" && next.checkOut < lagosDate()) throw new FinanceError(400, "The new check-out date is in the past");
    }
    if (booking.kind === "guest" && (moved || next.guests !== booking.guests)) checkStay(settings, moved ? nights : settings.minNights, next.guests);
    const [updated] = await tx.update(bookings).set({ ...changes, updatedAt: new Date() }).where(eq(bookings.id, id)).returning();
    if (moved) {
      await releaseNights(tx, id);
      await claimNights(tx, updated);
    }
    return updated;
  });
}

// ------------------------------------------------------------
// Arrivals, departures and cleaning
// ------------------------------------------------------------

export type StayAction = "check_in" | "check_out" | "cancel" | "no_show";

const cleaningWaiting = (unitIds: string[]) => and(
  inArray(maintenanceRequests.unitId, unitIds), sql`${maintenanceRequests.bookingId} IS NOT NULL`,
  sql`${maintenanceRequests.status} NOT IN ('completed', 'closed')`,
);

export async function changeStay(user: User, id: string, action: StayAction, reason?: string) {
  return db.transaction(async (tx) => {
    const { booking, unit, property, settings } = await lockBooking(tx, user, id);
    const today = lagosDate();
    const expected: Booking["status"] = action === "check_out" ? "checked_in" : "booked";
    if (booking.status !== expected) throw new FinanceError(409, "This booking has already moved on. Refresh to see where it is now.");
    if (booking.kind === "block" && action !== "cancel") throw new FinanceError(409, "Closed dates don't have a guest");
    const set = async (values: Partial<Booking>) =>
      (await tx.update(bookings).set({ ...values, updatedAt: new Date() }).where(eq(bookings.id, id)).returning())[0];

    if (action === "check_in") {
      if (today < booking.checkIn) throw new FinanceError(409, "This stay hasn't started. Change the check-in date if the guest is early.");
      if (today >= booking.checkOut) throw new FinanceError(409, "This stay's dates have passed. Change them first if the guest is arriving now.");
      const [staying] = await tx.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.unitId, unit.id), eq(bookings.status, "checked_in"))).limit(1);
      if (staying) throw new FinanceError(409, "The previous guest hasn't been checked out");
      const [dirty] = await tx.select({ id: maintenanceRequests.id }).from(maintenanceRequests).where(cleaningWaiting([unit.id])).limit(1);
      if (dirty) throw new FinanceError(409, "The unit hasn't been cleaned yet. Mark it ready first.");
      await tx.update(units).set({ status: "occupied" }).where(eq(units.id, unit.id));
      return { booking: await set({ status: "checked_in" }), unit, property, cleanerId: null };
    }

    if (action === "check_out") {
      // Leaving early frees the nights that are left.
      const left = today < booking.checkOut ? (today > booking.checkIn ? today : addDays(booking.checkIn, 1)) : booking.checkOut;
      if (left < booking.checkOut) await releaseNights(tx, id, left);
      await tx.update(units).set({ status: "vacant" }).where(eq(units.id, unit.id));
      const [cleaner] = settings.cleanerId
        ? await tx.select({ id: propertyStaffAssignments.staffId }).from(propertyStaffAssignments)
            .where(and(eq(propertyStaffAssignments.propertyId, property.id), eq(propertyStaffAssignments.staffId, settings.cleanerId)))
        : [];
      await tx.insert(maintenanceRequests).values({
        unitId: unit.id, propertyId: property.id, requestedBy: user.id, bookingId: id,
        assignedTo: cleaner?.id, assignedAt: cleaner ? new Date() : null,
        title: `Clean ${unitName(unit.unitNumber)}`, description: "The guest has checked out. Clean the unit and check for damage.",
        category: "cleaning", priority: "high", location: `${property.name}, ${placeOf(property)}`,
      });
      return { booking: await set({ status: "checked_out", checkOut: left }), unit, property, cleanerId: cleaner?.id ?? null };
    }

    if (action === "no_show" && today < booking.checkIn) throw new FinanceError(409, "The guest isn't due yet. Cancel the booking instead.");
    await releaseNights(tx, id);
    return { booking: await set({ status: action === "cancel" ? "cancelled" : "no_show", cancelReason: reason }), unit, property, cleanerId: null };
  });
}

/** For a manager or landlord who has seen that the unit is clean. */
export async function markReady(user: User, unitId: string) {
  await getShortlet(db, user, unitId);
  const now = new Date();
  await db.update(maintenanceRequests)
    .set({ status: "completed", completedAt: now, completionNotes: `Marked ready by ${user.name}`, updatedAt: now, updatedBy: user.id })
    .where(cleaningWaiting([unitId]));
  return { ready: true };
}

// ------------------------------------------------------------
// Money
// ------------------------------------------------------------

/** What a booking's money adds up to. */
export function moneyTotals(booking: Booking, rows: BookingMoney[]) {
  const add = (type: BookingMoney["type"], status: BookingMoney["status"], field: "amount" | "accommodation" | "cleaning" = "amount") =>
    sum(rows.filter((row) => row.type === type && row.status === status).map((row) => toKobo(row[field])));
  const paid = add("payment", "completed"), refunded = add("refund", "completed"), refundPending = add("refund", "pending");
  const total = toKobo(booking.accommodation) + toKobo(booking.cleaningFee);
  const depositPaid = add("deposit", "completed");
  const depositHeld = depositPaid - add("deposit_return", "completed") - add("deposit_keep", "completed");
  const keepPending = add("deposit_keep", "pending");
  const cancelled = booking.status === "cancelled";
  // Recorded by staff and not yet checked. It doesn't count, but it can't be spent or paid twice either.
  const refundChecking = add("refund", "checking"), depositOutChecking = add("deposit_return", "checking") + add("deposit_keep", "checking");
  return {
    paymentChecking: add("payment", "checking"), depositChecking: add("deposit", "checking"), refundChecking, depositOutChecking,
    total, paid, refunded, refundPending,
    // A refund is a price reduction, so it doesn't make the guest owe again.
    due: cancelled || paid >= total ? ZERO : total - paid,
    refundable: paid - refunded - refundPending - refundChecking,
    accommodationPaid: add("payment", "completed", "accommodation"),
    accommodationNet: add("payment", "completed", "accommodation") - add("refund", "completed", "accommodation"),
    cleaningNet: add("payment", "completed", "cleaning") - add("refund", "completed", "cleaning"),
    depositHeld, keepPending,
    depositFree: depositHeld - keepPending - depositOutChecking,
    depositDue: cancelled || depositPaid >= toKobo(booking.deposit) ? ZERO : toKobo(booking.deposit) - depositPaid,
  };
}

const moneyFor = (tx: Tx | typeof db, bookingId: string) =>
  tx.select().from(bookingMoney).where(eq(bookingMoney.bookingId, bookingId)).orderBy(asc(bookingMoney.createdAt));

type Locked = Awaited<ReturnType<typeof lockBooking>>;

/** Fixes the terms on the booking the first time money moves, and says who holds it. */
async function holder(tx: Tx, { booking, property, unit }: Locked) {
  const terms = await currentTerms(tx, booking.agreementId, property);
  if (terms && terms.id !== booking.agreementId) await tx.update(bookings).set({ agreementId: terms.id }).where(eq(bookings.id, booking.id));
  const heldBy: Party | null = terms ? await collectorFor(tx, terms, property.id, unit.id) : property.managerId ? null : "landlord";
  return { terms, heldBy };
}

const label = (booking: Booking, unit: Unit) => `${unitName(unit.unitNumber)}, ${dayName(booking.checkIn)} to ${dayName(booking.checkOut)}`;

/** Writes one confirmed payment, refund or kept deposit to the ledger. */
async function post(tx: Tx, locked: Locked, row: BookingMoney, actorId: string) {
  const { booking, unit, property } = locked;
  if (row.type === "deposit" || row.type === "deposit_return") return; // the guest's money, not income
  const { terms } = await holder(tx, locked);
  const base = {
    landlordId: property.ownerId, managerId: property.managerId, propertyId: property.id, unitId: unit.id, bookingId: booking.id,
    agreementId: terms?.id, entryDate: lagosDate(), sourceType: "booking" as const, sourceId: row.id, createdBy: actorId,
  };
  const forManager = row.heldBy === "manager", place = label(booking, unit);
  if (row.type === "deposit_keep") {
    const amount = toKobo(row.amount);
    await tx.insert(ledgerEntries).values({ ...base, kind: "deposit_kept", amount: fromKobo(amount), heldBy: row.heldBy, managerOwes: fromKobo(forManager ? amount : ZERO), description: `Deposit kept, ${place}: ${row.reason}` });
    return;
  }
  const refund = row.type === "refund";
  const signed = (value: string) => (refund ? -toKobo(value) : toKobo(value));
  const accommodation = signed(row.accommodation), cleaning = signed(row.cleaning);
  const entries: NewEntry[] = [];
  if (accommodation) entries.push({ ...base, kind: "income", amount: fromKobo(accommodation), heldBy: row.heldBy, managerOwes: fromKobo(forManager ? accommodation : ZERO), description: `${refund ? "Shortlet refund" : "Shortlet stay"}, ${place}` });
  if (cleaning) {
    const keepsIt = booking.cleaningFeeTo === "manager" && !!property.managerId;
    const owes = keepsIt ? (row.heldBy === "landlord" ? -cleaning : ZERO) : forManager ? cleaning : ZERO;
    entries.push({ ...base, kind: keepsIt ? "manager_cleaning" : "cleaning", amount: fromKobo(cleaning), heldBy: row.heldBy, managerOwes: fromKobo(owes), description: `Cleaning fee${refund ? " refunded" : ""}, ${place}` });
  }
  if (terms) {
    // Worked out on the running total, so part payments and refunds never drift by a kobo.
    const net = moneyTotals(booking, await moneyFor(tx, booking.id)).accommodationNet;
    const [charged] = await tx.select({ total: sql<string>`COALESCE(SUM(${ledgerEntries.amount}), 0)::text` }).from(ledgerEntries)
      .where(and(eq(ledgerEntries.bookingId, booking.id), eq(ledgerEntries.kind, "percent_fee")));
    const fee = percentOf(net, terms.shortletFeePercent) - toKobo(charged.total);
    if (fee) entries.push({ ...base, kind: "percent_fee", amount: fromKobo(fee), managerOwes: fromKobo(-fee), description: `Management fee ${Number(terms.shortletFeePercent)}%, ${place}` });
  }
  if (entries.length) await tx.insert(ledgerEntries).values(entries);
  await syncFixedFee(tx, locked, row.id, actorId);
}

/** The fixed fee is charged once per booking, for as long as it has earned anything. */
async function syncFixedFee(tx: Tx, locked: Locked, sourceId: string, actorId: string) {
  const { booking, unit, property } = locked;
  const { terms } = await holder(tx, locked);
  const fixed = toKobo(terms?.shortletFeeFixed ?? "0");
  const earning = moneyTotals(booking, await moneyFor(tx, booking.id)).accommodationNet > ZERO;
  const charged = await tx.select().from(ledgerEntries).where(and(eq(ledgerEntries.bookingId, booking.id), eq(ledgerEntries.kind, "fixed_fee"), live()));
  if (charged.length && !earning) await reverseEntries(tx, charged, "Nothing left on the booking", actorId);
  if (!charged.length && earning && fixed > ZERO) {
    await tx.insert(ledgerEntries).values({
      landlordId: property.ownerId, managerId: property.managerId, propertyId: property.id, unitId: unit.id, bookingId: booking.id, agreementId: terms!.id,
      entryDate: lagosDate(), sourceType: "booking", sourceId, createdBy: actorId,
      kind: "fixed_fee", amount: fromKobo(fixed), managerOwes: fromKobo(-fixed), description: `Fixed management fee, ${label(booking, unit)}`,
    });
  }
}

type MoneyDetails = { method?: BookingMoney["method"]; reference?: string; paidOn: string };

/** A payment from the guest, for the stay, the deposit, or both at once. */
function checkRoom(stay: bigint, due: bigint, deposit: bigint, depositDue: bigint) {
  if (stay > due) throw new FinanceError(409, due > ZERO ? `Only ${naira(due)} is left to pay for this stay` : "This stay is fully paid. Change the price first if the guest is paying more.");
  if (deposit > depositDue) throw new FinanceError(409, depositDue > ZERO ? `Only ${naira(depositDue)} of the deposit is left to pay` : "There is no deposit left to pay on this booking");
}

/** How much of a payment goes to the stay, and how much to cleaning. */
function splitPayment(booking: Booking, totals: ReturnType<typeof moneyTotals>, stay: bigint) {
  const room = toKobo(booking.accommodation) - totals.accommodationPaid;
  const accommodation = room > ZERO ? min(stay, room) : ZERO;
  return { accommodation: fromKobo(accommodation), cleaning: fromKobo(stay - accommodation) };
}

export async function recordPayment(user: User, id: string, input: MoneyDetails & { stay?: string; deposit?: string }) {
  if (input.paidOn > lagosDate()) throw new FinanceError(400, "The payment date can't be in the future");
  return db.transaction(async (tx) => {
    const locked = await lockBooking(tx, user, id);
    const { booking } = locked;
    if (booking.kind !== "guest") throw new FinanceError(409, "Closed dates don't have payments");
    const totals = moneyTotals(booking, await moneyFor(tx, id));
    const stay = toKobo(input.stay ?? "0"), deposit = toKobo(input.deposit ?? "0");
    if (stay + deposit <= ZERO) throw new FinanceError(400, "Enter the amount that was received");
    checkRoom(stay, totals.due - totals.paymentChecking, deposit, totals.depositDue - totals.depositChecking);
    if (!withinLimit(stay + deposit)) {
      const waiting = { bookingId: id, status: "checking" as const, enteredBy: staffId(), method: input.method, reference: input.reference, paidOn: input.paidOn, recordedBy: user.id };
      const rows = [...(stay ? [{ ...waiting, type: "payment" as const, amount: fromKobo(stay) }] : []), ...(deposit ? [{ ...waiting, type: "deposit" as const, amount: fromKobo(deposit) }] : [])];
      await tx.insert(bookingMoney).values(rows);
      return { ok: true, status: "checking" as const, amount: fromKobo(stay + deposit), ...locked };
    }
    const { heldBy } = await holder(tx, locked);
    const common = { bookingId: id, heldBy, method: input.method, reference: input.reference, paidOn: input.paidOn, recordedBy: user.id, ...byStaff() };
    if (stay) {
      const [row] = await tx.insert(bookingMoney).values({ ...common, type: "payment", amount: fromKobo(stay), ...splitPayment(booking, totals, stay) }).returning();
      await post(tx, locked, row, user.id);
    }
    if (deposit) await tx.insert(bookingMoney).values({ ...common, type: "deposit", amount: fromKobo(deposit) });
    return { ok: true, status: "completed" as const };
  });
}

/** Comes off the accommodation first, so the management fee falls with it. */
function splitRefund(amount: bigint, totals: ReturnType<typeof moneyTotals>) {
  const accommodation = min(amount, totals.accommodationNet);
  return { accommodation: fromKobo(accommodation), cleaning: fromKobo(amount - accommodation) };
}

/** Who entered it, and that it needed no check. */
const byStaff = () => ({ enteredBy: staffId(), checkedBy: staffId() });
const approval = (user: User, held: boolean) => (user.role === "landlord"
  ? { status: "completed" as const, decidedBy: user.id, decidedAt: new Date() }
  : held ? { status: "checking" as const, enteredBy: staffId() } : { status: "pending" as const, ...byStaff() });

/** The landlord's own refund is final. A manager's waits for the landlord. */
export async function requestRefund(user: User, id: string, input: MoneyDetails & { amount: string; reason: string }) {
  if (input.paidOn > lagosDate()) throw new FinanceError(400, "The refund date can't be in the future");
  return db.transaction(async (tx) => {
    const locked = await lockBooking(tx, user, id);
    const totals = moneyTotals(locked.booking, await moneyFor(tx, id));
    const amount = toKobo(input.amount);
    if (amount > totals.refundable) throw new FinanceError(409, totals.refundable > ZERO ? `At most ${naira(totals.refundable)} can be refunded` : "There is nothing left to refund");
    const { heldBy } = await holder(tx, locked);
    const [row] = await tx.insert(bookingMoney).values({
      bookingId: id, type: "refund", amount: input.amount, ...splitRefund(amount, totals), heldBy, method: input.method, reference: input.reference,
      paidOn: input.paidOn, reason: input.reason, recordedBy: user.id, ...approval(user, !withinLimit(amount)),
    }).returning();
    if (row.status === "completed") await post(tx, locked, row, user.id);
    return { row, booking: locked.booking, property: locked.property, unit: locked.unit };
  });
}

/** Gives the deposit back, less anything kept. Keeping part needs the landlord's approval. */
export async function settleDeposit(user: User, id: string, input: MoneyDetails & { keep: string; reason?: string }) {
  if (input.paidOn > lagosDate()) throw new FinanceError(400, "The date can't be in the future");
  return db.transaction(async (tx) => {
    const locked = await lockBooking(tx, user, id);
    const rows = await moneyFor(tx, id);
    const { depositFree } = moneyTotals(locked.booking, rows);
    const keep = toKobo(input.keep);
    if (depositFree <= ZERO) throw new FinanceError(409, "There is no deposit left to return");
    if (keep > depositFree) throw new FinanceError(409, `Only ${naira(depositFree)} of the deposit is held`);
    if (keep && !input.reason) throw new FinanceError(400, "Say why part of the deposit is being kept");
    const common = { bookingId: id, heldBy: rows.find((row) => row.type === "deposit" && row.status === "completed")?.heldBy, method: input.method, reference: input.reference, paidOn: input.paidOn, recordedBy: user.id };
    // Everything still held leaves the company here, so the whole amount is what must be within the limit.
    const held = !withinLimit(depositFree);
    if (depositFree > keep) await tx.insert(bookingMoney).values({ ...common, type: "deposit_return", amount: fromKobo(depositFree - keep), ...(held ? { status: "checking" as const, enteredBy: staffId() } : byStaff()) });
    let kept: BookingMoney | null = null;
    if (keep) {
      [kept] = await tx.insert(bookingMoney).values({ ...common, type: "deposit_keep", amount: fromKobo(keep), reason: input.reason, ...approval(user, held) }).returning();
      if (kept.status === "completed") await post(tx, locked, kept, user.id);
    }
    return { row: kept, held, returned: fromKobo(depositFree), booking: locked.booking, property: locked.property, unit: locked.unit };
  });
}

async function lockMoney(tx: Tx, user: User, moneyId: string) {
  const [found] = await tx.select({ bookingId: bookingMoney.bookingId }).from(bookingMoney).where(eq(bookingMoney.id, moneyId));
  if (!found) throw new FinanceError(404, "Record not found");
  const locked = await lockBooking(tx, user, found.bookingId);
  const [row] = await tx.select().from(bookingMoney).where(eq(bookingMoney.id, moneyId));
  return { locked, row };
}

/** The company's own check of what staff recorded. Refunds and kept deposits then go to the landlord. */
export async function checkMoney(user: User, moneyId: string, approve: boolean, reason?: string) {
  return db.transaction(async (tx) => {
    const { locked, row } = await lockMoney(tx, user, moneyId);
    if (user.role === "landlord") throw new FinanceError(404, "Record not found");
    if (row.status !== "checking") throw new FinanceError(409, "This has already been checked");
    requireWithinLimit(row.amount);
    const place = { booking: locked.booking, property: locked.property, unit: locked.unit };
    const save = async (values: Partial<BookingMoney>) => (await tx.update(bookingMoney).set(values).where(eq(bookingMoney.id, moneyId)).returning())[0];
    if (!approve) return { row: await save({ status: "rejected", decidedBy: user.id, decidedAt: new Date(), decisionReason: reason }), ...place };
    const passed = { checkedBy: staffId() ?? user.id };
    if (row.type === "refund" || row.type === "deposit_keep") return { row: await save({ ...passed, status: "pending" }), ...place };
    if (row.type === "deposit_return") return { row: await save({ ...passed, status: "completed" }), ...place };
    // The booking may have changed or been paid since this was recorded.
    const totals = moneyTotals(locked.booking, await moneyFor(tx, row.bookingId)), amount = toKobo(row.amount), isStay = row.type === "payment";
    checkRoom(isStay ? amount : ZERO, totals.due, isStay ? ZERO : amount, totals.depositDue);
    const { heldBy } = await holder(tx, locked);
    const saved = await save({ ...passed, status: "completed", heldBy, ...(isStay ? splitPayment(locked.booking, totals, amount) : {}) });
    if (isStay) await post(tx, locked, saved, user.id);
    return { row: saved, ...place };
  });
}

export async function decideMoney(user: User, moneyId: string, approve: boolean, reason?: string) {
  return db.transaction(async (tx) => {
    const { locked, row } = await lockMoney(tx, user, moneyId);
    // The manager may withdraw a request, but only the landlord can approve one.
    if (user.role !== "landlord" && (approve || row.recordedBy !== user.id)) throw new FinanceError(403, "Only the landlord can approve this");
    if (row.status !== "pending" && !(row.status === "checking" && user.role !== "landlord")) throw new FinanceError(409, "This has already been answered");
    // Staff can withdraw what they entered. Anyone else's is like confirming it.
    if (staff() && row.enteredBy !== staffId()) requireWithinLimit(row.amount);
    // Split again, in case another refund was approved while this one waited.
    const split = row.type === "refund" ? splitRefund(toKobo(row.amount), moneyTotals(locked.booking, await moneyFor(tx, row.bookingId))) : {};
    const [updated] = await tx.update(bookingMoney)
      .set({ status: approve ? "completed" : "rejected", decidedBy: user.id, decidedAt: new Date(), decisionReason: reason, ...(approve ? split : {}) })
      .where(eq(bookingMoney.id, moneyId)).returning();
    if (approve) await post(tx, locked, updated, user.id);
    return { row: updated, booking: locked.booking, property: locked.property, unit: locked.unit };
  });
}

/** For something recorded by mistake. The record stays, and the ledger is corrected. */
export async function reverseMoney(user: User, moneyId: string, reason: string) {
  return db.transaction(async (tx) => {
    const { locked, row } = await lockMoney(tx, user, moneyId);
    if (row.status !== "completed") throw new FinanceError(409, "Only a completed record can be reversed");
    // Otherwise a manager could undo what the landlord decided.
    if (user.role !== "landlord" && (row.type === "refund" || row.type === "deposit_keep")) throw new FinanceError(403, "Only the landlord can reverse this");
    requireWithinLimit(row.amount);
    const after = (await moneyFor(tx, row.bookingId)).map((other) => (other.id === row.id ? { ...other, status: "reversed" as const } : other));
    const totals = moneyTotals(locked.booking, after);
    if (totals.accommodationNet < ZERO || totals.cleaningNet < ZERO || totals.refundable < ZERO) throw new FinanceError(409, "Some of this payment has been refunded. Reverse the refund first.");
    if (totals.depositFree < ZERO) throw new FinanceError(409, "This deposit has been returned or kept. Reverse that first.");
    const [updated] = await tx.update(bookingMoney).set({ status: "reversed", decidedBy: user.id, decidedAt: new Date(), decisionReason: reason }).where(eq(bookingMoney.id, moneyId)).returning();
    const entries = await tx.select().from(ledgerEntries).where(and(eq(ledgerEntries.sourceType, "booking"), eq(ledgerEntries.sourceId, moneyId), live()));
    await reverseEntries(tx, entries.filter((entry) => entry.kind !== "fixed_fee"), reason, user.id);
    if (row.type === "payment" || row.type === "refund") await syncFixedFee(tx, locked, moneyId, user.id);
    return { row: updated, booking: locked.booking, property: locked.property, unit: locked.unit };
  });
}

// ------------------------------------------------------------
// Reading
// ------------------------------------------------------------

const inKobo = <T extends Record<string, bigint>>(totals: T) =>
  Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, fromKobo(value)])) as Record<keyof T, string>;

export async function getBooking(user: User, id: string) {
  const [found] = await db.select().from(bookings).where(eq(bookings.id, id));
  if (!found) throw new FinanceError(404, "Booking not found");
  const { unit, property, settings } = await getPlace(db, user, found.unitId).catch(() => { throw new FinanceError(404, "Booking not found"); });
  const rows = (await moneyFor(db, id)).filter((row) => user.role !== "landlord" || !hiddenFromLandlord(row));
  return {
    booking: found, money: rows, totals: inKobo(moneyTotals(found, rows)), settings,
    unit: { id: unit.id, unitNumber: unit.unitNumber, rentAmount: unit.rentAmount },
    property: { id: property.id, name: property.name, hasManager: !!property.managerId },
  };
}

async function shortletPlaces(user: User, propertyId?: string) {
  const rows = await db.select({ unit: units, property: properties, settings: shortletSettings }).from(units)
    .innerJoin(properties, eq(units.propertyId, properties.id)).leftJoin(shortletSettings, eq(shortletSettings.unitId, units.id))
    .where(and(mine(user), eq(units.rentalType, "shortlet"), propertyId ? eq(properties.id, propertyId) : undefined))
    .orderBy(asc(properties.name), asc(units.unitNumber));
  return rows.map((row) => ({ ...row, settings: row.settings ?? defaultSettings(row.unit.id) }));
}

export async function getCalendar(user: User, from: string, to: string) {
  if (nightsBetween(from, to) < 1 || nightsBetween(from, to) > 62) throw new FinanceError(400, "Choose up to two months");
  const places = await shortletPlaces(user);
  const ids = places.map((place) => place.unit.id);
  if (!ids.length) return { units: [], bookings: [], nights: [], today: [], approvals: [], feeds: [] };
  const today = lagosDate();
  const [nights, near, dirty, waiting, feeds] = await Promise.all([
    db.select().from(bookingNights).where(and(inArray(bookingNights.unitId, ids), gte(bookingNights.night, from), lt(bookingNights.night, to))),
    // Everyone arriving, staying or still to be checked out.
    db.select().from(bookings).where(and(inArray(bookings.unitId, ids), eq(bookings.kind, "guest"),
      sql`((${bookings.status} = 'booked' AND ${bookings.checkIn} <= ${today}) OR ${bookings.status} = 'checked_in')`)).orderBy(asc(bookings.checkOut)),
    db.select({ unitId: maintenanceRequests.unitId }).from(maintenanceRequests).where(cleaningWaiting(ids)),
    db.select({ money: bookingMoney, booking: bookings }).from(bookingMoney).innerJoin(bookings, eq(bookingMoney.bookingId, bookings.id))
      .where(and(inArray(bookings.unitId, ids), eq(bookingMoney.status, "pending"))).orderBy(asc(bookingMoney.createdAt)),
    db.select().from(calendarFeeds).where(inArray(calendarFeeds.unitId, ids)),
  ]);
  const shown = Array.from(new Set(nights.map((row) => row.bookingId)));
  const rows = shown.length ? await db.select().from(bookings).where(inArray(bookings.id, shown)) : [];
  return {
    units: places.map(({ unit, property, settings }) => ({
      id: unit.id, unitNumber: unit.unitNumber, propertyId: property.id, propertyName: property.name, rentAmount: unit.rentAmount,
      settings, ready: !dirty.some((row) => row.unitId === unit.id),
    })),
    nights, bookings: rows, today: near,
    approvals: waiting.map(({ money, booking }) => ({ ...money, booking })),
    feeds: feeds.map(({ exportToken: _token, importUrl, ...feed }) => ({ ...feed, connected: !!importUrl })),
  };
}

/** Nights, rates and income by unit and by where the booking came from. */
export async function getReport(user: User, from: string, to: string) {
  if (to < from || nightsBetween(from, to) > 366) throw new FinanceError(400, "Choose up to a year, with the end on or after the start");
  const places = await shortletPlaces(user);
  const ids = places.map((place) => place.unit.id);
  const end = addDays(to, 1), days = nightsBetween(from, end);
  const [nights, income] = ids.length ? await Promise.all([
    db.select({ unitId: bookingNights.unitId, bookingId: bookingNights.bookingId, kind: bookings.kind, source: bookings.source, accommodation: bookings.accommodation,
      refunded: sql<string>`(SELECT COALESCE(SUM(m.accommodation), 0) FROM booking_money m WHERE m.booking_id = ${bookings.id} AND m.type = 'refund' AND m.status = 'completed')::text`,
      count: sql<number>`COUNT(*)::int`, all: sql<number>`(SELECT COUNT(*) FROM booking_nights n WHERE n.booking_id = ${bookings.id})::int` })
      .from(bookingNights).innerJoin(bookings, eq(bookingNights.bookingId, bookings.id))
      .where(and(inArray(bookingNights.unitId, ids), gte(bookingNights.night, from), lte(bookingNights.night, to)))
      .groupBy(bookingNights.unitId, bookingNights.bookingId, bookings.id),
    db.select({ unitId: ledgerEntries.unitId, source: bookings.source, total: sql<string>`SUM(${ledgerEntries.amount})::text` })
      .from(ledgerEntries).innerJoin(bookings, eq(ledgerEntries.bookingId, bookings.id))
      .where(and(inArray(ledgerEntries.unitId, ids), inArray(ledgerEntries.kind, ["income", "cleaning", "deposit_kept"]), gte(ledgerEntries.entryDate, from), lte(ledgerEntries.entryDate, to)))
      .groupBy(ledgerEntries.unitId, bookings.source),
  ]) : [[], []];
  const summarise = (stays: typeof nights, money: typeof income, available: number | null) => {
    const guests = stays.filter((row) => row.kind === "guest");
    const booked = guests.reduce((total, row) => total + row.count, 0);
    // A stay that crosses the period counts for the nights inside it.
    const price = (row: (typeof guests)[number]) => { const left = toKobo(row.accommodation) - toKobo(row.refunded); return left > ZERO ? left : ZERO; };
    const value = sum(guests.map((row) => price(row) * BigInt(row.count) / BigInt(row.all)));
    return {
      nights: booked, stays: guests.length, available,
      occupancy: available === null ? null : available ? Math.round((booked / available) * 1000) / 10 : 0,
      averageRate: fromKobo(booked ? value / BigInt(booked) : ZERO),
      income: fromKobo(sum(money.map((row) => toKobo(row.total)))),
    };
  };
  const open = (rows: typeof nights, unitCount: number) => days * unitCount - rows.filter((row) => row.kind === "block").reduce((total, row) => total + row.count, 0);
  return {
    from, to, total: summarise(nights, income, open(nights, ids.length)),
    byUnit: places.map(({ unit, property }) => {
      const own = nights.filter((row) => row.unitId === unit.id);
      return { unitId: unit.id, unitNumber: unit.unitNumber, propertyName: property.name, ...summarise(own, income.filter((row) => row.unitId === unit.id), open(own, 1)) };
    }),
    bySource: (["direct", "airbnb", "booking_com", "other"] as const)
      .map((source) => ({ source, ...summarise(nights.filter((row) => row.source === source), income.filter((row) => row.source === source), null) }))
      .filter((row) => row.stays || Number(row.income)),
  };
}

/** For dashboards: shortlet and hotel income by property and month received, and units with guests. */
export async function shortletMonth(propertyIds: string[], from: string, until: string) {
  if (!propertyIds.length) return { income: [], occupiedUnits: [] };
  const [income, stays] = await Promise.all([
    db.select({ propertyId: ledgerEntries.propertyId, total: sql<string>`SUM(${ledgerEntries.amount})::text` }).from(ledgerEntries)
      .where(and(inArray(ledgerEntries.propertyId, propertyIds), inArray(ledgerEntries.sourceType, ["booking", "hotel_payout"]), inArray(ledgerEntries.kind, ["income", "cleaning", "deposit_kept"]),
        gte(ledgerEntries.entryDate, from), lt(ledgerEntries.entryDate, until))).groupBy(ledgerEntries.propertyId),
    db.selectDistinct({ unitId: bookingNights.unitId }).from(bookingNights).innerJoin(bookings, eq(bookingNights.bookingId, bookings.id))
      .where(and(inArray(bookings.propertyId, propertyIds), eq(bookings.kind, "guest"), gte(bookingNights.night, from), lt(bookingNights.night, until))),
  ]);
  return { income: income.map((row) => ({ propertyId: row.propertyId!, amount: Number(row.total) })), occupiedUnits: stays.map((row) => row.unitId) };
}

export async function hasOpenBookings(unitId: string) {
  const [row] = await db.select({ id: bookings.id }).from(bookings)
    .where(and(eq(bookings.unitId, unitId), sql`(${bookings.status} = 'checked_in' OR (${bookings.status} = 'booked' AND ${bookings.checkOut} > ${lagosDate()}))`)).limit(1);
  return !!row;
}

// ------------------------------------------------------------
// Unit settings
// ------------------------------------------------------------

export async function getUnitSettings(user: User, unitId: string) {
  const { unit, property, settings } = await getShortlet(db, user, unitId);
  const [feeds, staff] = await Promise.all([
    db.select().from(calendarFeeds).where(eq(calendarFeeds.unitId, unitId)),
    db.select({ id: users.id, name: users.name }).from(propertyStaffAssignments).innerJoin(users, eq(propertyStaffAssignments.staffId, users.id))
      .where(eq(propertyStaffAssignments.propertyId, property.id)),
  ]);
  return { unit: { id: unit.id, unitNumber: unit.unitNumber, rentAmount: unit.rentAmount }, property: { id: property.id, name: property.name, hasManager: !!property.managerId }, settings, feeds, staff };
}

export async function saveUnitSettings(user: User, unitId: string, input: Omit<ShortletSettings, "unitId"> & { nightlyRate: string }) {
  const { nightlyRate, ...values } = input;
  return db.transaction(async (tx) => {
    const { property } = await getShortlet(tx, user, unitId);
    if (values.cleanerId) {
      const [cleaner] = await tx.select({ id: propertyStaffAssignments.id }).from(propertyStaffAssignments)
        .where(and(eq(propertyStaffAssignments.propertyId, property.id), eq(propertyStaffAssignments.staffId, values.cleanerId)));
      if (!cleaner) throw new FinanceError(400, "Choose a cleaner who works on this property");
    }
    await tx.update(units).set({ rentAmount: nightlyRate }).where(eq(units.id, unitId));
    const [saved] = await tx.insert(shortletSettings).values({ unitId, ...values }).onConflictDoUpdate({ target: shortletSettings.unitId, set: values }).returning();
    return saved;
  });
}

export async function saveFeed(user: User, unitId: string, source: "airbnb" | "booking_com", importUrl: string | null) {
  await getShortlet(db, user, unitId);
  const [feed] = await db.insert(calendarFeeds).values({ unitId, source, importUrl, exportToken: randomBytes(24).toString("hex") })
    .onConflictDoUpdate({ target: [calendarFeeds.unitId, calendarFeeds.source], set: { importUrl, lastError: null } }).returning();
  return feed;
}

/** Stops both directions. Bookings already copied across stay. */
export async function removeFeed(user: User, feedId: string) {
  const [feed] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.id, feedId));
  if (!feed) throw new FinanceError(404, "Calendar link not found");
  await getPlace(db, user, feed.unitId);
  await db.delete(calendarFeeds).where(eq(calendarFeeds.id, feedId));
  return { ok: true };
}

export { ACTIVE, claimNights, releaseNights, shortletPlaces, partyOf };
